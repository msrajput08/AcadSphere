from datetime import timedelta
from django.test import TestCase
from django.contrib.admin.models import LogEntry
from django.contrib.auth.models import Permission, User
from django.contrib.sessions.models import Session
from django.core.exceptions import ValidationError
from django.utils.timezone import now
from django_otp.plugins.otp_totp.models import TOTPDevice
from .models import (
    Member,
    File,
    Cursor,
    EditBatch,
    Device,
    Operation,
    Ticket,
    PlanPolicy,
    Institution,
    Seat,
)
from .billing import catalog_plans, storage
from .allowances import budget, licensed
from .workspace import courses
from .teams import teams


class StaffOperations(TestCase):
    def setUp(self):
        self.staff = User.objects.create_user("staff", is_staff=True)
        self.user = User.objects.create_user("learner")
        self.member = Member.objects.create(user=self.user)
        self.file = File.objects.create(
            user=self.user,
            title="hidden thesis",
            body={"html": "private words"},
            access="edit",
            link="secret-link-for-test",
        )
        self.client.force_login(self.staff)
        device = TOTPDevice.objects.create(user=self.staff, confirmed=True)
        session = self.client.session
        session["otp_device_id"] = device.persistent_id
        session.save()

    def grant(self, *names):
        self.staff.user_permissions.add(*Permission.objects.filter(codename__in=names))

    def action(self, model, action, *ids):
        return self.client.post(
            "/admin/academy/" + model + "/",
            {"_selected_action": [str(pk) for pk in ids], "action": action},
        )

    def test_operator_projection_and_no_privilege_escalation(self):
        self.grant(
            "view_ticket",
            "view_member",
            "change_member",
            "change_user",
            "view_user",
            "view_group",
            "view_totpdevice",
        )
        response = self.client.get("/admin/")
        self.assertContains(response, "Open requests")
        for hidden in (
            "Stored JSON",
            "Service checks",
            "Payment events",
            "TOTP devices",
            "Authentication and Authorization",
        ):
            self.assertNotContains(response, hidden)
        for path in (
            "auth/user/",
            "auth/group/",
            "otp_totp/totpdevice/",
            "academy/file/",
            "academy/planpolicy/",
            "autocomplete/",
        ):
            self.assertEqual(self.client.get("/admin/" + path).status_code, 403, path)
        self.assertEqual(
            self.client.post(
                f"/admin/academy/member/{self.member.pk}/change/", {"role": "teacher"}
            ).status_code,
            403,
        )
        self.action("member", "suspend", self.member.pk)
        self.member.refresh_from_db()
        self.assertFalse(self.member.suspended)
        self.assertEqual(self.member.role, "student")
        self.grant("view_operation", "view_visit", "view_institution", "view_event")
        Operation.objects.create(code="convert.503", severity="warning")
        response = self.client.get("/admin/")
        self.assertContains(response, "1 server errors")
        self.assertContains(response, "Payment events")
        self.assertContains(response, "Connected")

    def test_abuse_report_does_not_copy_shared_material(self):
        record = dict(
            report=self.file.link,
            topic="Private information",
            email="contact@example.test",
            details="Review this link",
        )
        self.assertEqual(
            self.client.post(
                "/api/contact", record, content_type="application/json"
            ).status_code,
            200,
        )
        t = Ticket.objects.get(abuse=True)
        self.assertEqual(t.reported_file_id, self.file.pk)
        self.assertNotIn(self.file.link, str(t.__dict__))
        self.grant("view_ticket")
        page = f"/admin/academy/ticket/{t.pk}/change/"
        self.assertNotContains(self.client.get(page), str(self.file.pk))
        self.grant("view_file")
        response = self.client.get(page)
        self.assertContains(response, str(self.file.pk))
        self.assertNotContains(response, self.file.link)
        self.file.delete()
        self.assertGreaterEqual(
            self.client.post(
                "/api/contact", record, content_type="application/json"
            ).status_code,
            400,
        )
        self.assertEqual(Ticket.objects.count(), 1)
        self.assertIsNone(Ticket.objects.get().reported_file_id)

    def test_privacy_and_link_closure(self):
        self.grant("view_file", "delete_file")
        f = self.file
        Cursor.objects.create(user=self.user, file=f, client="one", offset=0)
        EditBatch.objects.create(file=f, version=1, client="one", steps=[])
        page = f"/admin/academy/file/{f.pk}/"
        response = self.client.get(page + "change/")
        self.assertContains(response, "document")
        for hidden in ("hidden thesis", "private words", f.link):
            self.assertNotContains(response, hidden)
        self.assertEqual(
            self.client.post(page + "delete/", {"post": "yes"}).status_code, 403
        )
        self.action("file", "revoke", f.pk)
        f.refresh_from_db()
        self.assertIsNotNone(f.link)
        self.grant("change_file")
        self.action("file", "revoke", f.pk)
        f.refresh_from_db()
        self.assertEqual(
            (f.link, f.access, f.body), (None, "private", {"html": "private words"})
        )
        self.assertFalse(EditBatch.objects.exists() or Cursor.objects.exists())
        self.assertTrue(
            LogEntry.objects.filter(
                user=self.staff, object_id=str(f.pk), change_message="share.revoked"
            ).exists()
        )

    def test_account_suspension_and_activation_boundary(self):
        self.grant("view_member", "restrict_member")
        other = Member.objects.create(
            user=User.objects.create_user("new", is_active=False),
            awaiting_activation=True,
        )
        manager = Member.objects.create(user=self.staff)
        key = "device"
        Device.objects.create(user=self.user, key=key, agent="test")
        Session.objects.create(
            session_key=key, expire_date=now() + timedelta(days=1), session_data=""
        )
        for action, active in [("suspend", False), ("restore", True)]:
            self.action("member", action, self.member.pk, other.pk, manager.pk)
            for m, expected in [(self.member, active), (other, False), (manager, True)]:
                m.refresh_from_db()
                self.assertEqual(m.user.is_active, expected)
            self.assertFalse(
                Session.objects.filter(pk=key).exists() or Device.objects.exists()
            )
        self.assertEqual(
            Operation.objects.filter(
                actor=self.staff, code__startswith="account."
            ).count(),
            2,
        )

    def test_ticket_identity_and_details_immutable(self):
        t = Ticket.objects.create(
            topic="Support", email="student@example.test", details="Original"
        )
        self.grant("change_ticket", "delete_ticket")
        self.client.post(
            f"/admin/academy/ticket/{t.pk}/change/",
            {
                "topic": "Replaced",
                "email": "other@example.test",
                "details": "Edited",
                "resolved": "on",
            },
        )
        t.refresh_from_db()
        self.assertEqual(
            (t.topic, t.email, t.details, t.resolved),
            ("Support", "student@example.test", "Original", True),
        )
        self.assertEqual(
            self.client.post(
                f"/admin/academy/ticket/{t.pk}/delete/", {"post": "yes"}
            ).status_code,
            403,
        )

    def test_config_and_quota_override(self):
        for fields in (
            dict(plan="free", usd=1, inr=1),
            dict(plan="teacher", inr=399),
            dict(plan="student", return_batch=51),
            dict(plan="free"),
            dict(plan="guest", storage=40),
        ):
            with self.assertRaises(ValidationError):
                PlanPolicy(**fields).full_clean()
        self.grant("view_planpolicy", "add_planpolicy", "change_planpolicy")
        result = self.client.post(
            "/admin/academy/planpolicy/add/",
            dict(
                plan="student",
                storage="45",
                conversions="1",
                classes="0",
                usd="2.50",
                inr="190",
                progress="false",
            ),
        )
        self.assertEqual(result.status_code, 302)
        self.member.plan = "student"
        self.member.state = "active"
        self.member.save()
        self.assertEqual(catalog_plans()["student"]["usd"], "2.50")
        self.assertEqual(storage(self.member), 45)
        self.assertFalse(catalog_plans()["student"]["progress"])
        self.assertTrue(budget("staff-fixture", "student", True))
        self.assertFalse(budget("staff-fixture", "student", True))
        with self.assertRaises(ValueError):
            courses(self.user, dict(action="create", name="Lab", subject="Physics"))
        PlanPolicy.objects.all().delete()
        self.assertEqual(storage(self.member), 250)

    def test_late_webhook_cuts_direct_and_borrowed_access(self):
        m = self.member
        org = Institution.objects.create(user=self.user, name="Test", limit=200)
        Seat.objects.create(user=self.user, institution=org, role="owner")
        student = Member.objects.create(user=User.objects.create_user("other"))
        Seat.objects.create(user=student.user, institution=org, role="educator")
        m.plan = "institution"
        for action in ["cancel", "pause"]:
            m.scheduled = action
            m.state = "trialing"
            m.effective_at = now() + timedelta(minutes=10)
            m.save()
            self.assertEqual(
                (licensed(m), licensed(student)), ("institution", "teacher")
            )
            m.effective_at = now()
            m.save()
            self.assertEqual((licensed(m), licensed(student)), ("free", "free"))
            with self.assertRaises(ValueError):
                teams(self.user, dict(action="create", name="Excess", mark="X"))
        m.scheduled = ""
        for state in ("past_due", "canceled", "paused", "unknown"):
            m.state = state
            m.save()
            self.assertEqual((licensed(m), licensed(student)), ("free", "free"))

    def test_scoped_totals_and_event_expiry(self):
        from .models import Visit, Event
        from .operations import overview

        Visit.objects.create(path="/one/", count=27)
        Visit.objects.create(path="/two/", count=10)
        older = Event.objects.create(
            event="earlier", kind="transaction.completed", state="ok"
        )
        Event.objects.filter(pk=older.pk).update(created=now() - timedelta(days=2))
        Event.objects.create(event="latest", kind="subscription.updated", state="ok")
        self.grant("view_event", "view_file", "view_visit")

        def read():
            return {
                label: value
                for _, label, value in overview(User.objects.get(pk=self.staff.pk))[
                    "metrics"
                ]
            }

        metrics = read()
        self.assertEqual(metrics["Payment events · 24 h"], 1)
        self.assertEqual(metrics["Recorded page views"], 37)
        self.assertEqual(metrics["Files including trash"], 1)
        self.assertGreater(metrics["Stored JSON characters"], 0)
        self.staff.user_permissions.clear()
        self.assertEqual(read(), {})
        self.assertEqual(self.client.get("/admin/academy/file/").status_code, 403)


class RetentionWindow(TestCase):
    def test_closure_window_and_reopening(self):
        from django.core.management import call_command
        from io import StringIO
        from .operations import job_health

        self.staff = User.objects.create_user("helper", is_staff=True)
        self.client.force_login(self.staff)
        device = TOTPDevice.objects.create(user=self.staff, confirmed=True)
        session = self.client.session
        session["otp_device_id"] = device.persistent_id
        session.save()
        self.staff.user_permissions.add(
            Permission.objects.get(codename="change_ticket")
        )
        ticket = Ticket.objects.create(
            topic="Access", email="author@example.test", details="Original"
        )
        url = f"/admin/academy/ticket/{ticket.pk}/change/"
        old = now() - timedelta(days=120)
        Ticket.objects.update(created=old)

        def save(closed):
            r = self.client.post(
                url,
                {"resolved": "on", "resolved_at": old.isoformat()} if closed else {},
            )
            self.assertEqual(r.status_code, 302)
            ticket.refresh_from_db()
            self.assertEqual(ticket.resolved, closed)

        def clean():
            call_command("retention", apply=True, stdout=StringIO())

        save(True)
        first = ticket.resolved_at
        self.assertGreater(first, old)
        clean()
        save(True)
        self.assertEqual(ticket.resolved_at, first)
        save(False)
        self.assertIsNone(ticket.resolved_at)
        clean()
        save(True)
        self.assertGreater(ticket.resolved_at, first)
        Ticket.objects.update(resolved_at=old)
        clean()
        self.assertFalse(Ticket.objects.exists())
        self.assertEqual(job_health(now())[1]["state"], "On schedule")
        self.assertEqual(job_health(now() + timedelta(hours=27))[1]["state"], "Overdue")
