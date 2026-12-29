from django.test import TestCase
from django.utils.timezone import now
from django.core.exceptions import PermissionDenied
from .models import User, Member, Course, Task, Submission, Institution, Seat, TeamClass
from .workspace import courses
from .models import File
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

    def test_published_template_is_a_separate_projection_and_copies_stay_private(self):
        from .workspace import files

        self.owner.member.role = "teacher"
        self.owner.member.save(update_fields=["role"])
        source = File.objects.create(
            user=self.owner,
            kind="template",
            title="Draft",
            body={
                "html": '<h2>Motion</h2><p data-hidden="secret">Record distance</p>',
                "refs": [{"title": "secret"}],
                "layout": {"footer": "secret"},
            },
        )
        source.comment_set.create(user=self.owner, text="confidential")
        args = dict(id=source.pk, revision=source.revision, title="Motion")
        preview = files(self.owner, dict(args, action="preview_template"))
        self.assertEqual(preview, {"html": "<h2>Motion</h2><p>Record distance</p>"})
        published = files(self.owner, dict(args, action="publish_template"))
        self.assertNotEqual(published["id"], source.pk)
        source.refresh_from_db()
        self.assertIsNone(source.link)
        link = published["link"]
        visible = files(self.viewer, dict(action="get", link=link))
        self.assertEqual(visible["body"], preview)
        self.assertEqual(visible["access"], "view")
        self.assertEqual(visible["comments"], [])
        use = dict(
            action="use_template", link=link, title="Mine", revision=visible["revision"]
        )
        with self.assertRaises(ValueError):
            files(self.viewer, dict(use, revision=0))
        copy = files(self.viewer, dict(use, body={"html": "ignored"}))
        private = self.viewer.file_set.get(pk=copy["id"])
        self.assertEqual(
            (private.kind, private.access, private.body),
            ("document", "private", preview),
        )
        self.assertIsNone(private.link)
        with self.assertRaises(File.DoesNotExist):
            files(self.owner, dict(action="get", id=copy["id"]))
        files(self.owner, dict(action="share", id=published["id"], access="private"))
        with self.assertRaises(File.DoesNotExist):
            files(self.viewer, use)
        self.assertEqual(
            files(self.viewer, dict(action="get", id=copy["id"]))["body"], preview
        )

    def test_template_publication_requires_current_teacher_owned_draft(self):
        from .workspace import files

        source = File.objects.create(
            user=self.owner, title="Draft", body={"html": "<p>Read</p>"}
        )
        args = dict(
            action="publish_template",
            id=source.pk,
            revision=source.revision,
            title="Read",
        )
        with self.assertRaises(PermissionDenied):
            files(self.owner, args)
        self.owner.member.role = "teacher"
        self.owner.member.save(update_fields=["role"])
        with self.assertRaises(ValueError):
            files(self.owner, dict(args, revision=0))
        with self.assertRaises(File.DoesNotExist):
            files(self.other, args)
        link = files(self.owner, dict(action="share", id=source.pk, access="view"))[
            "link"
        ]
        with self.assertRaises(PermissionDenied):
            files(self.owner, dict(args, link=link))
        source.trash = True
        source.save(update_fields=["trash"])
        with self.assertRaises(PermissionDenied):
            files(self.owner, args)
        self.assertEqual(self.owner.file_set.count(), 1)

    def test_class_link_removal_rejects_reuse_and_protects_resources(self):
        person = self.users[1]
        request = dict(action="remove", course=self.course.pk, uid=person.pk)
        lesson = dict(action="resource", task=self.task.pk)
        self.task.resource = {"html": "Illustrated lab guide"}
        self.task.save()
        self.assertEqual(courses(person, lesson), self.task.resource)
        snapshot = courses(person, {"action": "list"})["items"][0]
        self.assertIsNone(snapshot["invite"])
        self.assertEqual(snapshot["students"], [])
        prior = self.course.invite
        with self.assertRaises(Course.DoesNotExist):
            courses(self.other, request)
        with self.assertRaises(Course.DoesNotExist):
            courses(person, dict(action="rotate", course=self.course.pk))
        courses(self.owner, request)
        self.course.refresh_from_db()
        self.assertNotEqual(prior, self.course.invite)
        for actor in (person, self.other):
            with self.assertRaises(Course.DoesNotExist):
                courses(actor, dict(action="join", invite=prior))
            with self.assertRaises(PermissionDenied):
                courses(actor, lesson)
            with self.assertRaises(PermissionDenied):
                courses(actor, dict(action="submit", task=self.task.pk))
            self.assertEqual(courses(actor, {"action": "list"})["items"], [])
        self.assertTrue(self.task.submission_set.filter(user=person).exists())
        with self.assertRaises(ValueError):
            courses(self.owner, request)
        courses(person, dict(action="join", invite=self.course.invite))
        self.assertEqual(courses(person, lesson), self.task.resource)
        courses(self.owner, dict(action="rotate", course=self.course.pk))
        with self.assertRaises(Course.DoesNotExist):
            courses(self.other, dict(action="join", invite=self.course.invite))
        self.assertTrue(self.course.students.filter(pk=person.pk).exists())

    def test_paper_rules_checked_before_assignment_publication(self):
        task = dict(
            action="task",
            course=self.course.pk,
            title="Exam",
            instructions="Report",
            due=now().isoformat(),
            published=True,
            rubric=[{"label": "Method", "max": 5, "levels": "Evidence"}],
        )
        for plan in (
            [],
            "Any 3: Q1, Q2",
            "All: Q1, Q1(a)",
            "All: Q1(a)\nAll: Q1(A)",
            "All: Q1(b), Q1",
            "All: Q101",
            "Optional: Q1",
            "Any 2: Q1(a)+Q1(b)",
            "Any 1: Q1(a)+Q2(a), Q3",
            "Any 1: Q1(a)+Q1(b), Q1(a)",
            "All: Q1(a)+",
            "All: Q1(a), Q1(a)",
        ):
            with self.assertRaises(ValueError):
                courses(self.owner, dict(task, rules={"questionPlan": plan}))
        rules = dict(questionPlan="All: Q1(a), Q1(b)\nAny 2: Q2, Q3, Q4", questions="0")
        with self.assertRaises(ValueError):
            courses(self.owner, dict(task, rules=dict(rules, questions="4")))
        self.assertFalse(Task.objects.filter(title="Exam").exists())
        key = courses(self.owner, dict(task, rules=rules))["id"]
        self.assertEqual(Task.objects.get(pk=key).rules, rules)
        grouped = dict(questionPlan="Any 1: Q1(a)+Q1(b), Q2")
        key = courses(self.owner, dict(task, title="Makeup exam", rules=grouped))["id"]
        self.assertEqual(Task.objects.get(pk=key).rules, grouped)

    def test_page_limits_persist_and_conflicts_never_publish(self):
        task = dict(
            action="task", course=self.course.pk, title="Methods", instructions="Report",
            due=now().isoformat(), published=True,
            rubric=[{"label": "Method", "max": 5, "levels": "Evidence"}],
        )
        for low, high in [(3, 2), (False, "3"), ("2.5", "5"), ("0", ""), ("", "1000"), ([], "4")]:
            with self.assertRaises(ValueError):
                courses(self.owner, dict(task, rules={"minPages": low, "pages": high}))
        self.assertFalse(Task.objects.filter(title="Methods").exists())
        for bounds in [{"pages": "3"}, {"minPages": 2, "pages": "2"}]:
            ident = courses(self.owner, dict(task, rules=bounds))["id"]
            self.assertEqual(Task.objects.get(pk=ident).rules, bounds)

    def test_material_preview_publish_and_older_packet_privacy(self):
        teacher, student = self.owner, self.users[1]
        private = {
            "html": '<h2>Method</h2><p>Use this reading.</p><img src="data:image/png;base64,iVBORw0KGgo=" alt="Speed" data-plot="unpublished observations"><div data-latex="v=d/t"></div><span data-note="private note">1</span>',
            "layout": {"footer": "internal"},
            "refs": [{"title": "unused paper"}],
            "rules": {"headings": "answer key"},
        }
        doc = File.objects.create(user=teacher, title="Lab", body=private)
        request = dict(
            action="preview_material",
            course=self.course.pk,
            resource=doc.pk,
            revision=doc.revision,
        )
        preview = courses(teacher, request)
        self.assertEqual(set(preview), {"html"})
        for phrase in ["Method", "Use this reading.", "Speed", "v=d/t", "iVBORw0KGgo"]:
            self.assertIn(phrase, preview["html"])
        for phrase in [
            "unpublished",
            "private note",
            "data-plot",
            "answer key",
            "unused paper",
        ]:
            self.assertNotIn(phrase, str(preview))
        with self.assertRaises(Course.DoesNotExist):
            courses(student, request)
        other = File.objects.create(user=student, title="Private", body=private)
        with self.assertRaises(File.DoesNotExist):
            courses(teacher, dict(request, resource=other.pk))
        task = dict(
            action="task",
            course=self.course.pk,
            resource=doc.pk,
            materialRevision=doc.revision,
            title="Trial",
            instructions="Read the guide",
            due=now().isoformat(),
            rules={},
            rubric=[{"label": "Method", "max": 5, "levels": "Evidence"}],
            published=False,
        )
        ident = courses(teacher, task)["id"]
        self.assertEqual(Task.objects.get(pk=ident).resource, preview)
        read = dict(action="resource", task=ident)
        with self.assertRaises(PermissionDenied):
            courses(student, read)
        courses(teacher, dict(action="publish", task=ident))
        doc.revision += 1
        doc.body = {"html": "Private revision"}
        doc.save()
        self.assertEqual(courses(student, read), preview)
        with self.assertRaisesMessage(ValueError, "source document changed"):
            courses(teacher, task)
        self.task.resource = private
        self.task.save()
        self.assertEqual(
            courses(student, dict(action="resource", task=self.task.pk)), preview
        )

    def test_review_projection_and_author_original(self):
        attempt = self.submissions[0]
        attempt.body = {
            "title": "Report",
            "html": (
                '<p data-source="private">Motion '
                '<span data-academic="citation" data-target="one">[1]</span>'
                '<span data-academic="footnote" data-note="The assumption">1</span></p>'
                '<img alt="Curve" data-plot="private">'
            ),
            "layout": {"font": "Arial", "header": "private",
                       "sections": [{"left": 20, "footer": "private"}]},
            "rules": {"headings": "private"},
            "refs": [{"id": "one", "title": "Cited", "notes": "private",
                      "author": [{"family": "Doe", "email": "private"}]},
                     {"id": "two", "title": "private"}],
        }
        attempt.save()
        request = dict(action="read", id=attempt.pk)
        self.assertEqual(courses(attempt.user, request), attempt.body)
        copy = courses(self.owner, request)
        self.assertEqual(copy, courses(self.owner, dict(request, action="review"))["body"])
        batch = courses(self.owner, dict(self.base, action="review_set"))
        self.assertEqual(copy, batch["work"][str(attempt.pk)])
        self.assertNotIn("private", str(copy))
        self.assertIn("The assumption", copy["html"])
        self.assertEqual(copy["layout"]["sections"], [{"left": 20}])
        self.assertEqual([r["title"] for r in copy["refs"]], ["Cited"])
        with self.assertRaises(PermissionDenied):
            courses(self.users[2], request)

    def test_extend_deadline_propagates_and_preserves_work(self):
        from datetime import timedelta

        later = now() + timedelta(days=10)
        data = dict(action="extend", task=self.task.pk, version=1, due=later.isoformat())
        with self.assertRaises(Task.DoesNotExist):
            courses(self.users[1], data)
        with self.assertRaises(Task.DoesNotExist):
            courses(self.other, data)
        for due in ("invalid", "2027-02-01T10:00", self.task.due.isoformat()):
            with self.assertRaises(ValueError):
                courses(self.owner, dict(data, due=due))
        self.assertEqual(courses(self.owner, data)["version"], 2)
        with self.assertRaisesMessage(ValueError, "changed"):
            courses(self.owner, dict(data, due=(later + timedelta(days=1)).isoformat()))
        for user in self.users[1:3]:
            self.assertEqual(courses(user, dict(action="deadlines"))["items"][0]["due"], later)
            self.assertEqual(courses(user, dict(action="brief", task=self.task.pk))["due"], later)
        self.assertEqual(self.task.submission_set.count(), 2)

    def test_invalid_requirements_do_not_persist(self):
        data = dict(action="task", course=self.course.pk, title="Assignment",
                    due=now().isoformat(), instructions="Answer", published=True,
                    rubric=[dict(label="Method", max=5, levels="Evidence")])
        for rules in [
            {"min": "42", "max": "39"}, {"max": False}, {"questions": 1.5},
            {"size": "0"}, {"spacing": "1.111"}, {"margin": -4},
            {"format": "exe"}, {"font": []}, {"sectionLimits": "Full | 10 | 2"},
            {"sectionLimits": "Text | 1 | 3\\nＴＥＸＴ | 4 | 5"},
        ]:
            with self.assertRaises(ValueError):
                courses(self.owner, dict(data, rules=rules))
        self.assertFalse(Task.objects.filter(title="Assignment").exists())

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

    def test_progress_excludes_drafts_other_people_and_removed_memberships(self):
        from .learning import deadlines

        learner = self.users[1]
        with self.assertRaises(PermissionDenied):
            courses(learner, {"action": "progress", "plan": "institution"})
        Member.objects.filter(user=learner).update(plan="student", state="active")
        draft = self.submissions[0]
        draft.status = "revision"
        draft.scores = [5]
        draft.save()
        Submission.objects.create(
            task=self.task,
            user=learner,
            attempt=2,
            body={},
            scores=[4],
            status="graded",
            feedback="For reviewer only",
        )
        for title, published in (("New task", True), ("Secret", False)):
            Task.objects.create(
                title=title,
                course=self.course,
                published=published,
                due=now(),
                instructions="Private guidance",
                rules={},
                rubric=[{"label": "Work", "max": 50}],
            )
        with self.assertNumQueries(1):
            calendar = deadlines(learner)
        self.assertEqual(len(calendar["items"]), 2)
        self.assertEqual(calendar["items"][0]["status"], "graded")
        report = courses(learner, {"action": "progress", "user": self.users[2].pk})
        self.assertEqual(
            (report["mean"], report["submitted"], report["graded"]), (80, 1, 1)
        )
        self.assertEqual([v["status"] for v in report["items"]], ["overdue", "graded"])
        for value in (
            "For reviewer only",
            "Private guidance",
            "confidential answer",
            "Secret",
            "learner2",
        ):
            self.assertNotIn(value, repr(report) + repr(calendar))
        last = report["items"][-1]
        self.assertEqual([r["attempt"] for r in last["attempts"]], [1, 2])
        self.assertEqual(last["criteria"], [dict(label="Method", earned=4, possible=5)])
        self.assertNotIn("scores", last["attempts"][0])
        self.course.students.remove(learner)
        self.assertEqual(courses(learner, {"action": "progress"})["items"], [])
        self.assertEqual(deadlines(learner)["items"], [])

    def test_sponsored_progress_revoked_without_erasing_records(self):
        learner = self.users[2]
        Member.objects.filter(user=self.owner).update(
            plan="institution", state="active"
        )
        org = Institution.objects.create(user=self.owner, name="School")
        seat = Seat.objects.create(user=learner, institution=org, role="student")
        record = self.submissions[1]
        record.status = "revision"
        record.scores = [4]
        record.save()
        request = {"action": "progress"}
        report = courses(learner, request)
        self.assertEqual(report["revision"], 1)
        self.assertIsNone(report["mean"])
        self.assertEqual(report["items"][0]["criteria"], [])
        seat.delete()
        with self.assertRaises(PermissionDenied):
            courses(learner, request)
        self.assertEqual(
            courses(learner, {"action": "deadlines"})["items"][0]["status"], "revision"
        )

    def test_teacher_concept_tag_is_optional_and_bounded(self):
        from .workspace import rubric

        rule = {"label": "Calculation", "max": 10, "levels": "Methods and result"}
        self.assertNotIn("concept", rubric([dict(rule)])[0])
        self.assertEqual(
            rubric([dict(rule, concept="  Energy   transfer ")])[0]["concept"],
            "Energy transfer",
        )
        for value in ("", "x" * 81, 100, {}):
            with self.assertRaises(ValueError):
                rubric([dict(rule, concept=value)])


class FileRecovery(TestCase):
    def setUp(self):
        from .workspace import files

        self.owner = User.objects.create_user("author")
        self.other = User.objects.create_user("reader")
        Member.objects.bulk_create([Member(user=self.owner), Member(user=self.other)])
        self.files = lambda action, **fields: files(
            self.owner, dict(action=action, **fields)
        )
        self.draft = dict(
            html="<h2>Method</h2>", refs=[{"title": "First"}], layout={"size": 11}
        )
        self.file = self.files("create", title="Lab", kind="document", body=self.draft)[
            "id"
        ]
        self.files(
            "save", id=self.file, title="Report", body={"html": "Results"}, revision=1
        )
        self.req = dict(number=1, revision=2, id=self.file, expectedTitle="Report")

    def test_restore_preserves_history_and_copy_starts_private(self):
        link = self.files("share", id=self.file, access="view")["link"]
        copy = self.files("copy_version", **self.req)
        saved = self.files("get", id=copy["id"])
        self.assertEqual(saved["body"], self.draft)
        self.assertFalse(saved["link"])
        self.assertEqual(saved["mode"], "private")
        self.assertEqual(self.files("get", id=self.file)["title"], "Report")
        self.assertEqual(self.files("restore_version", **self.req)["revision"], 3)
        self.assertEqual(self.files("get", link=link)["body"], self.draft)
        self.assertEqual(
            self.files("version", id=self.file, number=2)["body"]["html"], "Results"
        )
        with self.assertRaises(ValueError):
            self.files("restore_version", **self.req)
        self.assertEqual(self.files("get", id=self.file)["revision"], 3)

    def test_restore_refuses_stale_share_permission_and_quota_failures(self):
        from .workspace import files
        from .models import File
        from unittest.mock import patch

        link = self.files("share", id=self.file, access="edit")["link"]
        for action in ("copy_version", "restore_version"):
            with self.assertRaises(PermissionDenied):
                files(self.other, dict(self.req, action=action, link=link))
            with self.assertRaises(File.DoesNotExist):
                files(self.other, dict(self.req, action=action))
        with self.assertRaises(ValueError):
            self.files("restore_version", **self.req)
        self.files("share", id=self.file, access="private")
        with patch("academy.workspace.storage", return_value=0):
            for action in ("copy_version", "restore_version"):
                with self.assertRaises(ValueError):
                    self.files(action, **self.req)
        self.files("organize", id=self.file, title="Changed elsewhere")
        with self.assertRaises(ValueError):
            self.files("restore_version", **self.req)
        self.assertEqual(self.owner.file_set.count(), 1)
        self.assertEqual(self.files("get", id=self.file)["revision"], 2)
