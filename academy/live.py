"""Ordered ProseMirror batches. The editor rebases pending operations over this history."""

import json, uuid
from datetime import timedelta
from django.db import transaction
from django.db.models import Count, Sum, TextField
from django.db.models.functions import Cast, Length
from django.utils.timezone import now
from django.core.exceptions import PermissionDenied
from .accounts import require
from .models import File, Cursor, EditBatch

HISTORY_LIMIT = 60
REPLAY_LIMIT = 6_000_000


def record_batch(file, version, client, steps):
    EditBatch.objects.create(file=file, client=client, steps=steps, version=version)
    EditBatch.objects.filter(file=file, version__lte=version - HISTORY_LIMIT).delete()


def replay(file, revision):
    """Check the stored size before loading up to sixty potentially large edits."""
    gap = file.revision - revision
    if gap > HISTORY_LIMIT:
        return None
    batches = EditBatch.objects.filter(
        file=file, version__gt=revision, version__lte=file.revision
    )
    # The parent file is locked throughout sync. The unique (file, version)
    # constraint ensures a count equal to the gap means a continuous sequence.
    totals = batches.aggregate(
        count=Count("pk"), size=Sum(Length(Cast("steps", TextField())))
    )
    if totals["count"] != gap or totals["size"] > REPLAY_LIMIT:
        return None
    rows = []
    size = 2
    ordered = batches.order_by("version").values("client", "steps", "version")
    for row in ordered.iterator(chunk_size=1):
        # Databases encode JSON differently. Recheck escaped wire size as we
        # stream, without creating a second serialized copy of the whole list.
        size += len(json.dumps(row)) + (2 if rows else 0)
        if size > REPLAY_LIMIT:
            return None
        rows.append(row)
    return rows


# Names in the editor schema. Reject unknown shapes before persisting a
# replay batch. Clients still apply the operation against their document.
NODES = frozenset(
    "paragraph heading text hardBreak horizontalRule blockquote bulletList orderedList listItem codeBlock table tableRow tableHeader tableCell image inlineMath blockMath academic".split()
)
MARKS = frozenset("bold italic underline strike code link textStyle".split())
FORBIDDEN_KEYS = frozenset(("__proto__", "prototype", "constructor"))


def validate_step(item):
    def position(value):
        require(type(value) is int and 0 <= value <= 4500000)
        return value

    def mark(data):
        require(
            isinstance(data, dict)
            and data.get("type") in MARKS
            and set(data) <= {"type", "attrs"}
        )
        if "attrs" in data:
            require(isinstance(data["attrs"], dict))

    def node(data, depth=0):
        require(depth <= 64 and isinstance(data, dict) and data.get("type") in NODES)
        require(set(data) <= {"type", "attrs", "marks", "text", "content"})
        if "attrs" in data:
            require(isinstance(data["attrs"], dict))
        if data["type"] == "text":
            require(
                isinstance(data.get("text"), str)
                and data["text"]
                and "content" not in data
            )
        else:
            require("text" not in data)
        marks = data.get("marks", [])
        require(isinstance(marks, list) and len(marks) <= len(MARKS))
        for value in marks:
            mark(value)
        children = data.get("content", [])
        require(isinstance(children, list))
        for child in children:
            node(child, depth + 1)

    def walk(x, depth=0):
        require(depth <= 160)
        if isinstance(x, dict):
            for k, v in x.items():
                require(k not in FORBIDDEN_KEYS)
                if k == "src":
                    require(
                        isinstance(v, str)
                        and v.startswith(
                            ("data:image/png;base64,", "data:image/jpeg;base64,")
                        )
                    )
                if k == "href" and v:
                    require(
                        isinstance(v, str)
                        and v.startswith(("https://", "http://", "#", "mailto:"))
                    )
                walk(v, depth + 1)
        elif isinstance(x, list):
            for v in x:
                walk(v, depth + 1)

    require(isinstance(item, dict))
    op = item.get("stepType")
    require(
        op
        in (
            "replace",
            "replaceAround",
            "addMark",
            "removeMark",
            "addNodeMark",
            "removeNodeMark",
            "attr",
            "docAttr",
        )
    )
    allowed = {"stepType"}
    if op in ("replace", "replaceAround", "addMark", "removeMark"):
        start = position(item.get("from"))
        end = position(item.get("to"))
        require(start <= end)
        allowed.update(("from", "to"))
    elif op != "docAttr":
        position(item.get("pos"))
        allowed.add("pos")
    if op in ("replace", "replaceAround"):
        allowed.update(("slice", "structure"))
        require(type(item.get("structure", False)) is bool)
        fragment = item.get("slice", {})
        require(
            isinstance(fragment, dict)
            and set(fragment) <= {"content", "openStart", "openEnd"}
        )
        content = fragment.get("content", [])
        require(isinstance(content, list))
        for n in content:
            node(n)
        for key, direction in (("openStart", 0), ("openEnd", -1)):
            depth = position(fragment.get(key, 0))
            require(depth <= 64)
            children = content
            for _ in range(depth):
                require(children and children[direction]["type"] != "text")
                children = children[direction].get("content", [])
        if op == "replaceAround":
            allowed.update(("gapFrom", "gapTo", "insert"))
            require(
                start
                <= position(item.get("gapFrom"))
                <= position(item.get("gapTo"))
                <= end
            )
            position(item.get("insert"))
    elif op in ("attr", "docAttr"):
        allowed.update(("attr", "value"))
        name = item.get("attr")
        require(
            isinstance(name, str)
            and 0 < len(name) <= 64
            and name not in FORBIDDEN_KEYS
            and "value" in item
        )
        walk({name: item["value"]})
    else:
        allowed.add("mark")
        mark(item.get("mark"))
    require(set(item) <= allowed)
    walk(item)


@transaction.atomic
def sync(u, d):
    from .workspace import files

    if not u.is_authenticated:
        raise PermissionDenied
    qs = File.objects.select_for_update().filter(
        trash=False,
        kind__in=(
            ("slides",) if d.get("presentation") is True else ("document", "template")
        ),
        access="edit",
        user__is_active=True,
    )
    f = (
        qs.filter(link=d["link"]).first()
        if d.get("link")
        else qs.filter(pk=d["id"], user=u).first()
    )
    if not f:
        return {"closed": True}
    client = str(uuid.UUID(d["client"]))
    revision = d["revision"]
    require(type(revision) is int and 1 <= revision <= f.revision)
    require(type(d.get("offset")) is int and 0 <= d["offset"] <= 4500000)
    if f.kind == "slides":
        require(d["offset"] < 120 and "steps" not in d)
    peers = Cursor.objects.filter(file=f)
    fresh = now() - timedelta(seconds=8)
    if not peers.filter(user=u, client=client, touched__gte=fresh).exists():
        require(
            peers.filter(touched__gte=fresh).count() < 32,
            "This document has 32 active editors.",
        )
    Cursor.objects.update_or_create(
        file=f,
        user=u,
        client=client,
        defaults={"offset": max(0, min(4500000, int(d["offset"])))},
    )
    editors = list(
        peers.filter(touched__gte=fresh)
        .exclude(client=client, user=u)
        .select_related("user")[:32]
    )
    response = {
        "peers": [
            {
                "name": x.user.first_name[:40] or "Editor",
                "pos": x.offset,
                "key": str(x.id),
            }
            for x in editors
        ],
        "revision": f.revision,
    }
    if f.kind == "slides":
        if revision != f.revision:
            response.update(
                deck=f.body,
                title=f.title,
                confirmed=EditBatch.objects.filter(
                    file=f, version=revision + 1, client=client
                ).exists(),
            )
        elif "body" in d:
            saved = files(u, {**d, "action": "save"})
            record_batch(f, saved["revision"], client, [])
            response.update(accepted=True, revision=saved["revision"])
        return response
    if revision != f.revision:
        rows = replay(f, revision)
        if rows is None:
            # Legacy clients stop here. A current tab can request one bounded
            # snapshot under the same row lock and edit permission as a poll.
            # Never apply a publication based on an expired revision.
            if d.get("catchUp") is not True:
                return {"expired": True}
            response["checkpoint"] = f.body.get("html", "")
        else:
            response["batches"] = rows
        response.update(
            title=f.title,
            meta={k: v for k, v in f.body.items() if k in ("layout", "refs", "rules")},
        )
    elif "body" in d:
        steps = d["steps"]
        require(
            isinstance(steps, list)
            and len(steps) <= 3000
            and len(json.dumps(steps)) <= 4500000
        )
        for step in steps:
            validate_step(step)
        saved = files(u, {**d, "action": "save"})
        record_batch(f, saved["revision"], client, steps)
        response.update(accepted=True, revision=saved["revision"])
    return response
