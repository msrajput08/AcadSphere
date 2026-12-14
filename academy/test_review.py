from django.test import TestCase
from django.utils.timezone import now
from django.core.exceptions import PermissionDenied
from .models import User, Member, Course, Task, Submission, Institution, Seat, TeamClass
from .workspace import courses
from .teams import teams


class ClassroomReview(TestCase):
    def setUp(self):
        self.users = [
            User.objects.create_user(name)
            for name in ("teacher", "learner1", "learner2", "analyst", "other")
        ]
        Member.objects.bulk_create([Member(user=u) for u in self.users])
        self.owner, one, two, self.viewer, self.other = self.users
        self.course = Course.objects.create(
            user=self.owner, name="Optics", subject="Physics"
        )
        self.course.students.add(one, two)
        self.task = Task.objects.create(
            course=self.course,
            title="Lab",
            instructions="Record an image",
            due=now(),
            published=True,
            rules={},
            rubric=[{"label": "Method", "max": 5}],
        )
        self.submissions = [
            Submission.objects.create(
                task=self.task, user=u, body={"html": "confidential answer"}, attempt=1
            )
            for u in (one, two)
        ]
        self.base = {
            "task": str(self.task.pk),
            "ids": [str(s.pk) for s in self.submissions],
            "feedback": "Revise method",
        }

    def test_atomic_review_and_feedback(self):
        work = courses(self.owner, dict(self.base, action="review_set"))
        self.assertEqual(set(work["work"]), set(self.base["ids"]))
        for user in self.users[1:]:
            for op in ("review_set", "return_set"):
                with self.assertRaises(Task.DoesNotExist):
                    courses(user, dict(self.base, action=op))
        altered = self.submissions[1]
        altered.status = "graded"
        altered.save()
        with self.assertRaises(ValueError):
            courses(self.owner, dict(self.base, action="return_set"))
        self.submissions[0].refresh_from_db()
        self.assertEqual(self.submissions[0].status, "submitted")
        altered.status = "submitted"
        altered.save()
        self.assertEqual(
            courses(self.owner, dict(self.base, action="return_set"))["returned"], 2
        )
        self.assertEqual(
            Submission.objects.filter(
                status="revision", scores=[], feedback=self.base["feedback"]
            ).count(),
            2,
        )
        with self.assertRaises(ValueError):
            courses(self.owner, dict(self.base, action="return_set"))

    def test_stale_roster_and_attempts(self):
        self.course.students.remove(self.users[2])
        with self.assertRaises(ValueError):
            courses(self.owner, dict(self.base, action="review_set"))
        self.course.students.add(self.users[2])
        Submission.objects.create(
            task=self.task, user=self.users[1], body={}, attempt=2
        )
        with self.assertRaises(ValueError):
            courses(self.owner, dict(self.base, action="return_set"))

    def test_summary_only_and_revocation(self):
        org = Institution.objects.create(name="Learning team", user=self.owner)
        Seat.objects.create(user=self.owner, role="owner", institution=org)
        seat = Seat.objects.create(user=self.viewer, role="analyst", institution=org)
        link = TeamClass.objects.create(institution=org, course=self.course)
        detail = dict(action="detail", id=org.pk)
        data = teams(self.viewer, detail)
        self.assertFalse(data["roster"] or data["audit"] or data["invites"])
        self.assertEqual(data["classes"][0]["assignments"][0]["late"], 2)
        self.assertNotIn("confidential", str(data))
        with self.assertRaises(PermissionDenied):
            teams(self.viewer, dict(detail, action="detach", course=link.pk))
        with self.assertRaises(Seat.DoesNotExist):
            teams(self.other, detail)
        teams(self.owner, dict(detail, action="remove", seat=seat.pk))
        with self.assertRaises(Seat.DoesNotExist):
            teams(self.viewer, detail)

    def test_band_contract_and_human_score(self):
        from .workspace import rubric

        item = {
            "label": "Communication",
            "max": 5,
            "levels": "old",
            "bands": [
                {"min": 0, "max": 2, "label": "Developing"},
                {"min": 3, "max": 5, "label": "Sound"},
            ],
        }
        self.task.rubric = rubric([item])
        self.task.save()
        self.assertIn("3–5 Sound", self.task.rubric[0]["levels"])
        data = dict(
            action="grade", id=self.base["ids"][0], scores=[2.5], feedback="Read aloud"
        )
        with self.assertRaises(ValueError):
            courses(self.owner, data)
        grade = courses(self.owner, dict(data, scores=[4]))
        self.assertEqual(grade["scores"], [4])
        item["bands"][1]["min"] = 2
        with self.assertRaises(ValueError):
            rubric([item])

    def test_copies_preserve_types_and_never_extend_access(self):
        from .models import File

        org = Institution.objects.create(user=self.owner, name="Lab")
        Seat.objects.create(user=self.owner, institution=org, role="owner")
        Seat.objects.create(user=self.viewer, institution=org, role="student")
        for kind, body in [
            ("template", dict(html="<h2>Results</h2>")),
            ("simulation", dict(path="/simulations/pendulum/", params=[1, 8, 9.81])),
            ("rubric", dict(rubric=[dict(label="Clarity", max=10, levels="0–10")])),
        ]:
            file = File.objects.create(
                user=self.owner, title="Investigation", kind=kind, body=body
            )
            teams(self.owner, dict(action="publish", id=org.pk, file=file.pk))
            resource = org.resource_set.get(file=file)
            request = dict(id=org.pk, action="copy", resource=resource.pk)
            with self.assertRaises(Seat.DoesNotExist):
                teams(self.other, request)
            copied = teams(self.viewer, request)
            teams(self.owner, dict(request, action="withdraw"))
            owned = self.viewer.file_set.get(pk=copied["id"])
            self.assertEqual(
                (owned.kind, owned.body, owned.access), (kind, body, "private")
            )
            self.assertFalse(org.resource_set.filter(pk=resource.pk).exists())
