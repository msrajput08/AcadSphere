"""End-to-end server plan, quota and content checks for research bundles."""

import hashlib, io, json, zipfile
from unittest.mock import patch
from django.test import TestCase
from .models import User, Member, Institution, PlanPolicy
from .allowances import budget


class BundleTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user("author")
        self.member = Member.objects.create(
            user=self.user, plan="student", state="active"
        )
        self.payload = dict(
            action="export",
            format="zip",
            title="../../Study",
            html='<h2>Methods</h2><p>Field measurements</p><table><tr><th colspan="2">Trials</th></tr><tr><td>pH</td><td>7.0</td></tr></table>',
            refs=[{"title": "Work", "DOI": "10.1000/test", "internal": "private"}],
            link="private",
            plan="institution",
            history="private",
        )

    def request(self, **extra):
        return self.client.post(
            "/api/convert", dict(self.payload, **extra), content_type="application/json"
        )

    def test_package_and_quota(self):
        self.client.force_login(self.user)
        response = self.request()
        self.assertEqual(response.status_code, 200, response.status_code)
        with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
            self.assertEqual(
                set(archive.namelist()),
                {
                    "report.docx",
                    "report.md",
                    "manifest.json",
                    "references.json",
                    "tables.json",
                },
            )
            manifest = json.loads(archive.read("manifest.json"))
            self.assertEqual(len(manifest["files"]), 4)
            for name, entry in manifest["files"].items():
                data = archive.read(name)
                self.assertEqual(len(data), entry["bytes"])
                self.assertEqual(hashlib.sha256(data).hexdigest(), entry["sha256"])
            self.assertNotIn(b"private", archive.read("references.json"))
            self.assertEqual(
                json.loads(archive.read("tables.json"))[0]["merged_cells"],
                [[0, 0, 0, 1]],
            )
            self.assertIn(b"Field measurements", archive.read("report.md"))
            with zipfile.ZipFile(io.BytesIO(archive.read("report.docx"))) as office:
                self.assertIn(b"Methods", office.read("word/document.xml"))
        PlanPolicy.objects.create(plan="student", conversions=1)
        self.assertEqual(self.request().status_code, 429)

    def test_invalid_bundle_and_provider_state_changes(self):
        self.client.force_login(self.user)
        self.assertEqual(self.request(refs="not an array").status_code, 400)
        self.assertEqual(self.request(slides=[{}]).status_code, 400)
        for status in ("paused", "past_due", "canceled"):
            self.member.state = status
            self.member.save()
            self.assertEqual(self.request().status_code, 403)
        self.assertEqual(self.request(format="md").status_code, 200)

    @patch("academy.views.worker")
    def test_plan_gate_precedes_conversion_and_user_cannot_promote(self, worker):
        from django.http import HttpResponse

        worker.return_value = HttpResponse("allowed")
        self.assertEqual(self.request().status_code, 403)
        self.client.force_login(self.user)
        for plan in ["student", "teacher", "institution"]:
            self.member.plan = plan
            self.member.save()
            self.assertEqual(self.request().status_code, 200)
        self.member.plan = "free"
        self.member.save()
        self.assertEqual(self.request().status_code, 403)
        owner = User.objects.create_user("sponsor")
        Member.objects.create(user=owner, state="active", plan="institution")
        org = Institution.objects.create(user=owner, name="School")
        seat = org.seat_set.create(user=self.user, role="student")
        self.assertEqual(self.request().status_code, 200)
        policy = PlanPolicy.objects.create(plan="student", research_export=False)
        self.assertEqual(self.request().status_code, 403)
        policy.delete()
        seat.delete()
        self.assertEqual(self.request().status_code, 403)
        self.assertEqual(worker.call_count, 4)
        self.assertEqual(budget("user" + str(self.user.pk), "free")["used"], 4)
