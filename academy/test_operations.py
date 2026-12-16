import os
from io import StringIO
from unittest.mock import patch
from datetime import timedelta
from django.test import TestCase
from django.core import mail
from django.core.management import call_command, CommandError
from django.contrib.sessions.models import Session
from django.utils.timezone import now
from .models import Operation, Device, User


class Operations(TestCase):
    @patch.dict(os.environ, ALERT_EMAIL="admin@example.test")
    def test_alerts_are_aggregate_retryable_and_limited(self):
        def monitor(send=True):
            call_command("monitor", send=send, stdout=StringIO())

        Operation.objects.create(code="private-document-name", severity="warning")
        monitor()
        self.assertEqual(len(mail.outbox), 0)
        Operation.objects.bulk_create(
            [Operation(code="convert.503", severity="warning") for _ in range(3)]
        )
        monitor(False)
        self.assertEqual(len(mail.outbox), 0)
        with patch(
            "academy.management.commands.monitor.send_mail", side_effect=OSError()
        ):
            with self.assertRaises(CommandError):
                monitor()
        monitor()
        monitor()
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("server errors 3", mail.outbox[0].body)
        self.assertNotIn("private-document", mail.outbox[0].body)

    def test_orphan_cleanup_keeps_live_devices(self):
        u = User.objects.create_user("author")
        Session.objects.create(
            session_key="active",
            session_data="",
            expire_date=now() + timedelta(hours=1),
        )
        for key in ("active", "expired"):
            Device.objects.create(user=u, key=key, agent="test")
        Device.objects.update(created=now() - timedelta(days=3))
        call_command("retention", stdout=StringIO())
        self.assertEqual(Device.objects.count(), 2)
        call_command("retention", apply=True, stdout=StringIO())
        self.assertEqual(Device.objects.get().key, "active")

    @patch.dict(os.environ, APP_ENV="production", CLAMD_SOCKET="")
    def test_production_import_requires_clean_screening(self):
        from .scan import check_upload, Rejected

        payload = b'{"data":"SGVsbG8="}'
        with self.assertRaises(OSError):
            check_upload(payload)
        with patch.dict(os.environ, CLAMD_SOCKET="/test/clamd"), patch(
            "academy.scan.socket.socket"
        ) as socket:
            file = (
                socket.return_value.__enter__.return_value.makefile.return_value.__enter__.return_value
            )
            for reply, exception in [
                (b"stream: test FOUND\0", Rejected),
                (b"daemon error\0", OSError),
                (b"", OSError),
                (b"stream: OK", OSError),
            ]:
                file.read.return_value = reply
                with self.assertRaises(exception):
                    check_upload(payload)
            file.read.return_value = b"stream: OK\0"
            check_upload(payload)

    @patch.dict(os.environ, APP_ENV="production", CLAMD_SOCKET="")
    def test_scanner_failure_precedes_conversion_and_is_private(self):
        from .scan import Rejected

        def submit():
            return self.client.post(
                "/api/convert",
                {"action": "import", "ext": "txt", "data": "SGVsbG8="},
                content_type="application/json",
            )

        with patch("academy.convert_service.socket.socket") as transport:
            self.assertEqual(submit().status_code, 503)
            for error, status in [
                (Rejected("private"), 400),
                (TimeoutError("private"), 503),
            ]:
                with patch("academy.scan.check_upload", side_effect=error):
                    response = submit()
                    self.assertEqual(response.status_code, status)
                    self.assertNotIn("private", response.json()["error"])
            transport.assert_not_called()

    def test_evaluator_membership_revoked_while_signed_in(self):
        from .models import Member

        address = "approved@example.test"
        person = User.objects.create_user(address, email=address)
        Member.objects.create(user=person)
        self.client.force_login(person)

        def api(**data):
            return self.client.post("/api/auth", data, content_type="application/json")

        with self.settings(EVALUATION_USERS={address}):
            self.assertEqual(api(action="export").status_code, 200)
        with self.settings(EVALUATION_USERS=set()):
            self.assertEqual(api(action="export").status_code, 403)
            self.assertNotIn("_auth_user_id", self.client.session)
            self.assertEqual(
                api(
                    action="register",
                    name="Test",
                    email="unlisted@example.test",
                    adult=True,
                    role="student",
                    password="temporary-example-23",
                ).status_code,
                400,
            )
            self.assertEqual(len(mail.outbox), 0)
        with self.settings(EVALUATION_USERS={"adult@example.test"}):
            for flag in (1, "true", False):
                result = api(
                    action="register",
                    name="Test",
                    email="adult@example.test",
                    adult=flag,
                    role="student",
                    password="temporary-example-23",
                )
                self.assertEqual(result.status_code, 400)
            self.assertFalse(User.objects.filter(email="adult@example.test").exists())

    def test_export_omits_bearer_links_and_invitations(self):
        from .models import Member, File, Course

        user = User.objects.create_user("writer")
        Member.objects.create(user=user, formatting={"thesis": {"size": 11}})
        self.client.force_login(user)
        File.objects.create(
            user=user, title="Lens", link="private-share-token", body={"html": "lab"}
        )
        course = Course.objects.create(user=user, name="Physics")
        res = self.client.post(
            "/api/auth", dict(action="export"), content_type="application/json"
        )
        self.assertEqual(res.json()["files"][0]["body"]["html"], "lab")
        self.assertEqual(res.json()["formatting"]["thesis"]["size"], 11)
        self.assertNotContains(res, "private-share-token")
        self.assertNotContains(res, course.invite)

    def test_expired_signup_excludes_activated_staff_and_suspended(self):
        from .models import Member

        for i in range(6):
            user = User.objects.create_user(
                "user" + str(i),
                is_staff=i == 2,
                is_active=i == 1,
                date_joined=now() - timedelta(days=0 if i == 3 else 30),
            )
            Member.objects.create(
                user=user, awaiting_activation=i != 4, suspended=i == 5
            )
        call_command("retention", stdout=StringIO())
        self.assertEqual(User.objects.count(), 6)
        call_command("retention", apply=True, stdout=StringIO())
        self.assertEqual(User.objects.count(), 5)
        self.assertFalse(User.objects.filter(username="user0").exists())

    def test_webhook_rotation_is_time_bounded(self):
        from .billing import signature_matches
        import hmac

        t = 1800000000
        body = b"synthetic"

        def signed(key):
            return (
                f"ts={t};h1="
                + hmac.digest(key, str(t).encode() + b":" + body, "sha256").hex()
            )

        def accepts(header, when=t, key="current"):
            return signature_matches(header, body, key, when)

        with patch.dict(
            os.environ,
            PADDLE_WEBHOOK_PREVIOUS_SECRET="prior",
            PADDLE_WEBHOOK_PREVIOUS_UNTIL=str(t + 30),
        ):
            self.assertTrue(accepts(signed(b"prior")))
            self.assertFalse(accepts(signed(b"prior"), t + 30))
            self.assertTrue(accepts(signed(b"current"), t + 31))
            self.assertFalse(accepts(signed(b"prior"), key=""))
            self.assertFalse(accepts(signed(b"current"), t + 61))
            self.assertFalse(accepts(signed(b"current") + ";ts=" + str(t)))
            self.assertFalse(accepts(signed(b"unrelated")))
            self.assertTrue(
                accepts(signed(b"unrelated") + ";" + signed(b"current").split(";")[1])
            )
            self.assertFalse(accepts("ts=invalid;h1=text"))
            os.environ["PADDLE_WEBHOOK_PREVIOUS_UNTIL"] = str(t + 86401)
            self.assertFalse(accepts(signed(b"prior")))
