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


def validate_step(item):
    require(
        isinstance(item, dict)
        and item.get("stepType")
        in {
            "replace",
            "replaceAround",
            "addMark",
            "removeMark",
            "addNodeMark",
            "removeNodeMark",
            "attr",
            "docAttr",
        }
    )

    def walk(x):
        if isinstance(x, dict):
            for k, v in x.items():
                require(k not in ("__proto__", "prototype", "constructor"))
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
                walk(v)
        if isinstance(x, list):
            for v in x:
                walk(v)

    walk(item)


@transaction.atomic
def sync(u, d):
    from .workspace import files

    if not u.is_authenticated:
        raise PermissionDenied
    qs = File.objects.select_for_update().filter(
        trash=False,
        kind__in=("document", "template"),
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
    if revision != f.revision:
        rows = replay(f, revision)
        if rows is None:
            return {"expired": True}
        response.update(
            batches=rows,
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
