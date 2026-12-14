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
