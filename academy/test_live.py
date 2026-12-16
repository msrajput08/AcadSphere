"""Replay boundaries and workspace mutations during live editing."""

import json
import uuid
from unittest.mock import patch
from django.core.exceptions import PermissionDenied
from django.test import TestCase
from .live import HISTORY_LIMIT, replay, sync, record_batch
from .workspace import files
from .models import User, Member, File, EditBatch, Cursor


class SharedHistory(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("report-owner")
        Member.objects.create(user=self.owner)
        self.other = User.objects.create_user("reviewer")
        self.file = File.objects.create(
            user=self.owner,
            title="Report",
            access="edit",
            link="test-link",
            body={"html": "<p>Experiment</p>"},
        )
        self.address = dict(
            client=str(uuid.uuid4()), offset=3, revision=1, link=self.file.link
        )

    def test_workspace_rename_precedes_stale_editor_and_access_rotation(self):
        change = dict(action="organize", title="  Final draft  ")
        with self.assertRaises(PermissionDenied):
            files(self.other, dict(change, link=self.file.link))
        for _ in range(2):
            files(self.owner, dict(change, id=self.file.pk))
        stale = dict(self.address, body={"html": "Stale"}, steps=[], title="Report")
        answer = sync(self.other, stale)
        self.assertNotIn("accepted", answer)
        self.assertEqual(answer["revision"], 2)
        self.assertEqual(answer["title"], "Final draft")
        self.assertEqual(
            answer["batches"], [{"client": "workspace", "steps": [], "version": 2}]
        )
        self.file.refresh_from_db()
        self.assertEqual(self.file.body["html"], "<p>Experiment</p>")
        self.assertEqual(self.file.title, "Final draft")
        with self.assertRaises(ValueError):
            files(self.owner, dict(change, id=self.file.pk, title=" "))
        new = files(self.owner, dict(action="share", id=self.file.pk, access="edit"))
        self.assertFalse(Cursor.objects.exists() or EditBatch.objects.exists())
        self.assertEqual(sync(self.other, stale), {"closed": True})
        self.assertEqual(
            sync(self.other, dict(stale, link=new["link"])), {"expired": True}
        )
        self.assertEqual(
            sync(self.other, dict(stale, id=self.file.pk, link="")), {"closed": True}
        )

    def test_stale_catch_up_is_scoped_read_only_and_checks_revocation(self):
        self.file.revision = HISTORY_LIMIT + 2
        self.file.body.update(private="excluded", rules={"headings": "Results"})
        self.file.save()
        request = dict(
            self.address,
            catchUp=True,
            steps=[],
            title="Ignored",
            body={"html": "<p>Late edit</p>"},
        )
        reply = sync(self.other, request)
        self.assertEqual(reply["checkpoint"], "<p>Experiment</p>")
        self.assertEqual(reply["meta"], {"rules": {"headings": "Results"}})
        self.assertEqual(reply["title"], "Report")
        self.assertEqual(reply["revision"], HISTORY_LIMIT + 2)
        self.assertEqual(
            set(reply), {"checkpoint", "title", "revision", "meta", "peers"}
        )
        self.file.refresh_from_db()
        self.assertEqual(self.file.title, "Report")
        self.assertFalse(self.file.history.exists())
        self.assertEqual(
            sync(self.other, dict(request, catchUp="true")), {"expired": True}
        )
        self.assertEqual(
            sync(self.other, dict(request, id=self.file.id, link="")), {"closed": True}
        )
        self.file.access = "view"
        self.file.save()
        self.assertEqual(sync(self.other, request), {"closed": True})

    def test_exact_window_order_missing_revision_and_expiration(self):
        for i in range(2, HISTORY_LIMIT + 2):
            record_batch(self.file, i, self.address["client"], [])
        self.file.revision = HISTORY_LIMIT + 1
        rows = replay(self.file, 1)
        self.assertEqual(
            [r["version"] for r in rows], list(range(2, HISTORY_LIMIT + 2))
        )
        self.file.revision += 1
        record_batch(self.file, self.file.revision, self.address["client"], [])
        self.assertEqual(EditBatch.objects.count(), HISTORY_LIMIT)
        with self.assertNumQueries(0):
            self.assertIsNone(replay(self.file, 1))
        EditBatch.objects.filter(version=4).delete()
        with self.assertNumQueries(1):
            self.assertIsNone(replay(self.file, 2))

    def test_replay_refuses_oversize_before_loading_and_counts_json_overhead(self):
        self.file.revision = 3
        for i in (2, 3):
            record_batch(
                self.file,
                i,
                self.address["client"],
                [{"stepType": "replace", "from": 1, "to": 2}],
            )
        with patch("academy.live.REPLAY_LIMIT", 32), self.assertNumQueries(1):
            self.assertIsNone(replay(self.file, 1))
        rows = replay(self.file, 1)
        size = len(json.dumps(rows))
        with patch("academy.live.REPLAY_LIMIT", size):
            self.assertEqual(replay(self.file, 1), rows)
        with patch("academy.live.REPLAY_LIMIT", size - 1):
            self.assertIsNone(replay(self.file, 1))

    def test_presence_limit_reconnect_and_revocation(self):
        for _ in range(32):
            sync(self.other, dict(self.address, client=str(uuid.uuid4())))
        with self.assertRaisesRegex(ValueError, "32 active editors"):
            sync(self.other, self.address)
        client = Cursor.objects.first().client
        self.assertEqual(
            len(sync(self.other, dict(self.address, client=client))["peers"]), 31
        )
        files(self.owner, dict(action="share", id=self.file.pk, access="private"))
        self.assertEqual(sync(self.other, self.address), {"closed": True})
        self.assertFalse(Cursor.objects.exists())

    def test_public_projection_and_cross_document_comments(self):
        from django.contrib.auth.models import AnonymousUser
        from django.core.serializers.json import DjangoJSONEncoder
        from .models import Comment

        self.file.tags = "internal-notes"
        self.file.folder = "department-drafts"
        self.file.save()
        hidden = File.objects.create(
            user=self.owner, title="Unpublished marks", body={"html": "Private grades"}
        )
        foreign = hidden.comment_set.create(user=self.owner, text="Faculty only")
        link = files(
            self.owner, dict(action="share", id=self.file.pk, access="comment")
        )["link"]
        files(self.other, dict(action="comment", link=link, text="Check units"))
        with self.assertRaises(Comment.DoesNotExist):
            files(
                self.other,
                dict(action="comment", link=link, text="Leak", parent=foreign.pk),
            )
        root = self.file.comment_set.get()
        files(
            self.owner,
            dict(action="comment", id=self.file.pk, text="Updated", parent=root.pk),
        )
        for actor in [AnonymousUser(), self.other]:
            public = files(actor, dict(action="get", link=link, id=hidden.pk))
            self.assertEqual(
                set(public),
                {
                    "title",
                    "revision",
                    "kind",
                    "id",
                    "body",
                    "access",
                    "link",
                    "mode",
                    "comments",
                },
            )
            self.assertEqual(public["id"], self.file.pk)
            self.assertIsNone(public["link"])
            self.assertEqual(len(public["comments"]), 2)
            self.assertEqual(public["comments"][1]["parent"], root.pk)
            for comment in public["comments"]:
                self.assertEqual(
                    set(comment), {"name", "created", "id", "parent", "text"}
                )
            encoded = json.dumps(public, cls=DjangoJSONEncoder)
            for private in (
                self.file.tags,
                self.file.folder,
                hidden.title,
                "Private grades",
                "Faculty only",
                str(hidden.pk),
                str(foreign.pk),
                self.owner.username,
            ):
                self.assertNotIn(private, encoded)
            for action in ("list", "history", "version", "share", "organize", "save"):
                with self.assertRaises(PermissionDenied):
                    files(actor, dict(action=action, id=hidden.pk, link=link))
        with self.assertRaises(PermissionDenied):
            files(AnonymousUser(), dict(action="comment", link=link, text="Anonymous"))
        files(self.owner, dict(action="share", id=self.file.pk, access="private"))
        with self.assertRaises(File.DoesNotExist):
            files(AnonymousUser(), dict(action="get", link=link))
        self.assertFalse(self.file.comment_set.filter(text="Leak").exists())

    def test_malformed_operations_never_persist_or_advance(self):
        replace = {"stepType": "replace", "from": 1, "to": 1}
        mark = {"stepType": "addMark", "from": 1, "to": 4}
        actions = [
            {**replace, "from": -1},
            {**replace, "to": False},
            {**replace, "from": 3, "to": 2},
            {**replace, "structure": "true"},
            {**replace, "slice": {"openEnd": 1}},
            {**replace, "slice": {"content": [{"type": "unknown"}]}},
            {**replace, "slice": {"content": [{"type": "text", "text": 13}]}},
            {
                **replace,
                "slice": {
                    "content": [
                        {"type": "text", "text": "ok", "marks": [{"type": "unknown"}]}
                    ]
                },
            },
            {
                **replace,
                "slice": {
                    "content": [
                        {"type": "image", "attrs": {"src": "https://example.invalid"}}
                    ]
                },
            },
            {
                **replace,
                "stepType": "replaceAround",
                "gapFrom": 1,
                "gapTo": 9,
                "insert": 0,
            },
            {**mark, "mark": {"type": "link", "attrs": {"href": "file:///example"}}},
            {**mark, "mark": {"type": "notAMark"}},
            {
                "stepType": "attr",
                "pos": 1,
                "attr": "src",
                "value": "https://example.invalid",
            },
            {"stepType": "attr", "pos": 1, "attr": "__proto__", "value": "x"},
            {"stepType": "replace", "from": 1, "to": 2, "metadata": {}},
        ]
        for action in actions:
            with self.subTest(action=action), self.assertRaises(ValueError):
                sync(
                    self.other,
                    dict(
                        self.address,
                        body={"html": "<p>changed</p>"},
                        steps=[action],
                        title="Invalid",
                    ),
                )
        for offset in (-1, True, "3", 4500001):
            with self.assertRaises(ValueError):
                sync(self.other, dict(self.address, offset=offset))
        self.file.refresh_from_db()
        self.assertEqual(self.file.revision, 1)
        self.assertFalse(
            self.file.history.exists()
            or Cursor.objects.exists()
            or EditBatch.objects.exists()
        )

    def test_lost_confirmation_and_structured_edit_replay(self):
        from .live import validate_step

        for action in [
            {"stepType": "attr", "pos": 1, "attr": "colspan", "value": 2},
            {"stepType": "addNodeMark", "pos": 2, "mark": {"type": "italic"}},
            {
                "stepType": "replaceAround",
                "from": 0,
                "to": 10,
                "gapFrom": 1,
                "gapTo": 9,
                "insert": 1,
                "slice": {"content": [{"type": "paragraph"}]},
            },
            {
                "stepType": "replace",
                "from": 0,
                "to": 0,
                "slice": {
                    "content": [
                        {
                            "type": "table",
                            "content": [
                                {
                                    "type": "tableRow",
                                    "content": [
                                        {
                                            "type": "tableCell",
                                            "content": [{"type": "paragraph"}],
                                        }
                                    ],
                                }
                            ],
                        }
                    ]
                },
            },
        ]:
            validate_step(action)
        steps = [
            {
                "stepType": "replace",
                "from": 1,
                "to": 1,
                "slice": {
                    "content": [
                        {"type": "text", "text": "New ", "marks": [{"type": "bold"}]}
                    ]
                },
            }
        ]
        request = dict(
            self.address,
            title="Report",
            steps=steps,
            body={"html": "<p><strong>New </strong>Experiment</p>"},
        )
        self.assertTrue(sync(self.other, request)["accepted"])
        repeated = sync(self.other, request)
        self.assertNotIn("accepted", repeated)
        self.assertEqual(repeated["batches"][0]["steps"], steps)
        self.assertEqual(self.file.history.count(), 1)
        self.assertEqual(EditBatch.objects.count(), 1)

    def test_deck_sync_confirms_lost_response_without_repeating_write(self):
        self.file.kind = "slides"
        self.file.body = {"slides": [{"html": "<p>Title</p>"}]}
        self.file.save()
        deck = {
            "slides": [{"id": "legacy-0", "html": "<p>Findings</p>", "notes": "Units"}]
        }
        change = dict(
            self.address, presentation=True, offset=0, body=deck, title="Report"
        )
        self.assertTrue(sync(self.other, change)["accepted"])
        stale = sync(self.other, change)
        self.assertEqual(stale["revision"], 2)
        self.assertTrue(stale["confirmed"])
        self.assertEqual(stale["deck"], deck)
        self.assertFalse(
            sync(self.other, dict(change, client=str(uuid.uuid4())))["confirmed"]
        )
        self.assertEqual(self.file.history.count(), 1)
        # The read/write protocol cannot be confused with a text document.
        self.assertEqual(sync(self.other, self.address), {"closed": True})
        files(self.owner, dict(action="share", id=self.file.pk, access="view"))
        self.assertEqual(sync(self.other, change), {"closed": True})
        self.file.refresh_from_db()
        self.assertEqual(
            sync(self.other, dict(change, link=self.file.link)), {"closed": True}
        )
        with self.assertRaises(PermissionDenied):
            files(
                self.other, dict(change, action="save", revision=2, link=self.file.link)
            )
        self.assertFalse(Cursor.objects.filter(file=self.file).exists())

    def test_deck_protocol_bounds_and_ownership(self):
        edit = dict(self.address, presentation=True, offset=0, title="Report")
        self.assertEqual(sync(self.other, edit), {"closed": True})
        self.file.kind = "slides"
        self.file.save()
        self.assertEqual(
            sync(self.other, dict(edit, id=self.file.pk, link="")), {"closed": True}
        )
        page = {"id": "a", "html": "<p>Test</p>"}
        for invalid in (
            [],
            [page, page],
            [{"html": ""}],
            [dict(page, notes=42)],
            [dict(page, id="")],
            [dict(page, id=str(i)) for i in range(121)],
        ):
            with self.subTest(length=len(invalid)), self.assertRaises(ValueError):
                sync(self.other, dict(edit, body={"slides": invalid}))
        for extra in ({"steps": []}, {"offset": 120}, {"offset": -1}):
            with self.assertRaises(ValueError):
                sync(self.other, {**edit, **extra})
        self.file.refresh_from_db()
        self.assertEqual(self.file.revision, 1)
        self.assertFalse(self.file.history.exists())
