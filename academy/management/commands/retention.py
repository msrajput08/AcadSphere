from django.core.management.base import BaseCommand
from django.utils.timezone import now
from django.contrib.sessions.models import Session
from django.conf import settings
from academy.models import (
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
import os


class Command(BaseCommand):
    help = "Count expired ephemeral records. Supply --apply to delete them."

    def add_arguments(self, p):
        p.add_argument("--apply", action="store_true")

    def handle(self, apply, **opts):
        dt = now()
        policy = [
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
                records = records.filter(resolved=True)
            self.stdout.write(f"{model.__name__} {records.count()}")
            if apply:
                records.delete()
        stale = Device.objects.exclude(
            key__in=Session.objects.filter(expire_date__gt=dt).values("session_key")
        ).filter(created__lt=dt - timedelta(days=1))
        self.stdout.write(f"Orphaned device records {stale.count()}")
        if apply:
            stale.delete()
