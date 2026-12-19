"""Queue worker. Without --send this only counts jobs."""

import time
from collections import Counter
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections
from django.utils.timezone import now
from academy.account_mail import deliver_one
from academy.models import AccountMail
from academy.operations import run_maintenance


class Command(BaseCommand):
    help = "Count queued account mail, or use --send to deliver due requests."

    def add_arguments(self, parser):
        parser.add_argument("--send", action="store_true")
        parser.add_argument("--watch", action="store_true")
        parser.add_argument("--limit", type=int, default=10)

    def handle(self, send, watch, limit, **options):
        if not 1 <= limit <= 100 or (watch and not send):
            raise CommandError("Use a limit of 1–100. Watching requires --send.")
        if not send:
            self.stdout.write(
                f"Due account messages: {AccountMail.objects.filter(due__lte=now()).count()}"
            )
            return
        while True:
            if watch:
                close_old_connections()
            outcomes = Counter()

            def batch():
                for _ in range(limit):
                    result = deliver_one()
                    if result is None:
                        break
                    outcomes[result] += 1

            run_maintenance("account_mail", batch)
            if outcomes or not watch:
                self.stdout.write(f"Account delivery outcomes: {dict(outcomes)}")
            if not watch:
                break
            if sum(outcomes.values()) < limit:
                time.sleep(10)
