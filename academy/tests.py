from django.test import TestCase, Client
from django.core.cache import cache
from django.contrib.auth.models import User
from django.core import signing, mail
from django.utils import timezone
from .models import Member, File, Event
from .registry import pages, public
from .chemistry import parse, compute
from unittest.mock import patch
import base64, json, os, re, io, zipfile, hmac, time, secrets
from xml.etree import ElementTree as ET


class Academy(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.a = User.objects.create_user("alpha")
        cls.b = User.objects.create_user("beta")
        Member.objects.create(user=cls.a, role="teacher")
        Member.objects.create(user=cls.b)

    def setUp(self):
        cache.clear()
        self.client.force_login(self.a)
        self.other = Client()
        self.other.force_login(self.b)

    def post(self, action, path="files", status=200, client=None, **values):
        response = (client or self.client).post(
            "/api/" + path,
            data={"action": action, **values},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status, response.content[:250])
        if response.headers["Content-Type"].startswith("application/json"):
            return response.json()
        return response.content

    def file(self):
        return self.post(
            "create",
            kind="document",
            body={"html": "<h2>Results</h2>"},
            title="Research",
        )["id"]

    def test_email_reset_session_export_delete(self):
        c = Client()

        def action(op, **kw):
            return self.post(op, "auth", client=c, **kw)

        addr = "reader@example.test"
        pw = secrets.token_hex(12)
        action(
            "register",
            email=addr,
            password=pw,
            name="Reader",
            role="researcher",
            adult=True,
        )
        action("login", email=addr, password=pw, status=400)
        uid, tok = re.search(r"#(\d+)/([\w-]+)", mail.outbox[-1].body).groups()
        action("verify", uid=uid, token=tok, password=pw)
        action("verify", uid=uid, token=tok, password=pw, status=400)
        action("login", email=addr, password=pw)
        self.assertEqual(len(action("sessions")["items"]), 1)
        action("forgot", email=addr)
        uid, tok = re.search(r"#(\d+)/([\w-]+)", mail.outbox[-1].body).groups()
        pw = secrets.token_hex(15)
        action("reset", uid=uid, token=tok, password=pw)
        action("login", email=addr, password=pw)
        self.assertEqual(action("export")["profile"]["email"], addr)
        action("delete", password=pw)
        self.assertFalse(User.objects.filter(username=addr).exists())

    def test_shared_access_and_revocation(self):
        id = self.file()
        self.post("organize", id=id, folder="confidential", tags="internal")
        self.post("get", id=id, client=self.other, status=404)
        self.post("get", id=id, client=Client(), status=403)
        view = self.post("share", id=id, access="view")["link"]
        data = self.post("get", link=view, client=Client())
        self.assertNotIn("tags", data)
        self.assertNotIn("folder", data)
        for op in ("save", "share", "comment", "list", "organize", "history", "purge"):
            self.post(op, link=view, client=self.other, status=403)
        link = self.post("share", id=id, access="edit")["link"]
        self.post("get", link=view, client=Client(), status=404)
        self.post(
            "save",
            link=link,
            revision=1,
            title="New",
            body={"html": "new"},
            client=self.other,
        )
        self.post(
            "save", id=id, revision=1, title="Old", body={"html": "old"}, status=400
        )
        self.assertEqual(self.post("version", id=id, number=1)["title"], "Research")
        self.post("organize", id=id, trash=True)
        self.post("get", link=link, client=self.other, status=404)
        self.post("organize", id=id, trash=False)
        self.assertEqual(self.post("get", id=id)["title"], "New")

    def test_csrf_and_admin(self):
        c = Client(enforce_csrf_checks=True)
        c.force_login(self.a)
        self.assertEqual(c.post("/api/files", data={}).status_code, 403)
        self.assertEqual(c.get("/admin/").status_code, 302)
        self.assertIn("frame-ancestors", c.get("/").headers["Content-Security-Policy"])

    def test_classes_and_quotas(self):
        def action(op, **kw):
            return self.post(op, "classes", **kw)

        action("create", name="A", subject="Physics")
        action("create", name="B", subject="Physics", status=400)
        action("create", name="C", subject="Physics", client=self.other, status=400)
        c = action("list")["items"][0]
        action("join", invite=c["invite"], client=self.other)
        t = action(
            "task",
            course=c["id"],
            title="Lab",
            instructions="Write",
            due=timezone.now().isoformat(),
            rubric=[dict(label="Quality", levels="0–5", max=5)],
            rules={},
            published=False,
        )
        self.assertEqual(action("list", client=self.other)["items"][0]["tasks"], [])
        action("publish", task=t["id"], client=self.other, status=403)
        action("publish", task=t["id"])
        action("submit", task=t["id"], file=self.file(), client=self.other, status=404)
        f = self.post("create", client=self.other, title="Y", kind="document", body={})[
            "id"
        ]
        s = action("submit", task=t["id"], file=f, client=self.other)
        action("submit", task=t["id"], file=f, client=self.other, status=400)
        action(
            "grade",
            id=s["id"],
            scores=[5],
            feedback="Ok",
            client=self.other,
            status=403,
        )
        action("grade", id=s["id"], scores=[10], feedback="Ok", status=400)
        action("grade", id=s["id"], scores=[4], feedback="Check units", revision=True)
        self.assertEqual(
            action("submit", task=t["id"], file=f, client=self.other)["attempt"], 2
        )

    def test_sitemap(self):
        body = self.client.get("/sitemap.xml").content
        urls = [x.text for x in ET.fromstring(body).iter() if x.tag.endswith("loc")]
        self.assertEqual(len(urls), len(set(urls)))
        self.assertNotIn(b"/shared/", body)
        self.assertIn(b"Disallow: /", self.client.get("/robots.txt").content)
        for path, p in pages.items():
            if not public(path):
                continue
            self.assertTrue(any(url.endswith(path) for url in urls))
            res = self.client.get(path)
            self.assertEqual(res.status_code, 200)
            if p["type"] == "lab":
                self.assertEqual(len(p["practice"]), 2)
                self.assertNotRegex(
                    p["practice"][1], r"undefined|NaN|\[object Object\]"
                )
                self.assertIn("simulated label", p["practice"][1])
            self.assertEqual(res.content.count(b"<h1>"), 1, path)
            self.assertIn(b'rel="canonical"', res.content)
            self.assertIn(b"og:description", res.content)
        self.assertEqual(self.client.get("/unknown/").status_code, 404)

    def test_public_link_graph_and_metadata(self):
        from bs4 import BeautifulSoup
        from urllib.parse import urlsplit
        from django.conf import settings

        paths = {path for path in pages if public(path)}
        edges = {path: set() for path in paths}
        descriptions = set()
        for path in paths:
            response = self.client.get(path)
            h = BeautifulSoup(response.content, "html.parser")
            desc = h.select_one("meta[name=description]")["content"]
            self.assertTrue(desc.strip(), path)
            self.assertNotIn(desc, descriptions, path)
            descriptions.add(desc)
            structured = json.loads(h.find("script", type="application/ld+json").string)
            self.assertEqual(structured["url"], settings.ORIGIN + path)
            self.assertEqual(structured["description"], desc)
            self.assertIn("noindex", response["X-Robots-Tag"])
            for tag in h.select(
                'a[href],script[src],img[src],link[href],meta[property="og:image"]'
            ):
                url = urlsplit(tag.get("href", tag.get("src", tag.get("content", ""))))
                if (
                    url.hostname not in (None, urlsplit(settings.ORIGIN).hostname)
                    or not url.path
                ):
                    continue
                target = url.path
                if target.startswith("/static/"):
                    self.assertTrue(
                        (settings.BASE_DIR / target[1:]).is_file(), (path, target)
                    )
                elif target in paths:
                    edges[path].add(target)
                else:
                    self.assertIn(
                        target,
                        set(pages) | {"/health/", "/sitemap.xml", "/robots.txt"},
                        path,
                    )
        pending = ["/"]
        visited = set()
        while pending:
            page = pending.pop()
            if page not in visited:
                visited.add(page)
                pending.extend(edges[page])
        self.assertEqual(visited, paths)

    def test_balancer(self):
        self.assertEqual(parse("Al2(SO4)3"), {"Al": 2, "S": 3, "O": 12})
        self.assertEqual(
            compute(dict(formula="C3H8+O2->CO2+H2O", mode="balance"))["result"],
            "C3H8 + 5O2 → 3CO2 + 4H2O",
        )
        self.assertRaises(
            ValueError, compute, dict(formula="H2 -> H2O", mode="balance")
        )
        for formula in ("2H2O", "Na+", "H0", "Fe(OH", "()2"):
            self.assertRaises(ValueError, parse, formula)

    def test_multiple_slide_objects(self):
        from PIL import Image

        image = io.BytesIO()
        Image.new("RGB", (64, 32), "white").save(image, format="PNG")
        src = "data:image/png;base64," + base64.b64encode(image.getvalue()).decode()
        blocks = (
            f'<h2>Evidence</h2><p>Measured length</p><img alt="First plot" src="{src}"><img alt="Second plot" src="{src}"><table><tr><th>Reading</th></tr>'
            + "".join(f"<tr><td>Entry {j}</td></tr>" for j in range(10))
            + "</table><table><tr><td>Last grid</td></tr></table>"
        )
        payload = self.post(
            "export",
            "convert",
            title="Test",
            format="pptx",
            html=blocks,
            slides=[dict(html=blocks, notes="Examine the units")],
        )
        result = self.post(
            "import", "convert", ext="pptx", data=base64.b64encode(payload).decode()
        )
        self.assertEqual(len(result["slides"]), 5)
        self.assertEqual(result["html"].count("<table>"), 3)
        self.assertEqual(result["html"].count("<img "), 2)
        self.assertIn("Second plot", result["html"])
        self.assertIn("Last grid", result["html"])
        self.assertEqual(result["slides"][0]["notes"], "Examine the units")
        for j in range(10):
            self.assertIn(f"Entry {j}", result["html"])
        self.post(
            "export",
            "convert",
            title="Limit",
            format="pptx",
            status=400,
            html="",
            slides=[dict(html="<h2>Too many</h2>")] * 121,
        )

    def test_conversion(self):
        for ext in ["docx", "pptx"]:
            html = "<h2>Experiment</h2><p>15.2 m/s</p><table><tr><td>time</td></tr></table>"
            data = self.post(
                "export",
                "convert",
                title="Test",
                format=ext,
                html=html,
                slides=[dict(html=html, notes="units")],
            )
            self.assertTrue(zipfile.is_zipfile(io.BytesIO(data)))
            back = self.post(
                "import", "convert", ext=ext, data=base64.b64encode(data).decode()
            )
            self.assertIn("15.2 m/s", back["html"])
            if ext == "pptx":
                self.assertEqual(back["slides"][0]["notes"], "units")
            else:
                self.assertIn("<table>", back["html"])
        html = self.post(
            "import",
            "convert",
            ext="html",
            data=base64.b64encode(b"<h1>OK</h1><script>bad</script>").decode(),
        )["html"]
        self.assertNotIn("script", html)
        self.post("import", "convert", ext="docx", data="AAAA", status=400)
        self.post("import", "convert", ext="pdf", data="AAAA", status=400)

    def test_billing_events(self):
        secret = secrets.token_hex(24)
        p = self.a.member

        def deliver(id, state, at, sign=True):
            raw = json.dumps(
                dict(
                    event_id=id,
                    event_type="subscription.updated",
                    occurred_at=f"2026-12-12T10:00:0{at}Z",
                    data=dict(
                        status=state,
                        custom_data=dict(binding=signing.dumps(p.pk, salt="billing")),
                        id="sub_test",
                        customer_id="test",
                        items=[dict(price=dict(id="pri_test"))],
                    ),
                )
            ).encode()
            ts = str(int(time.time()))
            signature = (
                hmac.digest(secret.encode(), ts.encode() + b":" + raw, "sha256").hex()
                if sign
                else "invalid"
            )
            return self.client.post(
                "/api/webhook",
                data=raw,
                content_type="application/json",
                HTTP_PADDLE_SIGNATURE="ts=" + ts + ";h1=" + signature,
            ).status_code

        with patch.dict(
            os.environ, PADDLE_WEBHOOK_SECRET=secret, PADDLE_TEACHER_MONTHLY="pri_test"
        ):
            self.assertEqual(deliver("e0", "active", 0, False), 403)
            self.assertEqual(deliver("e1", "active", 1), 204)
            self.assertEqual(deliver("e1", "active", 1), 204)
            self.assertEqual(Event.objects.count(), 1)
            p.refresh_from_db()
            self.assertEqual(p.plan, "teacher")
            self.assertEqual(deliver("e3", "canceled", 3), 204)
            self.assertEqual(deliver("e2", "active", 2), 204)
            p.refresh_from_db()
            self.assertEqual(p.plan, "free")
