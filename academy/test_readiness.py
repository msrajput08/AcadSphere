import os
from io import StringIO
from datetime import timedelta
from unittest.mock import patch
from django.core import mail
from django.core.management import call_command, CommandError
from django.test import TestCase, override_settings
from django.utils.timezone import now
from .models import Maintenance, Operation, User
from .operations import job_health, overview

CHECK = "academy.management.commands.check_services."


@override_settings(ACCOUNT_MAIL_QUEUED=True)
class Diagnostics(TestCase):
    def run_check(self, **opts):
        call_command("check_services", stdout=StringIO(), **opts)

    def beat(self):
        call_command("deliver_account_mail", send=True, stdout=StringIO())

    def test_runtime_probe_and_absent_stale_or_failed_worker(self):
        with self.assertRaisesRegex(CommandError, "account_mail"):
            self.run_check(worker_only=True)
        self.beat()
        self.run_check(worker_only=True)
        self.run_check(record=True)
        self.assertFalse(Maintenance.objects.get(job="services").failed)
        Maintenance.objects.filter(job="account_mail").update(
            finished=now() - timedelta(minutes=4)
        )
        with self.assertRaisesRegex(CommandError, "account_mail"):
            self.run_check(worker_only=True)
        Maintenance.objects.filter(job="account_mail").update(
            finished=now(), failed=True
        )
        with self.assertRaisesRegex(CommandError, "account_mail"):
            self.run_check(worker_only=True)
        self.assertFalse(mail.outbox)

    def test_probe_redacts_transport_errors_and_detects_bad_output(self):
        self.beat()
        with patch(CHECK + "database_ready", return_value=False), patch(
            CHECK + "dispatch", side_effect=OSError("sensitive-path")
        ):
            with self.assertRaises(CommandError) as err:
                self.run_check(record=True)
            self.assertIn("database/migrations", str(err.exception))
            self.assertIn("conversion", str(err.exception))
            self.assertNotIn("sensitive", str(err.exception))
            self.assertTrue(Maintenance.objects.get(job="services").failed)
        with patch(CHECK + "dispatch", return_value=b'{"html":"wrong"}'):
            with self.assertRaisesRegex(CommandError, "conversion"):
                self.run_check()

    @override_settings(APP_ENV="production")
    @patch.dict(os.environ, ALERT_EMAIL="ops@example.test")
    def test_strict_fails_closed_on_missing_configuration_and_jobs(self):
        self.beat()
        with patch(CHECK + "dispatch", return_value=b'{"html":"<p>Hello</p>"}'):
            with self.assertRaises(CommandError) as err:
                self.run_check(strict=True)
            for label in (
                "configuration",
                "retention",
                "monitor",
                "archive",
                "services",
            ):
                self.assertIn(label, str(err.exception))
            self.assertFalse(mail.outbox)

    @override_settings(APP_ENV="production")
    def test_archive_timestamp_does_not_refresh_during_recheck(self):
        def record(stamp):
            call_command("record_archive", stamp)

        fmt = "%Y%m%dT%H%M%SZ"
        created = (now() - timedelta(hours=25)).replace(microsecond=0)
        record(created.strftime(fmt))
        self.assertEqual(Maintenance.objects.get().finished, created)

        def health(when):
            return next(j["state"] for j in job_health(when) if j["name"] == "archive")

        self.assertEqual(health(now()), "On schedule")
        self.assertEqual(health(now() + timedelta(hours=2)), "Overdue")
        for invalid in (
            "somefile",
            (now() + timedelta(days=1)).strftime(fmt),
            (now() - timedelta(days=2)).strftime(fmt),
        ):
            with self.assertRaises(CommandError):
                record(invalid)
        record("failed")
        self.assertEqual(health(now()), "Failed")

    @patch.dict(os.environ, ALERT_EMAIL="ops@example.test")
    def test_alert_and_staff_summary_exclude_identifiers(self):
        self.beat()
        call_command("monitor", send=True, stdout=StringIO())
        self.assertFalse(mail.outbox)
        user = User.objects.create_user("private@example.test")
        Operation.objects.create(code="mail.failed", severity="warning", actor=user)
        self.assertIsNone(overview(user)["health"])
        user.is_superuser = True
        self.assertEqual(overview(user)["health"]["mail"]["lost"], 1)
        call_command("monitor", send=True, stdout=StringIO())
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("expired or failed 1", mail.outbox[0].body)
        self.assertNotIn(user.username, mail.outbox[0].body)
        with self.assertRaisesRegex(CommandError, "delivery"):
            self.run_check()
