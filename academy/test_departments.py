from django.test import TestCase
from django.core.exceptions import PermissionDenied, ObjectDoesNotExist
from .models import Institution, Member, Seat, User, Operation
from .teams import teams


class DepartmentTests(TestCase):
    def setUp(self):
        self.people = {}
        for key in ("owner", "admin", "analyst", "student", "educator", "stranger"):
            u = User.objects.create_user("dept-" + key, first_name=key)
            Member.objects.create(user=u)
            self.people[key] = u
        self.org = Institution.objects.create(
            user=self.people["owner"], name="Science", mark="SC"
        )
        self.other = Institution.objects.create(
            user=self.people["stranger"], name="Arts", mark="AR"
        )
        for role, u in self.people.items():
            org = self.other if role == "stranger" else self.org
            org.seat_set.create(user=u, role="owner" if role == "stranger" else role)
        self.change("department_create", name="Applied physics")
        self.group = self.org.department_set.get()
        self.student = self.org.seat_set.get(role="student")

    def change(self, action, actor="owner", **kw):
        return teams(self.people[actor], dict(action=action, id=self.org.pk, **kw))

    def test_assign_and_unassign_roster_and_classes(self):
        course = self.people["educator"].course_set.create(name="Lab", subject="Optics")
        linked = self.org.teamclass_set.create(course=course)
        self.change(
            "department_roster",
            "admin",
            department=self.group.pk,
            items=[self.student.pk],
        )
        self.change(
            "department_classes", department=self.group.pk, items=[str(linked.pk)]
        )
        analyst = self.change("detail", "analyst")
        self.assertEqual(analyst["roster"], [])
        self.assertEqual(analyst["audit"], [])
        self.assertEqual(analyst["classes"][0]["department"], self.group.pk)
        self.assertEqual(analyst["classes"][0]["subject"], "Optics")
        student = self.change("detail", "student")
        self.assertFalse(student["classes"] or student["departments"])
        self.assertEqual(
            self.change("detail", "educator")["classes"][0]["department"], None
        )
        self.change("department_rename", department=self.group.pk, name="Physics")
        self.assertEqual(self.change("detail")["departments"][0]["name"], "Physics")
        with self.assertRaises(ValueError):
            self.change("department_delete", department=self.group.pk)
        for kind, item in (("classes", linked), ("roster", self.student)):
            self.change("department_" + kind, items=[item.pk], department=None)
            item.refresh_from_db()
            self.assertIsNone(item.department_id)
        self.change("department_delete", department=self.group.pk)
        self.assertFalse(self.org.department_set.exists())
        self.assertTrue(
            self.org.operation_set.filter(
                actor=self.people["owner"], code="team.department_delete"
            ).exists()
        )
        self.assertEqual(self.org.teamclass_set.get().course_id, course.pk)

    def test_membership_and_batch_atomicity(self):
        before = Operation.objects.count()
        for actor in ("student", "educator", "analyst"):
            with self.assertRaises(PermissionDenied):
                self.change("department_create", actor, name="Not allowed")
        for role in ("owner", "analyst", "admin"):
            with self.assertRaises(PermissionDenied):
                self.change(
                    "department_roster",
                    "admin",
                    items=[self.student.pk, self.org.seat_set.get(role=role).pk],
                    department=self.group.pk,
                )
        with self.assertRaises(PermissionDenied):
            self.change(
                "department_roster",
                items=[self.student.pk, self.other.seat_set.get().pk],
                department=self.group.pk,
            )
        for bad in ([], [self.student.pk] * 2, [self.student.pk] * 101, [True], "123"):
            with self.assertRaises(ValueError):
                self.change("department_roster", department=self.group.pk, items=bad)
        with self.assertRaises(PermissionDenied):
            self.change("department_delete", "admin", department=self.group.pk)
        with self.assertRaises(ObjectDoesNotExist):
            self.change("detail", "stranger")
        self.student.refresh_from_db()
        self.assertIsNone(self.student.department_id)
        self.assertEqual(before, Operation.objects.count())

    def test_organization_namespaces_and_revocation(self):
        for name in [
            "  APPLIED    PHYSICS ",
            "Ａpplied physics",
            "X" * 101,
            "",
            "Hidden\u202ename",
        ]:
            with self.assertRaises(ValueError):
                self.change("department_create", name=name)
        foreign = dict(
            id=str(self.other.pk), action="department_create", name="Applied physics"
        )
        teams(self.people["stranger"], foreign)
        other = self.other.department_set.get()
        with self.assertRaises(ObjectDoesNotExist):
            self.change(
                "department_roster", department=other.pk, items=[self.student.pk]
            )
        self.client.force_login(self.people["admin"])
        data = dict(
            action="department_rename",
            id=str(self.org.pk),
            department=str(other.pk),
            name="New name",
        )
        self.assertEqual(
            self.client.post(
                "/api/teams", data, content_type="application/json"
            ).status_code,
            404,
        )
        other.refresh_from_db()
        self.assertEqual(other.name, "Applied physics")
        self.change("role", seat=self.org.seat_set.get(role="admin").pk, role="student")
        data["department"] = str(self.group.pk)
        self.assertEqual(
            self.client.post(
                "/api/teams", data, content_type="application/json"
            ).status_code,
            403,
        )
