"""Create isolated adult demonstration accounts for a local evaluation."""

import secrets
from datetime import timedelta
from urllib.parse import urlsplit

from django.conf import settings
from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.timezone import now

from academy.models import Member, File, Course, Task, Submission


class Command(BaseCommand):
    help = "Create a new local sample class and print three random sign-ins once."

    def handle(self, **options):
        if (
            not settings.DEBUG
            or urlsplit(settings.ORIGIN).hostname
            not in {"127.0.0.1", "localhost", "::1"}
            or not settings.EMAIL_BACKEND.endswith("filebased.EmailBackend")
        ):
            raise CommandError("Use an isolated local installation with file email.")
        group = secrets.token_hex(6)
        credentials = []

        def create(role, name):
            address = f"sample-{role}-{group}@example.test"
            password = secrets.token_urlsafe(20)
            user = User.objects.create_user(
                username=address,
                email=address,
                password=password,
                first_name=f"{name} (sample)",
            )
            Member.objects.create(user=user, role=role)
            credentials.append(f"{role} {address} {password}")
            return user

        with transaction.atomic():
            teacher = create("teacher", "Alex")
            student = create("student", "Sam")
            researcher = create("researcher", "Morgan")
            course = Course.objects.create(
                user=teacher, name="Sample • Mechanics", subject="Physics"
            )
            course.students.add(student)
            rubric = [
                dict(
                    label="Model and units",
                    max=6,
                    levels="6 for correct units and assumptions, 3 for partial evidence, 0 if absent.",
                ),
                dict(
                    label="Interpretation",
                    max=4,
                    levels="4 for a justified limitation, 2 for naming one, 0 if absent.",
                ),
            ]
            File.objects.create(
                user=teacher,
                title="Sample • Range rubric",
                kind="rubric",
                body=dict(rubric=rubric),
            )
            task = Task.objects.create(
                course=course,
                title="Sample • Test the range prediction",
                instructions="Model motion at 20 m/s and 45°. Use g = 9.81 m/s². Explain how drag could affect the result.",
                due=now() + timedelta(days=7),
                published=True,
                rubric=rubric,
                rules=dict(headings="Method\nResults\nDiscussion", min=25, max=450),
                simulation="/simulations/projectile-motion/",
            )
            document = File.objects.create(
                user=student,
                title="Sample • Range report",
                favorite=True,
                folder="Mechanics",
                body=dict(
                    html="<h1>Sample report</h1><h2>Method</h2><p>I used an ideal model at 20 m/s, 45° and g = 9.81 m/s² with equal launch and landing heights.</p><h2>Results</h2><p>The predicted range is 40.775 m.</p><h2>Discussion</h2><p>The model omits drag.</p>"
                ),
            )
            Submission.objects.create(
                task=task,
                user=student,
                attempt=1,
                status="revision",
                scores=[6, 2],
                feedback="Sample feedback • Explain how drag changes horizontal speed and why your prediction could differ from a measurement.",
                body=dict(document.body, title=document.title),
            )
            File.objects.create(
                user=researcher,
                title="Sample • Mechanics reading list",
                kind="references",
                body=dict(
                    refs=[
                        dict(
                            id="sample-1",
                            type="book",
                            title="Philosophiæ Naturalis Principia Mathematica",
                            author=[dict(family="Newton", given="Isaac")],
                            issued={"date-parts": [[1687]]},
                        )
                    ]
                ),
            )
        for sign_in in credentials:
            self.stdout.write(sign_in)
