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
