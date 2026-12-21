"""Operator-only diagnostics. Never call a processor or relay from a public health endpoint."""

import json
import os
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils.timezone import now

from academy.convert_service import dispatch
from academy.operations import job_health, mail_health, run_maintenance


def database_ready():
    executor = MigrationExecutor(connection)
    executor.loader.check_consistent_history(connection)
    return not executor.migration_plan(executor.loader.graph.leaf_nodes())


def conversion_ready():
    return (
        json.loads(dispatch("import", b'{"ext":"txt","data":"SGVsbG8="}')).get("html")
        == "<p>Hello</p>"
    )


def staff_ready():
    from django_otp.plugins.otp_totp.models import TOTPDevice

    return TOTPDevice.objects.filter(
        user__is_active=True, user__is_staff=True, confirmed=True
    ).exists()


def deployment_config():
    receiver = os.getenv("ALERT_EMAIL", "")
    try:
        validate_email(settings.DEFAULT_FROM_EMAIL)
        validate_email(receiver)
    except ValidationError:
        return False
    for email in settings.EVALUATION_USERS or ():
        try:
            validate_email(email)
        except ValidationError:
            return False
    return all(
        (
            settings.APP_ENV == "production",
            not settings.DEBUG,
            settings.ORIGIN.startswith("https://"),
            settings.SECURE_SSL_REDIRECT,
            settings.CSRF_COOKIE_SECURE,
            settings.SESSION_COOKIE_SECURE,
            settings.SESSION_COOKIE_HTTPONLY,
            settings.SECURE_HSTS_SECONDS > 0,
            settings.SECURE_CONTENT_TYPE_NOSNIFF,
            settings.SESSION_COOKIE_SAMESITE in ("Lax", "Strict"),
            settings.CSRF_COOKIE_SAMESITE in ("Lax", "Strict"),
            settings.ACCOUNT_MAIL_QUEUED,
            settings.EMAIL_USE_TLS,
            settings.EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend",
            settings.EMAIL_HOST and settings.EMAIL_HOST != "localhost",
            settings.EMAIL_HOST_USER,
            settings.EMAIL_HOST_PASSWORD,
            settings.EVALUATION_USERS
            or (settings.FREE_RELEASE and settings.EVALUATION_USERS is None),
            connection.vendor == "postgresql",
            os.getenv("CONVERT_SOCKET"),
            os.getenv("CLAMD_SOCKET"),
        )
    )


class Command(BaseCommand):
    help = "Probe services without sending mail. --strict additionally checks production config and maintenance."

    def add_arguments(self, parser):
        modes = parser.add_mutually_exclusive_group()
        modes.add_argument("--worker-only", action="store_true")
        modes.add_argument("--strict", action="store_true")
        modes.add_argument(
            "--record",
            action="store_true",
            help="Record the result of the scheduled dependency probe.",
        )

    def handle(self, worker_only, strict, record, **options):
        if record:
            return run_maintenance("services", lambda: self.probe(False, False))
        self.probe(worker_only, strict)

    def probe(self, worker_only, strict):
        failures = []

        def check(label, action):
            try:
                passed = action()
            except Exception:
                passed = False
            if not passed:
                failures.append(label)

        if not worker_only:
            check("database/migrations", database_ready)
            check("document conversion/screening", conversion_ready)
        if strict:
            check("production configuration", deployment_config)
            check("active staff with confirmed MFA", staff_ready)

        def jobs_ready():
            instant = now()
            jobs = job_health(instant)
            for job in jobs:
                if (strict or job["name"] == "account_mail") and job[
                    "state"
                ] != "On schedule":
                    failures.append(job["name"])
            if not worker_only:
                queue = mail_health(instant)
                if queue and (queue["lost"] or queue["overdue"]):
                    failures.append("mail backlog/delivery")
            return True

        check("job history", jobs_ready)
        if failures:
            raise CommandError("Check failed: " + ", ".join(failures))
        self.stdout.write(
            "Selected service checks passed. No external delivery attempted."
        )
