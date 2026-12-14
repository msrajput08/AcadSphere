from django.test import TestCase, Client
from django.core.management import call_command
from django.utils.timezone import now
from datetime import timedelta
from .models import *
from .middleware import take
from .convert_service import dispatch, Handler
import tempfile, os, sys, socketserver, threading, json, subprocess, time, secrets, hmac
from unittest.mock import patch
from django.core import signing
from .billing import billing


class Extended(TestCase):
    def setUp(self):
        self.people = []
        for name in ("Ada", "Ray", "Eve"):
            u = User.objects.create_user(name)
            Member.objects.create(user=u)
            c = Client()
            c.force_login(u)
            self.people.append((u, c))

    def test_team_lifecycle(self):
        def t(i, op, status=200, **kw):
            r = self.people[i][1].post(
                "/api/teams", dict(action=op, **kw), content_type="application/json"
            )
            self.assertEqual(r.status_code, status, r.content[:250])
            return r.json()

        owner, member, other = [p[0] for p in self.people]
        team = t(0, "create", name="Optics", mark="OP")
        code = t(0, "invite", **team, role="educator")["code"]
        t(1, "accept", code=code)
        t(2, "accept", 404, code=code)
        t(2, "detail", 404, **team)
        t(1, "invite", 403, **team, role="admin")
        t(1, "settings", 403, **team)
        course = Course.objects.create(user=member, name="Lenses")
        course.students.add(other)
        task = course.task_set.create(
            title="Focal length",
            due=now(),
            published=True,
            rubric=[dict(max=10)],
            rules={},
        )
        for i in (1, 2):
            task.submission_set.create(
                user=other, attempt=i, body={}, status="graded", scores=[4 * i]
            )
        t(1, "attach", course=str(course.pk), **team)
        f = File.objects.create(
            user=member, body={"html": "<p>Optics</p>"}, title="Lens"
        )
        t(0, "publish", 404, file=str(f.pk), **team)
        t(1, "publish", file=str(f.pk), **team)
        detail = t(0, "detail", **team)
        self.assertEqual(detail["classes"][0]["mean"], 80)
        self.assertEqual(detail["classes"][0]["received"], 1)
        assignment = detail["classes"][0]["assignments"][0]
        self.assertEqual(
            (assignment["mean"], assignment["received"], assignment["outstanding"]),
            (80, 1, 0),
        )
        self.assertNotIn("Eve", json.dumps(assignment))
        resource = detail["resources"][0]["id"]
        t(0, "copy", resource=resource, **team)
        self.assertEqual(owner.file_set.get().body, f.body)
        t(0, "settings", 400, name="X", mark="X", limit=1, **team)
        seat = str(member.seat_set.get().pk)
        t(0, "role", role="student", seat=seat, **team)
        for k in ["classes", "resources", "roster", "audit"]:
            self.assertEqual(t(1, "detail", **team)[k], [])
        t(1, "publish", 403, file=str(f.pk), **team)
        t(0, "remove", seat=seat, **team)
        t(1, "detail", 404, **team)

    def test_retention_and_throttle(self):
        with patch("academy.middleware.time", return_value=120):
            self.assertEqual(
                [take("test", "u", 2) for _ in range(5)],
                [True, True, False, False, False],
            )
            self.assertTrue(take("test", "v", 2))
        self.assertEqual(Operation.objects.filter(code="limit.test").count(), 1)
        Rate.objects.update(expires=now() - timedelta(seconds=1))
        Ticket.objects.create(resolved=False)
        Ticket.objects.create(resolved=True)
        Ticket.objects.update(created=now() - timedelta(days=120))
        call_command("retention")
        self.assertEqual(Rate.objects.count(), 2)
        call_command("retention", "--apply")
        self.assertFalse(Rate.objects.exists())
        self.assertFalse(Ticket.objects.get().resolved)

    def test_fenced_converter(self):
        with tempfile.TemporaryDirectory() as tmp:
            addr = tmp + "/convert"
            # Exercise the framed protocol over loopback. Docker CI separately verifies the real Unix socket.
            import socket

            native = socket.socket

            class Endpoint(native):
                def __init__(self, *_):
                    super().__init__(socket.AF_INET, socket.SOCK_STREAM)

                def connect(self, dest):
                    assert dest == addr
                    super().connect(server.server_address)

            with socketserver.TCPServer(
                ("127.0.0.1", 0), Handler
            ) as server, patch.dict(os.environ, CONVERT_SOCKET=addr), patch(
                "academy.convert_service.socket",
                socket=Endpoint,
                AF_UNIX=socket.AF_UNIX,
                SOCK_STREAM=socket.SOCK_STREAM,
                SHUT_WR=socket.SHUT_WR,
            ):
                for operation in ("import", "unknown"):
                    thread = threading.Thread(target=server.handle_request)
                    thread.start()
                    if operation == "import":
                        self.assertIn(
                            b"Hello",
                            dispatch(operation, b'{"ext":"txt","data":"SGVsbG8="}'),
                        )
                    else:
                        with self.assertRaises(ValueError):
                            dispatch(operation, b"{}")
                    thread.join(5)
            probe = tmp + "/private"
            open(probe, "wb").close()
            subprocess.run(
                [
                    sys.executable,
                    "-c",
                    """import socket,sys
from academy.isolation import isolate
isolate()
for op in [socket.socket,lambda:open(sys.argv[1]),lambda:open(sys.argv[1],"wb")]:
    try:op()
    except PermissionError:continue
    raise RuntimeError("Restriction missing")
""",
                    probe,
                ],
                check=True,
                timeout=5,
            )

    def test_sandbox_lifecycle(self):
        from .billing import storage

        u, c = self.people[0]
        key = secrets.token_hex(32)
        options = dict(
            PADDLE_WEBHOOK_SECRET=key,
            PADDLE_SANDBOX_KEY="test-only",
            PADDLE_CLIENT_TOKEN="test_client",
            PADDLE_STUDENT_ANNUAL="pri_a",
            PADDLE_INSTITUTION_MONTHLY="pri_i",
            PADDLE_STORAGE_PRICE="pri_disk",
            PADDLE_DISCOUNTS='{"CLASS":"dsc_1"}',
        )

        def send(n, kind, state, ts_delta=0, **overrides):
            data = dict(
                id="txn_test",
                customer_id="ctm_test",
                status=state,
                custom_data=dict(binding=signing.dumps(u.member.pk, salt="billing")),
                items=[{"price": {"id": "pri_disk"}}],
            )
            data.update(overrides)
            raw = json.dumps(
                dict(
                    event_id="test" + str(n),
                    event_type=kind,
                    occurred_at=f"2026-12-12T12:00:{n:02}Z",
                    data=data,
                )
            ).encode()
            ts = str(int(time.time()) + ts_delta)
            sig = hmac.digest(key.encode(), ts.encode() + b":" + raw, "sha256").hex()
            return c.post(
                "/api/webhook",
                data=raw,
                content_type="application/json",
                HTTP_PADDLE_SIGNATURE="ts=" + ts + ";h1=" + sig,
            ).status_code

        def pay(action, **kw):
            return billing(u, dict(action=action, **kw))

        with patch.dict(os.environ, options), patch("academy.billing.call") as provider:
            provider.return_value = dict(
                checkout={"url": "https://example.test/checkout"},
                urls={"general": {"overview": "portal"}},
                url="invoice",
            )
            with self.assertRaises(ValueError):
                pay("storage", discount="invalid")
            self.assertEqual(
                pay("storage", discount="class")["url"], "https://example.test/checkout"
            )
            self.assertEqual(provider.call_args.args[1]["discount_id"], "dsc_1")
            self.assertEqual(send(1, "transaction.completed", "completed", -72), 403)
            self.assertEqual(send(2, "transaction.payment_failed", "past_due"), 204)
            self.assertEqual(Order.objects.get().state, "payment_failed")
            self.assertEqual(storage(u.member), 20)
            self.assertEqual(send(4, "transaction.completed", "completed"), 204)
            self.assertEqual(send(4, "transaction.completed", "completed"), 204)
            self.assertEqual(send(3, "transaction.past_due", "past_due"), 204)
            self.assertEqual(storage(u.member), 270)
            self.assertEqual(pay("portal")["url"], "portal")
            oid = str(Order.objects.get().pk)
            self.assertEqual(pay("invoice", order=oid)["url"], "invoice")
            with self.assertRaises(Order.DoesNotExist):
                billing(self.people[1][0], dict(action="refund", order=oid))
            pay("refund", order=oid, reason="Test return")
            with self.assertRaises(ValueError):
                pay("refund", order=oid, reason="Again")
            adj = dict(type="full", transaction_id="txn_test", action="refund")
            self.assertEqual(send(6, "adjustment.updated", "approved", **adj), 204)
            self.assertEqual(
                send(5, "adjustment.created", "pending_approval", **adj), 204
            )
            self.assertEqual(storage(u.member), 20)
            pay("checkout", plan="student", cycle="annual")
            self.assertEqual(provider.call_args.args[0], "transactions")

            def sub(n, state, price="pri_a", **kw):
                return send(
                    n,
                    "subscription.updated",
                    state,
                    id="sub_1",
                    items=[dict(price={"id": price})],
                    **kw,
                )

            self.assertEqual(sub(7, "active", "unknown"), 400)
            self.assertEqual(sub(8, "active", customer_id="ctm_other"), 400)
            self.assertEqual(sub(9, "active"), 204)
            pay("checkout", plan="institution", cycle="monthly")
            self.assertEqual(provider.call_args.args[2], "PATCH")
            self.assertEqual(sub(10, "active", "pri_i"), 204)
            u.member.refresh_from_db()
            self.assertEqual(u.member.plan, "institution")
            pay("pause")
            self.assertEqual(sub(11, "paused"), 204)
            pay("resume")
            self.assertEqual(sub(12, "active"), 204)
            pay("cancel")
            pay("retain")
            self.assertEqual(sub(13, "past_due"), 204)
            self.assertEqual(sub(14, "canceled"), 204)
            u.member.refresh_from_db()
            self.assertEqual(u.member.plan, "free")
            self.assertEqual(len(pay("history")["orders"]), 1)

    def test_catalog_controls(self):
        from django.core.exceptions import ValidationError

        with self.assertRaises(ValidationError):
            Publication(path="/account/").full_clean()
        path = "/simulations/ionic-bond/"
        download = "/classroom/simulations.html"
        self.assertContains(self.client.get("/simulations/"), download)
        attachment = self.client.get(download)
        self.assertIn("attachment", attachment["Content-Disposition"])
        self.assertIn("noindex", attachment["X-Robots-Tag"])
        # Consume the test client's streaming iterator so it manages the
        # request-finished signal inside the enclosing PostgreSQL test transaction.
        from django.conf import settings

        self.assertEqual(
            b"".join(attachment.streaming_content),
            (settings.BASE_DIR / "classroom.html").read_bytes(),
        )
        self.assertTrue(attachment.closed)
        pub = Publication.objects.create(path=path, active=False)
        self.assertEqual(self.client.get(download).status_code, 404)
        self.assertNotContains(self.client.get("/simulations/"), download)
        self.assertEqual(self.client.get(path).status_code, 404)
        for route in ("/sitemap.xml", "/simulations/", "/"):
            self.assertNotContains(self.client.get(route), path)
        pub.active = True
        pub.guidance = "Compare divalent ions."
        pub.save()
        self.assertContains(self.client.get(path), pub.guidance)
        self.assertContains(self.client.get("/sitemap.xml"), path)
        self.assertFalse(self.people[1][0].has_perm("academy.change_publication"))

    def test_restricted_account_cannot_self_activate(self):
        from django.contrib.auth.tokens import default_token_generator
        from django.core import mail

        a, c = self.people[0]
        a.username = a.email = "disabled@example.test"
        a.is_active = False
        a.save()
        guest = Client()

        def post(**d):
            return guest.post("/api/auth", data=d, content_type="application/json")

        pw = secrets.token_hex(24)
        self.assertEqual(
            post(
                action="register",
                name="Test",
                email=a.email,
                adult=True,
                role="teacher",
                password=pw,
            ).status_code,
            200,
        )
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(
            post(
                action="verify",
                uid=a.pk,
                token=default_token_generator.make_token(a),
                password=pw,
            ).status_code,
            400,
        )
        a.refresh_from_db()
        self.assertFalse(a.is_active)
        a.is_active = True
        a.is_staff = True
        a.set_password(pw)
        a.save()
        self.assertEqual(
            post(action="login", email=a.email, password=pw).status_code, 400
        )
        self.assertEqual(post(action="forgot", email=a.email).status_code, 200)
        self.assertEqual(len(mail.outbox), 0)

    def test_proxy_identity(self):
        with patch.dict(os.environ, TRUSTED_PROXY_IPS="192.0.2.1"), patch(
            "academy.middleware.take", return_value=True
        ) as quota:
            for addr, want in (
                ("192.0.2.1", "198.51.100.1"),
                ("192.0.2.2", "192.0.2.2"),
            ):
                Client().post(
                    "/api/visit",
                    {"path": "/"},
                    content_type="application/json",
                    REMOTE_ADDR=addr,
                    HTTP_X_REAL_IP="198.51.100.1",
                )
                self.assertEqual(quota.call_args.args[1], "ip" + want)

    def test_checkout_page_and_reconciliation(self):
        url = "/billing/checkout/?_ptxn=txn_" + "a" * 26
        self.assertEqual(self.client.get(url).status_code, 404)
        with patch.dict(
            os.environ,
            PADDLE_CLIENT_TOKEN="test_open",
            PADDLE_SANDBOX_KEY="not-public",
            PADDLE_WEBHOOK_SECRET="secret-key",
            PADDLE_STUDENT_ANNUAL="pri_month",
        ):
            r = self.client.get(url)
            self.assertContains(r, "test_open")
            self.assertNotContains(r, "not-public")
            self.assertIn("noindex", r.headers["X-Robots-Tag"])
            self.assertNotIn(
                "paddle.com", self.client.get("/")["Content-Security-Policy"]
            )
            self.assertEqual(
                self.client.get("/billing/checkout/?_ptxn=bad").status_code, 400
            )
            m = self.people[0][0].member
            m.customer = "customer1"
            m.subscription = "sub_1"
            m.save()
            s = dict(
                id=m.subscription,
                customer_id="customer2",
                status="active",
                items=[dict(price=dict(id="pri_month"))],
                updated_at="2026-12-13T11:24:32Z",
            )
            with patch("academy.billing.call", return_value=s):
                with self.assertRaises(ValueError):
                    billing(m.user, {"action": "reconcile"})
                s["customer_id"] = m.customer
                for _ in range(2):
                    self.assertTrue(
                        billing(m.user, {"action": "reconcile"})["refreshed"]
                    )
                m.refresh_from_db()
                self.assertEqual(m.plan, "student")
                self.assertEqual(m.event_set.count(), 1)

    def test_no_unisolated_fallback_outside_local(self):
        body = dict(action="import", ext="txt", data="SGVsbG8=")
        for env in ("staging", "production"):
            with patch.dict(os.environ, APP_ENV=env, CONVERT_SOCKET=""), patch(
                "academy.convert_service.local"
            ) as local:
                response = self.client.post(
                    "/api/convert", body, content_type="application/json"
                )
                self.assertEqual(response.status_code, 503)
                local.assert_not_called()

    def test_downgrade_cannot_reuse_bigger_seat_limit(self):
        owner, member, other = [p[0] for p in self.people]
        org = Institution.objects.create(user=owner, name="School", limit=200)
        org.seat_set.create(user=owner, role="owner")
        with patch.dict("academy.teams.PLANS", free={"seats": 1}):
            r = self.people[0][1].post(
                "/api/teams",
                dict(action="invite", id=str(org.pk), role="student"),
                content_type="application/json",
            )
            self.assertEqual(r.status_code, 400)
            self.assertFalse(Invitation.objects.exists())
