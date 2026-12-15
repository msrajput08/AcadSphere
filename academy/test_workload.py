"""Synthetic roster, no private data. Runs on SQLite locally and PostgreSQL in CI."""

from statistics import median
from time import perf_counter
from datetime import timedelta
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils.timezone import now
from django.db import connection
from .models import Course, Task, Submission, User
from .teams import summaries, summary


class AggregateWorkload(TestCase):
    def test_120_student_roster(self):
        owner = User.objects.create_user("coordinator")
        course = Course.objects.create(user=owner, subject="Physics", name="Optics")
        students = User.objects.bulk_create(
            [User(username="learner" + str(i)) for i in range(120)]
        )
        course.students.add(*students)
        tasks = Task.objects.bulk_create(
            [
                Task(
                    course=course,
                    title=f"Trial {index}",
                    due=now() + timedelta(days=3),
                    published=True,
                    rules={},
                    rubric=[dict(label="Method", max=20)],
                    resource={"html": "R" * 1024},
                )
                for index in range(12)
            ]
        )
        Submission.objects.bulk_create(
            [
                Submission(
                    task=t,
                    user=u,
                    attempt=attempt,
                    body={"html": "X" * 4096},
                    scores=[16] if attempt == 2 else [1],
                    status="graded" if attempt == 2 else "revision",
                    feedback="draft",
                )
                for t in tasks
                for u in students[:100]
                for attempt in (1, 2)
            ],
            batch_size=100,
        )
        times = []
        for _ in range(7):
            with CaptureQueriesContext(connection) as queries:
                start = perf_counter()
                totals = summary(course)
                times.append(round((perf_counter() - start) * 1000, 2))
            self.assertEqual(len(queries), 3)
            self.assertEqual(totals["mean"], 80)
            self.assertEqual(totals["graded"], 1200)
            self.assertEqual(totals["received"], 1200)
            self.assertTrue(
                all(
                    row["outstanding"] == 20 and row["revising"] == 0
                    for row in totals["assignments"]
                )
            )
            for q in queries:
                for private in ('"body"', '"resource"', '"feedback"'):
                    self.assertNotIn(private, q["sql"])
        print(
            "Aggregate workload",
            connection.vendor,
            "120 learners, 12 tasks, 2400 attempts, 3 queries, ms",
            times,
            "median",
            median(times),
        )


    def test_multiple_courses_use_bounded_queries_and_isolate_rosters(self):
        owner = User.objects.create_user("multi-coordinator")
        a = User.objects.create_user("learner-a")
        b = User.objects.create_user("learner-b")
        courses = [
            Course.objects.create(user=owner, subject="Physics", name=f"Lab {i}")
            for i in range(8)
        ]
        for i, course in enumerate(courses):
            member, outsider = (a, b) if i % 2 == 0 else (b, a)
            course.students.add(member)
            task = Task.objects.create(
                course=course, title="Published", due=now() + timedelta(days=1),
                published=True, rubric=[dict(label="Method", max=10)], rules={},
            )
            Submission.objects.bulk_create([
                Submission(task=task, user=member, attempt=1, status="revision",
                           scores=[1], body={"html": "private"}),
                Submission(task=task, user=member, attempt=2, status="graded",
                           scores=[i + 1], body={"html": "private"}),
                Submission(task=task, user=outsider, attempt=1, status="graded",
                           scores=[10], body={"html": "private"}),
            ])
            Task.objects.create(
                course=course, title="Draft", due=now() + timedelta(days=1),
                published=False, rubric=[], rules={},
            )
        with CaptureQueriesContext(connection) as queries:
            results = summaries(courses)
        self.assertEqual(len(queries), 3)
        for i, course in enumerate(courses):
            row = results[course.pk]
            self.assertEqual(row["expected"], 1)
            self.assertEqual(row["received"], 1)
            self.assertEqual(row["graded"], 1)
            self.assertEqual(row["mean"], (i + 1) * 10)
            self.assertEqual(len(row["assignments"]), 1)
            self.assertEqual(row["assignments"][0]["revising"], 0)
            self.assertEqual(row["assignments"][0]["outstanding"], 0)
        for query in queries:
            for private in ('"body"', '"resource"', '"feedback"'):
                self.assertNotIn(private, query["sql"])
        with self.assertNumQueries(0):
            self.assertEqual(summaries([]), {})
