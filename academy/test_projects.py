from django.test import TestCase
from django.core.exceptions import PermissionDenied
from django.contrib.auth.models import AnonymousUser, User
from .models import File, Member, WorkspaceFolder
from .workspace import files
from .projects import canonical


class Projects(TestCase):
    def setUp(self):
        self.me = User.objects.create_user("pilot")
        self.peer = User.objects.create_user("peer")
        for u in (self.me, self.peer):
            Member.objects.create(user=u)

    def add(self, path, **data):
        return files(self.me, dict(action="folder_create", path=path, **data))["id"]

    def test_moving_a_project_preserves_files_and_descendants(self):
        root = self.add(
            " Fieldwork/ Lab ",
            project=True,
            goal="Compare samples",
            due="2027-02-01T10:30:00+05:30",
            lead=6,
        )
        other = self.add("Fieldwork / Laboratory")
        for u in (self.me, self.peer):
            for i in range(2):
                item = File.objects.create(user=u, title="Reading", body={"html": "x"})
                files(
                    u,
                    dict(
                        action="organize",
                        id=item.pk,
                        folder="Fieldwork/Lab/Trials",
                        trash=bool(i),
                    ),
                )
        listed = files(self.me, dict(action="list"))["folders"]
        self.assertEqual(len(listed), 4)
        project = next(x for x in listed if x["id"] == root)
        self.assertEqual(project["due"].hour, 5)
        move = dict(
            action="folder_change",
            id=root,
            path="Term two/Lab",
            version=1,
            project=True,
            complete=True,
            goal="Finished",
        )
        files(self.me, move)
        for value in self.me.file_set.all():
            self.assertEqual(value.folder, "Term two / Lab / Trials")
            self.assertEqual(value.revision, 1)
            self.assertEqual(value.body, {"html": "x"})
        self.assertEqual(
            self.peer.file_set.filter(folder="Fieldwork / Lab / Trials").count(), 2
        )
        self.assertTrue(self.me.workspacefolder_set.get(pk=root).complete)
        self.assertEqual(
            self.me.workspacefolder_set.get(pk=other).path, "Fieldwork / Laboratory"
        )
        self.assertEqual(
            self.me.workspacefolder_set.get(path="Term two / Lab / Trials").version, 2
        )
        with self.assertRaises(ValueError):
            files(self.me, move)
        with self.assertRaises(ValueError):
            files(
                self.me,
                dict(
                    action="organize",
                    id=self.me.file_set.first().id,
                    folder="Wrong",
                    previousFolder="Fieldwork / Lab / Trials",
                ),
            )

    def test_reject_cross_owner_links_and_nonempty_removal(self):
        root = self.add("Research")
        move = dict(action="folder_change", id=root, path="Impersonated", version=1)
        with self.assertRaises(WorkspaceFolder.DoesNotExist):
            files(self.peer, move)
        for user in (self.peer, self.me, AnonymousUser()):
            with self.assertRaises(PermissionDenied):
                files(user, dict(move, link="any"))
        with self.assertRaises(PermissionDenied):
            files(AnonymousUser(), dict(action="folder_create", path="x"))
        self.assertFalse(files(self.peer, dict(action="list"))["folders"])
        item = File.objects.create(
            user=self.me, title="Private", folder="Research", trash=True
        )
        remove = dict(action="folder_remove", id=root, version=1)
        with self.assertRaises(ValueError):
            files(self.me, remove)
        item.delete()
        child = self.add("Research / Samples")
        with self.assertRaises(ValueError):
            files(self.me, remove)
        files(self.me, dict(remove, id=child))
        files(self.me, remove)
        self.assertEqual(self.me.workspacefolder_set.count(), 0)

    def test_invalid_paths_deadlines_and_collisions_rollback(self):
        root = self.add("One")
        self.add("One / Two")
        self.add("Other")
        for path in ("One/Two/New", "Other", "c" * 249):
            with self.assertRaises(ValueError):
                files(
                    self.me, dict(action="folder_change", id=root, path=path, version=1)
                )
        for invalid in (
            "../a",
            " ",
            "/we",
            "a/" * 16 + "z",
            42,
            "a" * 251,
            "a//c",
            "a\nb",
        ):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                canonical(invalid)
        for values in (
            {"due": "2027-01-01T11:00:00"},
            {"due": "unknown"},
            {"lead": True},
            {"goal": "x" * 701},
        ):
            with self.assertRaises(ValueError):
                self.add("New/Invalid", project=True, **values)
        self.assertEqual(self.me.workspacefolder_set.count(), 3)
        self.assertEqual(self.me.workspacefolder_set.get(id=root).path, "One")
        self.me.delete()
        self.assertFalse(WorkspaceFolder.objects.exists())

    def test_share_selection_atomic_and_restore_stays_private(self):
        from .teams import teams
        from .models import Seat, Resource

        team = teams(self.me, dict(action="create", name="Seminar", mark="S"))
        invite = teams(self.me, dict(action="invite", role="student", **team))
        teams(self.peer, dict(action="accept", code=invite["code"]))
        folder = self.add("Discussion", project=True, goal="An internal note")
        selection = []
        for i in range(2):
            row = File.objects.create(
                user=self.me,
                folder="Discussion",
                title=f"Session {i}",
                body={"html": "Example"},
            )
            selection.append(dict(id=str(row.id), revision=1, title=row.title))
        args = dict(action="publish_selection", folder=folder, version=1, **team)
        for collected in (
            [],
            selection * 2,
            selection * 13,
            selection + [dict(selection[0], id=str(folder))],
            [dict(selection[0], revision=2)],
        ):
            with self.assertRaises(ValueError):
                teams(self.me, dict(args, selection=collected))
            self.assertFalse(Resource.objects.exists())
        with self.assertRaises(PermissionDenied):
            teams(self.peer, dict(args, selection=selection))
        outsider = File.objects.create(
            user=self.peer, title="Private", folder="Discussion"
        )
        with self.assertRaises(ValueError):
            teams(
                self.me,
                dict(
                    args,
                    selection=[
                        *selection,
                        dict(id=str(outsider.pk), revision=1, title=outsider.title),
                    ],
                ),
            )
        with self.assertRaises(ValueError):
            files(self.me, dict(action="share", id=row.id, access="edit", revision=8))
        self.assertFalse(Resource.objects.exists())
        for _ in range(2):
            teams(self.me, dict(args, selection=selection))
        self.assertEqual(Resource.objects.count(), 2)
        visible = teams(self.peer, dict(action="detail", **team))
        self.assertNotIn("An internal note", repr(visible))
        self.assertNotIn("Discussion", repr(visible))
        target = Resource.objects.get(file=row)
        for trash in (True, False):
            files(self.me, dict(action="organize", id=row.pk, trash=trash))
        self.assertEqual(Resource.objects.count(), 1)
        with self.assertRaises(Resource.DoesNotExist):
            teams(self.peer, dict(action="copy", resource=target.pk, **team))
        teams(
            self.me,
            dict(action="remove", seat=Seat.objects.get(user=self.peer).pk, **team),
        )
        with self.assertRaises(Seat.DoesNotExist):
            teams(self.peer, dict(action="detail", **team))

    def test_legacy_path_migration_and_account_export(self):
        from django.apps import apps
        from django.db import connection
        from importlib import import_module
        from types import SimpleNamespace

        legacy = File.objects.create(
            user=self.me, folder="Semester/Unit 1", title="Lecture"
        )
        unusual = File.objects.create(user=self.me, folder="Other//Odd", title="Legacy")
        self.add("Private", project=True, goal="Research")
        migration = import_module("academy.migrations.0012_workspace_folders")
        migration.materialize(apps, SimpleNamespace(connection=connection))
        self.assertEqual(self.me.workspacefolder_set.count(), 3)
        legacy.refresh_from_db()
        unusual.refresh_from_db()
        self.assertEqual(legacy.folder, "Semester / Unit 1")
        self.assertEqual(unusual.folder, "Other//Odd")
        self.client.force_login(self.me)
        response = self.client.post(
            "/api/auth", {"action": "export"}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("Research", [x["goal"] for x in response.json()["folders"]])
        self.client.force_login(self.peer)
        self.assertEqual(
            self.client.post(
                "/api/auth", {"action": "export"}, content_type="application/json"
            ).json()["folders"],
            [],
        )
