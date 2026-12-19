"""Receive the timestamp only from the trusted host-side encrypted backup verifier."""

from datetime import datetime, timedelta, timezone
from django.core.management.base import BaseCommand, CommandError
from django.utils.timezone import now
from academy.models import Maintenance


class Command(BaseCommand):
    help = (
        "Record a local encrypted archive check. Use ops/check_archive.sh on the host."
    )

    def add_arguments(self, parser):
        parser.add_argument("result")

    def handle(self, result, **options):
        if result == "failed":
            Maintenance.objects.update_or_create(
                job="archive", defaults={"failed": True, "finished": now()}
            )
            return
        try:
            created = datetime.strptime(result, "%Y%m%dT%H%M%SZ").replace(
                tzinfo=timezone.utc
            )
            if not timedelta(0) <= now() - created <= timedelta(hours=26):
                raise ValueError
        except ValueError:
            raise CommandError("Invalid or stale archive timestamp.") from None
        Maintenance.objects.update_or_create(
            job="archive", defaults={"failed": False, "finished": created}
        )
