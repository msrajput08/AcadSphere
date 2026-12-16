"""Regression coverage for institution-first invitation locking."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event as ThreadEvent, current_thread, main_thread
from unittest.mock import patch

from django.db import close_old_connections, connection, transaction
from django.db.models.query import QuerySet
from django.test import TestCase, TransactionTestCase, skipUnlessDBFeature
from django.utils.timezone import now

from .models import Institution, Invitation, Member, Seat, User
from .teams import teams


class InvitationLocking(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("team-owner")
        self.learner = User.objects.create_user("team-learner")
        for user in (self.owner, self.learner):
            Member.objects.create(user=user)
        self.team = teams(self.owner, dict(action="create", name="Lab", mark="L"))
        self.code = teams(
            self.owner, dict(action="invite", role="student", **self.team)
        )["code"]

    def accept(self):
        return teams(self.learner, dict(action="accept", code=self.code))

    def test_accept_locks_parent_before_invitation_and_consumes_once(self):
        acquired = []
        original = QuerySet.select_for_update

        def record(queryset, *args, **kwargs):
            acquired.append(queryset.model)
            return original(queryset, *args, **kwargs)

        with patch.object(QuerySet, "select_for_update", record):
            self.assertEqual(self.accept(), self.team)
        self.assertEqual(acquired, [Institution, Invitation])
        self.assertTrue(
            Seat.objects.filter(user=self.learner, institution_id=self.team["id"]).exists()
        )
        self.assertFalse(Invitation.objects.exists())
        with self.assertRaises(Invitation.DoesNotExist):
            self.accept()
        self.assertEqual(self.learner.seat_set.count(), 1)

    def test_expiry_rechecked_after_parent_lock(self):
        before = now()
        Invitation.objects.update(expires=before + timedelta(seconds=1))
        with patch(
            "academy.teams.now",
            side_effect=[before, before + timedelta(seconds=2)],
        ):
            with self.assertRaises(Invitation.DoesNotExist):
                self.accept()
        self.assertFalse(self.learner.seat_set.exists())
        self.assertTrue(Invitation.objects.exists())

    def test_revocation_between_lookup_and_lock_cannot_create_seat(self):
        original = QuerySet.select_for_update

        def revoke_before_lock(queryset, *args, **kwargs):
            if queryset.model is Institution:
                # Simulate disappearance after the non-locking parent lookup.
                Invitation.objects.all().delete()
            return original(queryset, *args, **kwargs)

        with patch.object(QuerySet, "select_for_update", revoke_before_lock):
            with self.assertRaises(Invitation.DoesNotExist):
                self.accept()
        self.assertFalse(self.learner.seat_set.exists())
        # The simulated deletion rolled back with the failed atomic accept.
        invite = Invitation.objects.get()
        teams(self.owner, dict(action="revoke", invite=invite.pk, **self.team))
        with self.assertRaises(Invitation.DoesNotExist):
            self.accept()
        self.assertFalse(self.learner.seat_set.exists())


class ConcurrentInvitationLocking(TransactionTestCase):
    @skipUnlessDBFeature("has_select_for_update")
    def test_accept_waits_for_revocation_and_does_not_deadlock(self):
        owner = User.objects.create_user("concurrent-owner")
        learner = User.objects.create_user("concurrent-learner")
        for user in (owner, learner):
            Member.objects.create(user=user)
        team = teams(owner, dict(action="create", name="Lab", mark="L"))
        code = teams(owner, dict(action="invite", role="student", **team))["code"]
        invite = Invitation.objects.get()
        reached_parent_lock = ThreadEvent()
        original = QuerySet.select_for_update

        def record(queryset, *args, **kwargs):
            if queryset.model is Institution and current_thread() is not main_thread():
                reached_parent_lock.set()
            return original(queryset, *args, **kwargs)

        def accept():
            close_old_connections()
            try:
                if connection.vendor == "postgresql":
                    with connection.cursor() as cursor:
                        cursor.execute("SET lock_timeout = '5s'")
                try:
                    teams(learner, dict(action="accept", code=code))
                except Invitation.DoesNotExist:
                    return "revoked"
                return "accepted"
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Institution.objects.select_for_update().get(pk=team["id"])
                with patch.object(QuerySet, "select_for_update", record):
                    pending = pool.submit(accept)
                    self.assertTrue(reached_parent_lock.wait(5))
                    teams(owner, dict(action="revoke", invite=invite.pk, **team))
            self.assertEqual(pending.result(timeout=10), "revoked")
        self.assertFalse(learner.seat_set.exists())
        self.assertFalse(Invitation.objects.exists())

    @skipUnlessDBFeature("has_select_for_update")
    def test_concurrent_class_join_cannot_undo_teacher_removal(self):
        from .models import Course
        from .workspace import courses

        teacher = User.objects.create_user("physics-teacher")
        learner = User.objects.create_user("physics-learner")
        Member.objects.create(user=teacher, role="teacher")
        Member.objects.create(user=learner)
        course = Course.objects.create(user=teacher, name="Optics", subject="Physics")
        course.students.add(learner)
        reached = ThreadEvent()
        original = QuerySet.select_for_update

        def record(queryset, *args, **kwargs):
            if queryset.model is Course and current_thread() is not main_thread():
                reached.set()
            return original(queryset, *args, **kwargs)

        def rejoin():
            close_old_connections()
            try:
                if connection.vendor == "postgresql":
                    with connection.cursor() as cursor:
                        cursor.execute("SET lock_timeout = '5s'")
                try:
                    courses(learner, dict(action="join", invite=course.invite))
                except Course.DoesNotExist:
                    return "expired"
                return "joined"
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Course.objects.select_for_update().get(pk=course.pk)
                with patch.object(QuerySet, "select_for_update", record):
                    pending = pool.submit(rejoin)
                    self.assertTrue(reached.wait(5))
                    courses(teacher, dict(action="remove", course=course.pk, uid=learner.pk))
            self.assertEqual(pending.result(timeout=10), "expired")
        self.assertFalse(course.students.filter(pk=learner.pk).exists())
