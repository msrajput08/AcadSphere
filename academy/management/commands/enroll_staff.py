"""Local, operator-controlled bootstrap. Never print the secret in process logs."""

import sys
from django.core.management.base import BaseCommand, CommandError
from django.contrib.auth.models import User
from django_otp.plugins.otp_totp.models import TOTPDevice
from django.db import transaction
from academy.models import Operation


class Command(BaseCommand):
    help = "Enroll one staff authenticator from a trusted interactive terminal"

    def add_arguments(self, parser):
        parser.add_argument("username")

    @transaction.atomic
    def handle(self, username, **kw):
        if not sys.stdin.isatty() or not sys.stdout.isatty():
            raise CommandError("Run interactively from a trusted terminal.")
        staff = User.objects.select_for_update().get(
            username=username, is_staff=True, is_active=True
        )
        if TOTPDevice.objects.filter(user=staff, confirmed=True).exists():
            raise CommandError(
                "Already enrolled. Use the existing device or an administrator's recovery process."
            )
        device = TOTPDevice.objects.create(
            user=staff, name="Staff login", confirmed=False
        )
        self.stdout.write(
            "Add this URI to the staff authenticator privately. Do not record it."
        )
        self.stdout.write(device.config_url)
        if not device.verify_token(input("Authenticator code: ")):
            raise CommandError("Enrollment failed.")
        device.confirmed = True
        device.save()
        Operation.objects.create(actor=staff, code="staff.enrolled")
