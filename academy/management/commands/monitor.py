"""Send aggregate security alerts. No account, client, path or document information."""

import os
from datetime import timedelta
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db.models import Q
from django.utils.timezone import now
from academy.models import Operation, Rate


class Command(BaseCommand):
    help = "Inspect warning totals for the last 15 minutes. Add --send to alert the configured operator."

    def add_arguments(self, parser):
        parser.add_argument("--send", action="store_true")

    def handle(self, send, **options):
        instant = now()
        recent = Operation.objects.filter(
            created__gte=instant - timedelta(minutes=15), severity="warning"
        )
        failures = recent.filter(code__regex=r"\.5[0-9]{2}$").count()
        limits = recent.filter(code__startswith="limit.").count()
        denials = recent.filter(Q(code__endswith=".403") | Q(code="auth.400")).count()
        text = f"Last 15 minutes UTC · server errors {failures}, limit warnings {limits}, access denials {denials}."
        self.stdout.write(text)
        if not send or (failures < 3 and limits < 5 and denials < 12):
            return
        receiver = os.getenv("ALERT_EMAIL", "")
        if not receiver:
            raise CommandError("Configure ALERT_EMAIL to send alerts.")
        validate_email(receiver)
        key = "monitor-" + str(int(instant.timestamp() // 900))
        token, acquired = Rate.objects.get_or_create(
            bucket=key, defaults={"expires": instant + timedelta(minutes=16)}
        )
        if not acquired:
            return
        try:
            if (
                send_mail(
                    "StudyQuire operations alert",
                    text,
                    settings.DEFAULT_FROM_EMAIL,
                    [receiver],
                    fail_silently=False,
                )
                != 1
            ):
                raise CommandError("Delivery unconfirmed.")
        except Exception:
            token.delete()
            raise CommandError("Alert delivery failed. Check SMTP settings.") from None
        Operation.objects.create(code="monitor.sent")
