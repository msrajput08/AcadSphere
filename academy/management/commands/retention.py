from django.core.management.base import BaseCommand
from django.utils.timezone import now
from django.contrib.sessions.models import Session
from django.conf import settings
from academy.models import (
    AccountMail,
    Cursor,
    Device,
    Rate,
    SignInAttempt,
    EditBatch,
    Invitation,
    Operation,
    Ticket,
)
from datetime import timedelta
from django.db.models import Q
from academy.operations import run_maintenance
import os


class Command(BaseCommand):
    help = "Count expired ephemeral records. Supply --apply to delete them."

    def add_arguments(self, p):
        p.add_argument("--apply", action="store_true")

    def handle(self, apply, **opts):
        if apply:
            return run_maintenance("retention", lambda: self.clean(True))
        self.clean(False)

    def clean(self, apply):
        dt = now()
        from django.contrib.auth.models import User
        from django.db import transaction

        # Lock the same user row as activation. Never remove activated,
        # suspended, privileged or independently provisioned accounts.
        cutoff = dt - timedelta(days=max(1, int(os.getenv("UNVERIFIED_DAYS", "14"))))
        pending = User.objects.filter(
            date_joined__lt=cutoff,
            is_active=False,
            is_staff=False,
            is_superuser=False,
            member__awaiting_activation=True,
            member__suspended=False,
            member__plan="free",
            member__customer="",
            member__subscription="",
        )
        self.stdout.write(f"Expired registrations {pending.count()}")
        if apply:
            with transaction.atomic():
                ids = list(
                    pending.select_for_update()
                    .order_by("pk")
                    .values_list("pk", flat=True)[:500]
                )
                pending.filter(pk__in=ids).delete()
        policy = [
            (AccountMail, "expires", 3600),
            (Session, "expire_date", 0),
            (Rate, "expires", 0),
            (SignInAttempt, "expires", 0),
            (Cursor, "touched", 30),
            (Invitation, "expires", 0),
            (EditBatch, "created", 86400),
            (Operation, "created", 86400 * max(1, int(os.getenv("AUDIT_DAYS", "90")))),
            (
                Ticket,
                "created",
                86400 * max(1, int(os.getenv("RESOLVED_TICKET_DAYS", "90"))),
            ),
        ]
        for model, key, age in policy:
            records = model.objects.filter(
                **{key + "__lt": dt - timedelta(seconds=age)}
            )
            if model is Ticket:
                # Old records without a resolution date keep the previous
                # creation-based policy. New closures get their entire window.
                cutoff = dt - timedelta(seconds=age)
                records = Ticket.objects.filter(
                    Q(resolved_at__lt=cutoff) | Q(resolved_at=None, created__lt=cutoff),
                    resolved=True,
                )
            self.stdout.write(f"{model.__name__} {records.count()}")
            if apply:
                records.delete()
        stale = Device.objects.exclude(
            key__in=Session.objects.filter(expire_date__gt=dt).values("session_key")
        ).filter(created__lt=dt - timedelta(days=1))
        self.stdout.write(f"Orphaned device records {stale.count()}")
        if apply:
            stale.delete()
