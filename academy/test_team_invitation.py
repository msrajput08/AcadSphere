"""Regression coverage for institution-first invitation locking."""
from datetime import timedelta
from unittest.mock import patch

from django.db.models.query import QuerySet
from django.test import TestCase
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
