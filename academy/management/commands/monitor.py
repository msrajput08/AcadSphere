"""Send aggregate security alerts. No account, client, path or document information."""

import os
from datetime import timedelta
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.core.mail import send_mail
from django.core.validators import validate_email
from academy.operations import run_maintenance, warnings_since, job_health, mail_health
from django.core.exceptions import ValidationError
from django.utils.timezone import now
from academy.models import Operation, Rate


class Command(BaseCommand):
    help = "Inspect warning totals for the last 15 minutes. Add --send to alert the configured operator."

    def add_arguments(self, parser):
        parser.add_argument("--send", action="store_true")

    def handle(self, send, **options):
        if send:
            return run_maintenance("monitor", lambda: self.check_alerts(True))
        self.check_alerts(False)

    def check_alerts(self, send):
        instant = now()
        stats = warnings_since(instant)
        failures, limits, denials = stats["failures"], stats["limits"], stats["denials"]
        text = f"Last 15 minutes UTC · server errors {failures}, limit warnings {limits}, access denials {denials}."
        queue = mail_health(instant)
        incident = False
        if queue:
            stale = [
                job["name"]
                for job in job_health(instant)
                if job["name"] != "monitor"
                and job["state"] != "On schedule"
                and (job["name"] != "retention" or settings.APP_ENV == "production")
            ]
            text += (
                f" Mail awaiting delivery {queue['pending']}, overdue {queue['overdue']}, "
                f"expired or failed {queue['lost']}. Jobs needing attention: {', '.join(stale) or 'none'}."
            )
            incident = bool(stale or queue["overdue"] or queue["lost"])
        self.stdout.write(text)
        if not send or (not incident and failures < 3 and limits < 5 and denials < 12):
            return
        receiver = os.getenv("ALERT_EMAIL", "")
        if not receiver:
            raise CommandError("Configure ALERT_EMAIL to send alerts.")
        try:
            validate_email(receiver)
        except ValidationError:
            raise CommandError("Invalid alert recipient configuration.") from None
        # A worker crash must not suppress alerts for the whole cooldown.
        # One database lease spans a send, even across the quarter-hour.
        key = "monitor-delivery"
        lease = instant + timedelta(seconds=90)
        _, acquired = Rate.objects.get_or_create(
            bucket=key, defaults={"expires": lease}
        )
        if not acquired and not Rate.objects.filter(
            pk=key, expires__lte=instant
        ).update(expires=lease):
            return
        token = Rate.objects.filter(pk=key, expires=lease)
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
            Operation.objects.create(code="monitor.failed", severity="warning")
            raise CommandError("Alert delivery failed. Check SMTP settings.") from None
        token.update(expires=now() + timedelta(minutes=15))
        Operation.objects.create(code="monitor.sent")
