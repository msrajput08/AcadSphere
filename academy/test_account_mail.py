import re
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import StringIO
from threading import Barrier
from unittest.mock import patch

from django.contrib.sessions.models import Session
from django.core import mail
from django.core.management import call_command, CommandError
from django.db import connections, transaction
from django.test import (
    Client,
    TestCase,
    TransactionTestCase,
    override_settings,
    skipUnlessDBFeature,
)
from django.utils.timezone import now

from .account_mail import claim, deliver_one, finish, request_mail
from .models import AccountMail, Device, Maintenance, Member, Operation, Rate, User


@override_settings(ACCOUNT_MAIL_QUEUED=True)
class AccountDelivery(TestCase):
    def setUp(self):
        self.address = "reader@example.test"
        self.pw = secrets.token_hex(16)

    def action(self, action, client=None, status=200, **data):
        result = (client or self.client).post(
            "/api/auth", {"action": action, **data}, content_type="application/json"
        )
        self.assertEqual(result.status_code, status, result.content[:120])
        return result.json()

    def setup_account(self):
        u = User.objects.create_user(self.address, self.address, self.pw)
        Member.objects.create(user=u)
        return u

    def test_deferred_verification_preview_cooldown_and_activation(self):
        form = dict(
            email=self.address,
            name="Reader",
            password=self.pw,
            role="student",
            adult=True,
        )
        self.action("register", **form)
        self.action("register", **form)
        row = repr(AccountMail.objects.values().get())
        self.assertNotIn(self.address, row)
        self.assertNotIn(self.pw, row)
        self.assertNotIn("verify/#", row)
        stream = StringIO()
        call_command("deliver_account_mail", stdout=stream)
        self.assertIn("messages: 1", stream.getvalue())
        self.assertFalse(Maintenance.objects.exists())
        self.assertFalse(mail.outbox)
        call_command("deliver_account_mail", send=True, stdout=stream)
        self.assertEqual(len(mail.outbox), 1)
        self.assertNotIn(self.address, stream.getvalue())
        self.action("register", **form)
        self.assertFalse(AccountMail.objects.exists())
        uid, token = re.search(r"/verify/#(\d+)/([\w-]+)", mail.outbox[0].body).groups()
        self.action("verify", uid=uid, token=token, password=self.pw)
        self.action("verify", uid=uid, token=token, password=self.pw, status=400)
        self.assertTrue(User.objects.get(pk=uid).is_active)

    def test_no_relay_when_unknown_and_rollback_leaves_no_job(self):
        unknown = self.action("forgot", email="absent@example.test")
        self.assertFalse(AccountMail.objects.exists())
        user = self.setup_account()
        with transaction.atomic():
            request_mail(user, "reset")
            self.assertTrue(AccountMail.objects.exists())
            transaction.set_rollback(True)
        self.assertFalse(AccountMail.objects.exists())
        self.assertEqual(unknown, self.action("forgot", email=self.address))
        self.assertTrue(AccountMail.objects.exists())
        user.delete()
        self.assertIsNone(deliver_one())
        self.assertFalse(mail.outbox)

    def test_failed_relay_backoff_recovery_and_redaction(self):
        request_mail(self.setup_account(), "reset")
        stream = StringIO()
        with patch(
            "academy.account_mail.send_mail", side_effect=OSError("secret-relay-value")
        ):
            call_command("deliver_account_mail", send=True, stdout=stream)
        self.assertNotIn("secret-relay-value", stream.getvalue())
        self.assertEqual(Operation.objects.get().code, "mail.retry")
        job = AccountMail.objects.get()
        self.assertEqual(job.attempts, 1)
        self.assertIsNone(job.lease)
        self.assertGreater(job.due, now())
        self.assertIsNone(deliver_one())
        AccountMail.objects.update(due=now())
        self.assertEqual(deliver_one(), "sent")
        self.assertEqual(mail.outbox[0].to, [self.address])
        self.assertEqual(AccountMail.objects.count(), 0)

    @patch("academy.account_mail.send_mail", return_value=0)
    def test_exhaustion_and_expiry(self, relay):
        user = self.setup_account()
        request_mail(user, "reset")
        for expected in ["retry"] * 4 + ["failed"]:
            AccountMail.objects.update(due=now())
            self.assertEqual(deliver_one(), expected)
        self.assertIsNone(deliver_one())
        Rate.objects.update(expires=now())
        request_mail(user, "reset")
        AccountMail.objects.update(expires=now())
        self.assertEqual(deliver_one(), "expired")
        self.assertEqual(relay.call_count, 5)
        self.assertFalse(AccountMail.objects.exists())

    def test_state_changes_invalidate_pending_mail(self):
        user = self.setup_account()

        def stale():
            self.assertEqual(deliver_one(), "discarded")
            Rate.objects.update(expires=now())

        request_mail(user, "reset")
        with override_settings(EVALUATION_USERS=set()):
            stale()
        request_mail(user, "reset")
        with override_settings(ORIGIN="https://new.example.test"):
            stale()
        for field, value in [("last_login", now()), ("password", "!disabled")]:
            request_mail(user, "reset")
            User.objects.filter(pk=user.pk).update(**{field: value})
            stale()
        user.set_password(self.pw)
        user.save(update_fields=["password"])
        request_mail(user, "reset")
        Member.objects.filter(user=user).update(suspended=True)
        stale()
        Member.objects.filter(user=user).update(suspended=False)
        request_mail(user, "reset")
        User.objects.filter(pk=user.pk).update(
            email="another@example.test", username="another@example.test"
        )
        stale()
        self.assertFalse(mail.outbox)

    def test_worker_loss_and_late_acknowledgement(self):
        request_mail(self.setup_account(), "reset")
        interrupted = claim()
        self.assertIsNone(claim())
        AccountMail.objects.update(due=now())
        replacement = claim()
        self.assertNotEqual(replacement.lease, interrupted.lease)
        self.assertEqual(finish(interrupted, "sent"), "superseded")
        self.assertEqual(AccountMail.objects.get().lease, replacement.lease)
        self.assertEqual(finish(replacement, "sent"), "sent")
        self.assertEqual(Operation.objects.count(), 1)
        for options in [dict(limit=101), dict(limit=0), dict(watch=True)]:
            with self.assertRaises(CommandError):
                call_command("deliver_account_mail", **options)

    def test_revoke_others_and_password_change_keep_only_current(self):
        user = self.setup_account()
        other = Client()

        def login(client):
            self.action("login", client, email=self.address, password=self.pw)

        login(self.client)
        login(other)
        self.action("revoke_others", password="incorrect", status=400)
        self.assertEqual(Device.objects.count(), 2)
        before = self.client.session.session_key
        self.action("revoke_others", password=self.pw)
        self.assertEqual(Device.objects.get().key, before)
        self.action("sessions", other, status=403)
        login(other)
        request_mail(user, "reset")
        self.action("password", password=self.pw, new=secrets.token_hex(16))
        self.assertFalse(AccountMail.objects.exists())
        self.assertNotEqual(self.client.session.session_key, before)
        self.assertEqual(Device.objects.get().key, self.client.session.session_key)
        self.assertTrue(self.action("sessions")["items"][0]["current"])
        self.action("sessions", other, status=403)
        self.action("logout")
        self.assertFalse(Device.objects.exists())

    def test_reset_revokes_two_devices_and_cannot_replay(self):
        self.setup_account()
        second = Client()
        for c in [self.client, second]:
            self.action("login", c, email=self.address, password=self.pw)
        self.action("forgot", email=self.address)
        self.assertEqual(deliver_one(), "sent")
        uid, token = re.search(r"/reset/#(\d+)/([\w-]+)", mail.outbox[0].body).groups()
        payload = dict(uid=uid, token=token, password=secrets.token_hex(16))
        self.action("reset", **payload)
        self.assertFalse(Device.objects.exists())
        self.assertFalse(Session.objects.exists())
        self.action("sessions", second, status=403)
        self.action("reset", status=400, **payload)


@override_settings(ACCOUNT_MAIL_QUEUED=True)
class QueueContention(TransactionTestCase):
    @skipUnlessDBFeature("has_select_for_update_skip_locked")
    def test_two_workers_claim_once(self):
        address = "contention@example.test"
        user = User.objects.create_user(address, address, secrets.token_hex(16))
        request_mail(user, "reset")
        barrier = Barrier(2, timeout=10)

        def acquire(_):
            try:
                barrier.wait()
                return claim() is not None
            finally:
                connections.close_all()

        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(acquire, range(2))), [False, True])
        self.assertEqual(AccountMail.objects.get().attempts, 1)
