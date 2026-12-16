"""OTP-protected lesson authoring and publication boundaries."""

import json
from bs4 import BeautifulSoup
from django.contrib.auth.models import Permission, User
from django.core.exceptions import ValidationError
from django.test import Client, TestCase
from django_otp.plugins.otp_totp.models import TOTPDevice
from .models import CatalogRevision, Operation, Publication
from .registry import pages


class TeachingMaterial(TestCase):
    admin = "/admin/academy/catalogrevision/"
    template = "/templates/research-paper/"
    lab = "/simulations/ohms-law/"

    def setUp(self):
        def staff(name, *permissions):
            u = User.objects.create_user(name, is_staff=True)
            u.user_permissions.add(
                *Permission.objects.filter(
                    codename__in=[i + "_catalogrevision" for i in permissions]
                )
            )
            client = Client()
            client.force_login(u)
            session = client.session
            session["otp_device_id"] = TOTPDevice.objects.create(
                user=u, confirmed=True
            ).persistent_id
            session.save()
            return u, client

        self.author, self.write = staff("lecturer", "add", "view")
        self.reviewer, self.review = staff("editor", "view", "review")
        self.other, self.read = staff("another", "view")
        self.data = dict(
            path=self.template,
            headings="Abstract\nMeasurements\nReferences",
            description="Write an experimental paper with a table of measurements.",
            guidance="Report uncertainty in seconds.",
        )

    def submit(self, record):
        result = self.write.post(self.admin + "add/", record)
        self.assertEqual(result.status_code, 302)
        return CatalogRevision.objects.latest("created")

    def act(self, client, *items, action="approve"):
        r = client.post(
            self.admin,
            {"action": action, "_selected_action": [str(item.pk) for item in items]},
        )
        self.assertIn(r.status_code, [200, 302])
        for item in items:
            item.refresh_from_db()

    def test_review_and_template_restore(self):
        original = pages[self.template]["sections"].copy()
        item = self.submit(
            {**self.data, "reviewer": self.author.pk, "state": "current"}
        )
        self.assertEqual(item.state, "pending")
        self.assertEqual(item.author_id, self.author.pk)
        self.assertIsNone(item.reviewer)
        self.assertNotContains(self.client.get(self.template), item.description)
        self.assertContains(
            self.review.get(self.admin + str(item.pk) + "/change/"), item.guidance
        )
        self.assertNotContains(self.read.get(self.admin), item.path)
        self.assertEqual(
            self.write.post(
                self.admin + str(item.pk) + "/change/", self.data
            ).status_code,
            403,
        )
        self.assertEqual(
            self.review.post(self.admin + "add/", self.data).status_code, 403
        )
        self.act(self.write, item)
        self.assertEqual(item.state, "pending")
        self.author.user_permissions.add(
            Permission.objects.get(codename="review_catalogrevision")
        )
        self.act(self.write, item)
        self.assertEqual(item.state, "pending")
        self.act(self.review, item)
        self.assertEqual(item.state, "current")
        self.assertEqual(item.reviewer_id, self.reviewer.pk)
        self.assertIsNotNone(item.reviewed)
        rendered = BeautifulSoup(self.client.get(self.template).content, "html.parser")
        data = json.loads(rendered.select_one("#context").string)["page"]
        self.assertEqual(data["sections"], item.headings.splitlines())
        self.assertEqual(data["example"], item.guidance)
        self.assertEqual(
            rendered.select_one('meta[property="og:description"]')["content"],
            item.description,
        )
        self.assertEqual(
            json.loads(
                rendered.select_one('script[type="application/ld+json"]').string
            )["description"],
            item.description,
        )
        self.assertEqual(pages[self.template]["sections"], original)
        reset = self.submit({"path": self.template, "reset": "on"})
        self.act(self.review, reset)
        item.refresh_from_db()
        self.assertEqual(item.state, "archived")
        self.assertNotContains(self.client.get(self.template), item.description)
        self.assertEqual(Operation.objects.filter(code="catalog.current").count(), 2)

    def test_conflicting_reviews_and_decline(self):
        first = self.submit(self.data)
        second = self.submit(dict(self.data, guidance="An alternative course."))
        self.act(self.review, first, second)
        self.assertEqual(first.state, "pending")
        self.act(self.review, first)
        self.act(self.review, second)
        self.assertEqual(first.state, "current")
        self.assertEqual(second.state, "pending")
        self.act(self.review, second, action="decline")
        self.assertEqual(second.state, "declined")
        self.act(self.review, second)
        self.assertEqual(second.state, "declined")
        self.assertNotContains(self.client.get(self.template), second.guidance)
        self.assertEqual(
            self.review.post(
                self.admin + str(first.pk) + "/delete/", {"post": "yes"}
            ).status_code,
            403,
        )

    def test_activity_preserves_calculation_and_publication(self):
        p = Publication.objects.create(path=self.lab, active=False)
        item = self.submit(
            dict(
                path=self.lab,
                activity="What happens when resistance doubles?",
                answer="With voltage constant, current halves.",
                guidance="Keep voltage fixed.",
            )
        )
        self.act(self.review, item)
        self.assertEqual(self.client.get(self.lab).status_code, 404)
        self.assertNotContains(self.client.get("/sitemap.xml"), self.lab)
        p.active = True
        p.save()
        result = self.client.get(self.lab)
        page = BeautifulSoup(result.content, "html.parser")
        self.assertIn(item.activity, page.select_one(".tips").get_text())
        self.assertIn(item.answer, page.select_one(".tips").get_text())
        value = json.loads(page.select_one("#context").string)["page"]
        self.assertEqual(value["slug"], pages[self.lab]["slug"])
        self.assertEqual(value["worked"], pages[self.lab]["worked"])
        self.assertTrue(value["example"].startswith(pages[self.lab]["example"]))
        self.assertNotContains(self.client.get(self.template), item.answer)

    def test_reject_invalid_and_unsafe_submissions(self):
        for record in [
            dict(path="/account/", reset=True),
            dict(path=self.lab, activity="Question"),
            dict(path=self.lab, activity="Q", answer="A", headings="Private"),
            dict(self.data, guidance="<img>"),
            dict(self.data, reset=True),
            dict(self.data, headings="Introduction\n  introduction"),
            dict(self.data, headings="Only one"),
            dict(self.data, headings="A\n" + "B" * 91),
            dict(self.data, headings="\n".join(str(i) for i in range(25))),
            dict(self.data, activity="Wrong type"),
        ]:
            with self.subTest(record=record), self.assertRaises(ValidationError):
                CatalogRevision(**record).full_clean()
        self.assertEqual(
            self.write.post(
                self.admin + "add/", dict(self.data, guidance="<script>")
            ).status_code,
            200,
        )
        self.assertFalse(CatalogRevision.objects.exists())
