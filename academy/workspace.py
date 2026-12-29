from .accounts import require, field
from .requirements import validate_limits
from .materials import assignment_copy, published_copy, review_copy
from .models import *
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.db.models.functions import Length, Cast
from django.db.models import TextField, Sum, Q
from django.utils.dateparse import parse_datetime
from django.utils.timezone import is_aware, now
import json, math, re
from .billing import catalog_plans, storage


def size(q):
    return q.aggregate(total=Sum(Length(Cast("body", TextField()))))["total"] or 0


def validate(body):
    require(
        isinstance(body, dict)
        and isinstance(body.get("html", ""), str)
        and len(json.dumps(body)) <= 4500000,
        "Document too large or invalid (4.5 MB encoded limit).",
    )
    return body


def validate_deck(body, *, live=False):
    pages = body.get("slides")
    require(
        isinstance(pages, list) and 1 <= len(pages) <= 120,
        "A presentation needs 1–120 slides.",
    )
    identities = set()
    for i, page in enumerate(pages):
        require(
            isinstance(page, dict)
            and isinstance(page.get("html"), str)
            and isinstance(page.get("notes", ""), str),
            "Invalid slide.",
        )
        require(
            page.get("master") in (None, "Lecture", "Seminar", "Section"),
            "Invalid slide layout.",
        )
        identity = page.get("id", None if live else f"legacy-{i}")
        require(
            isinstance(identity, str)
            and re.fullmatch(r"[a-zA-Z0-9-]{1,64}", identity)
            and identity not in identities,
            "Slide identifiers must be unique.",
        )
        identities.add(identity)
    require(
        isinstance(body.get("layout", {}), dict)
        and isinstance(body.get("rules", {}), dict)
        and isinstance(body.get("refs", []), list),
        "Invalid presentation settings.",
    )


def describe(f):
    return dict(
        title=f.title,
        id=f.id,
        kind=f.kind,
        tags=f.tags,
        folder=f.folder,
        favorite=f.favorite,
        trash=f.trash,
        revision=f.revision,
        updated=f.updated,
    )


@transaction.atomic
def files(u, d):
    op = d["action"]
    share_token = d.get("link")
    if not share_token and not u.is_authenticated:
        raise PermissionDenied
    from . import projects

    if op in ("folder_create", "folder_change", "folder_remove"):
        return projects.manage(u, d)
    if op == "organize" and "folder" in d and not share_token:
        projects.lock_owner(u)
    if op in ("format_save", "format_remove") and not share_token:
        from .allowances import licensed

        p = Member.objects.select_for_update().get(user=u)
        limit = catalog_plans()[licensed(p)]["profiles"]
        name = field(d, "name", 60)
        require(name not in ("constructor", "__proto__", "prototype"))
        if op == "format_remove":
            require(name in p.formatting, "Profile not found.")
            del p.formatting[name]
        else:
            require(
                limit > 0 and (name in p.formatting or len(p.formatting) < limit),
                "Account profile allowance reached. Save on this device or remove an account profile.",
            )
            font = field(d, "font")
            require(font in ("Source", "Times New Roman", "Georgia", "Arial", "Inter"))
            paper = d.get("paper", "A4")
            require(paper in ("A4", "Letter", "A4 Landscape", "Letter Landscape"))
            values = dict(font=font, paper=paper)
            for key, low, high in (
                ("margin", 10, 40),
                ("size", 8, 28),
                ("spacing", 1, 3),
            ):
                value = float(d[key])
                step = {"margin": 10, "size": 1, "spacing": 20}[key]
                require(
                    low <= value <= high
                    and math.isclose(value * step, round(value * step)),
                    "Unsupported paragraph style.",
                )
                values[key] = value
            if "citationStyle" in d:
                require(
                    d["citationStyle"]
                    in ("apa", "mla", "ieee", "chicago", "harvard1", "vancouver"),
                    "Unsupported citation style.",
                )
                values["citationStyle"] = d["citationStyle"]
            p.formatting[name] = values
        p.save(update_fields=["formatting"])
        return dict(formatting=p.formatting)
    if op == "usage" and not share_token:
        from .allowances import budget, licensed

        p = u.member
        plan = licensed(p)
        return dict(
            used=size(u.file_set.all()),
            quota=storage(p) * 1000000,
            trash=u.file_set.filter(trash=True).count(),
            classes=u.course_set.count(),
            class_limit=catalog_plans()[plan]["classes"],
            conversions=budget("user" + str(u.pk), plan),
        )
    if op in ("list", "create") and not share_token:
        p = Member.objects.select_for_update().get(user=u)
        quota = storage(p) * 1000000
        used = size(u.file_set.all())
        if op == "list":
            return dict(
                items=[
                    describe(f) for f in u.file_set.order_by("-updated").defer("body")
                ],
                folders=projects.listing(u),
                used=used,
                quota=quota,
            )
        require(
            d["kind"]
            in ("document", "slides", "template", "simulation", "rubric", "references")
        )
        b = validate(d["body"])
        if d["kind"] == "slides":
            validate_deck(b)
        require(
            used + len(json.dumps(b)) <= quota and u.file_set.count() < 1000,
            "Storage limit reached. Empty trash or reduce file size.",
        )
        return describe(
            File.objects.create(user=u, title=field(d, "title"), body=b, kind=d["kind"])
        )
    q = File.objects.select_for_update()
    if share_token:
        f = q.get(link=share_token, trash=False, user__is_active=True)
        access = f.access
    else:
        f = q.get(pk=d["id"], user=u)
        access = "owner"
    if op == "head":
        return {"revision": f.revision}
    if op == "get":
        return dict(
            **(
                describe(f)
                if access == "owner"
                else dict(title=f.title, revision=f.revision, kind=f.kind, id=f.id)
            ),
            body=f.body,
            access=access,
            link=f.link if access == "owner" else None,
            mode=f.access,
            comments=[
                dict(
                    id=c.pk,
                    parent=c.parent_id,
                    name=c.user.first_name,
                    text=c.text,
                    created=c.created,
                )
                for c in f.comment_set.select_related("user").order_by("created", "pk")
            ],
        )
    if (
        op == "comment"
        and access in ("owner", "comment", "edit")
        and u.is_authenticated
    ):
        parent = f.comment_set.get(pk=d["parent"]) if d.get("parent") else None
        f.comment_set.create(user=u, parent=parent, text=field(d, "text", 4000))
        return {}
    if op == "save" and access in ("owner", "edit") and u.is_authenticated:
        require(
            f.revision == d["revision"],
            "Version conflict. Download your work or save a separate copy before refreshing.",
        )
        b = validate(d["body"])
        if f.kind == "slides":
            validate_deck(b, live=f.access == "edit")
        p = Member.objects.select_for_update().get(user=f.user)
        require(
            size(f.user.file_set.exclude(pk=f.pk)) + len(json.dumps(b))
            <= storage(p) * 1000000,
            "Storage limit reached.",
        )
        f.history.create(number=f.revision, body=f.body, title=f.title)
        f.history.filter(number__lte=f.revision - 20).delete()
        f.title = field(d, "title")
        f.body = b
        f.revision += 1
        f.save()
        return describe(f)
    if op == "use_template":
        if (
            not u.is_authenticated
            or not share_token
            or access != "view"
            or f.kind != "template"
        ):
            raise PermissionDenied
        require(
            d.get("revision") == f.revision,
            "This template changed. Reopen it to review the latest copy.",
        )
        return files(
            u,
            dict(
                action="create",
                kind="document",
                title=d["title"],
                body=published_copy(f.body),
            ),
        )
    if access != "owner":
        raise PermissionDenied
    if op in ("preview_template", "publish_template"):
        if (
            u.member.role != "teacher"
            or f.trash
            or f.kind not in ("template", "document")
        ):
            raise PermissionDenied
        require(
            d.get("revision") == f.revision,
            "This file changed. Preview it again before publishing.",
        )
        body = published_copy(f.body)
        require(body["html"].strip(), "Add content to the template before publishing.")
        if op == "preview_template":
            return body
        # Create and share a separate file within this transaction. The original
        # keeps its sharing settings, comments, collaborators and version history.
        copy = files(
            u, dict(action="create", kind="template", title=d["title"], body=body)
        )
        share = files(
            u,
            dict(
                action="share", id=copy["id"], revision=copy["revision"], access="view"
            ),
        )
        return {**copy, **share}
    if op in ("copy_version", "restore_version"):
        require(not f.trash and f.kind in ("document", "slides", "template"))
        require(type(d["number"]) is int and 0 < d["number"] < f.revision)
        old = f.history.get(number=d["number"])
        if op == "copy_version":
            return files(
                u,
                dict(
                    action="create",
                    kind=f.kind,
                    title=old.title[:165] + f" (recovered v{old.number})",
                    body=old.body,
                ),
            )
        require(
            f.access != "edit",
            "End shared editing before restoring a previous version.",
        )
        require(
            d["expectedTitle"] == f.title and d["revision"] == f.revision,
            "This file changed. Refresh before restoring.",
        )
        return files(
            u,
            dict(
                action="save",
                id=f.pk,
                title=old.title,
                body=old.body,
                revision=f.revision,
            ),
        )
    if op == "history":
        return dict(
            items=list(
                f.history.order_by("-number").values("number", "title", "created")
            )
        )
    if op == "version":
        return f.history.values("title", "body").get(number=d["number"])
    if op == "share":
        require(
            d["access"] == "private" or d.get("revision", f.revision) == f.revision,
            "This file changed. Review the latest version before sharing.",
        )
        require(d["access"] in ["view", "edit", "comment", "private"] and not f.trash)
        Cursor.objects.filter(file=f).delete()
        EditBatch.objects.filter(file=f).delete()
        f.access = d["access"]
        f.link = None if f.access == "private" else token()
    elif op == "purge" and f.trash:
        f.delete()
        return {}
    elif op == "organize":
        if f.access == "edit" and "title" in d and not d.get("trash"):
            # A rename from the file list must participate in live ordering.
            # Otherwise a peer can overwrite it with a stale title on next save.
            from .live import record_batch

            title = field(d, "title")
            if title != f.title:
                f.revision += 1
                record_batch(f, f.revision, "workspace", [])
            d = {**d, "title": title}
        if "folder" in d:
            require(
                d.get("previousFolder", f.folder) == f.folder,
                "This file moved. Reload your workspace.",
            )
            if f.folder != d["folder"]:
                f.folder = projects.place(u, d["folder"])
        for k, n in [("tags", 200), ("title", 200)]:
            if k in d:
                setattr(f, k, str(d[k])[:n])
        for k in ["trash", "favorite"]:
            if k in d:
                setattr(f, k, bool(d[k]))
        if f.trash:
            # Restore must never silently reinstate a team publication.
            Resource.objects.filter(file=f).delete()
            Cursor.objects.filter(file=f).delete()
            EditBatch.objects.filter(file=f).delete()
            f.link = None
            f.access = "private"
    else:
        raise ValueError()
    f.save()
    return dict(link=f.link, folder=f.folder) if op == "organize" else dict(link=f.link)


def assignment_deadline(data):
    due = parse_datetime(field(data, "due", 50))
    require(due and is_aware(due) and 1900 <= due.year <= 9998,
            "Enter a valid deadline with timezone.")
    return due


def validate_question_plan(rules):
    """Reject overlapping or impossible question sets before publishing a task."""
    plan = rules.get("questionPlan", "")
    require(isinstance(plan, str) and len(plan) <= 2500, "Invalid question plan.")
    if not plan.strip():
        return
    require(
        rules.get("questions") in (None, "", 0, "0"), "Use a question count or a plan."
    )
    seen = {}
    total = 0
    for line in plan.splitlines():
        if not line.strip():
            continue
        group = re.fullmatch(
            r"(?:all|any\s+([1-9]\d?|100))\s*:\s*(.+)", line.strip(), re.I | re.ASCII
        )
        require(group, "Use All or Any with a question list.")
        options = group[2].split(",")
        require(int(group[1] or 1) <= len(options), "Check question counts.")
        for option in options:
            labels = option.split("+")
            total += len(labels)
            require(total <= 100, "Check question counts.")
            parent = None
            for label in labels:
                match = re.fullmatch(
                    r"Q([1-9]\d?|100)(?:\(([a-z])\))?", label.strip(), re.I | re.ASCII
                )
                require(match, "Use labels such as Q1 or Q2(a).")
                require(parent in (None, match[1]), "Group only parts of one question.")
                parent = match[1]
                previous = seen.setdefault(match[1], set())
                part = (match[2] or "").lower()
                require(
                    part not in previous and "" not in previous and (part or not previous),
                    "Question labels must be distinct and cannot overlap.",
                )
                previous.add(part)


def rubric(items):
    require(isinstance(items, list) and 1 <= len(items) <= 60)
    for item in items:
        field(item, "label")
        if "concept" in item:
            item["concept"] = " ".join(field(item, "concept", 80).split())
        require(
            isinstance(item["max"], (float, int)) and 0 < item["max"] <= 10000,
            "Use positive rubric weights.",
        )
        field(item, "levels", 1000)
        if "bands" in item:
            bands = item["bands"]
            require(isinstance(bands, list) and 2 <= len(bands) <= 12)
            expected = 0
            for band in bands:
                require(
                    type(band.get("min")) is int
                    and type(band.get("max")) is int
                    and band["min"] == expected
                    and band["max"] >= expected
                )
                expected = band["max"] + 1
                field(band, "label", 120)
            require(
                expected == item["max"] + 1,
                "Level ranges must cover every whole mark once.",
            )
            item["levels"] = " · ".join(
                f"{b['min']}–{b['max']} {b['label']}" for b in bands
            )
            field(item, "levels", 1000)
    return items


def sub(s, owner=False):
    result = dict(
        id=s.pk,
        student=s.user.first_name,
        uid=s.user_id,
        status=s.status,
        scores=s.scores,
        feedback=s.feedback,
        attempt=s.attempt,
        created=s.created,
    )
    if owner:
        result["hasDraft"] = getattr(s, "has_draft", False)
    else:
        result.update(source=s.source_id, sourceRevision=s.source_revision)
    return result


def class_summaries(user):
    from collections import defaultdict
    from django.db.models import Case, Count, Exists, OuterRef, When, Value

    groups = list(
        Course.objects.filter(Q(user=user) | Q(pk__in=user.courses.all()))
        .annotate(enrolled=Count("students"))
        .order_by("name", "pk")
    )
    owned = {c.pk for c in groups if c.user_id == user.pk}
    roster, tasks, attempts = defaultdict(list), defaultdict(list), defaultdict(list)
    for cid, uid, name in (
        Course.students.through.objects.filter(course_id__in=owned)
        .order_by("user__first_name", "user_id")
        .values_list("course_id", "user_id", "user__first_name")
    ):
        roster[cid].append(dict(id=uid, first_name=name))

    # Keep large original handouts, submissions and private drafts out of the class feed.
    work = list(
        Task.objects.filter(course__in=groups)
        .filter(Q(course_id__in=owned) | Q(published=True))
        .defer("resource")
        .annotate(
            has_copy=Case(When(resource={}, then=Value(False)), default=Value(True))
        )
        .order_by("due", "pk")
    )
    teacher_tasks = {t.pk for t in work if t.course_id in owned}
    records = (
        Submission.objects.filter(task__in=work)
        .filter(Q(task_id__in=teacher_tasks) | Q(user=user))
        .select_related("user")
        .only(
            "id",
            "task_id",
            "user_id",
            "user__first_name",
            "status",
            "scores",
            "feedback",
            "attempt",
            "created",
            "source_id",
            "source_revision",
        )
        .annotate(
            has_draft=Exists(ReviewDraft.objects.filter(submission=OuterRef("pk")))
        )
        .order_by("-created", "-attempt")
    )
    for record in records:
        attempts[record.task_id].append(sub(record, record.task_id in teacher_tasks))
    for t in work:
        tasks[t.course_id].append(
            dict(
                id=t.pk,
                title=t.title,
                published=t.published,
                due=t.due,
                instructions=t.instructions,
                rubric=t.rubric,
                rules=t.rules,
                version=t.version,
                simulation=t.simulation,
                resource=t.has_copy,
                submissions=attempts[t.pk],
            )
        )
    return dict(
        items=[
            dict(
                id=c.pk,
                name=c.name,
                subject=c.subject,
                owner=c.pk in owned,
                count=c.enrolled,
                invite=c.invite if c.pk in owned else None,
                students=roster[c.pk],
                tasks=tasks[c.pk],
            )
            for c in groups
        ]
    )


def assessment(d, criteria, draft):
    marks = d.get("scores")
    require(
        isinstance(marks, list)
        and len(marks) == len(criteria)
        and all(
            (draft and mark is None)
            or (
                type(mark) in (int, float)
                and 0 <= mark <= row["max"]
                and (not row.get("bands") or float(mark).is_integer())
            )
            for mark, row in zip(marks, criteria)
        ),
        "Marks must be in range.",
    )
    notes = d.get("notes", [""] * len(criteria))
    require(
        isinstance(notes, list)
        and len(notes) == len(criteria)
        and all(isinstance(note, str) and len(note) <= 1000 for note in notes),
        "Keep each criterion note within 1,000 characters.",
    )
    feedback = d.get("feedback", "")
    require(
        isinstance(feedback, str)
        and len(feedback) <= 6000
        and (draft or feedback.strip()),
        "Enter feedback of up to 6,000 characters.",
    )
    return dict(
        scores=marks, feedback=feedback, notes=notes, revision=d.get("revision") is True
    )


def review_submission(user, d):
    op = d["action"]
    # Serialize against a new attempt and batch returns using the same task lock.
    task = Task.objects.select_for_update().get(submission__id=d["id"])
    s = task.submission_set.select_for_update().get(pk=d["id"])
    owner = task.course.user_id == user.pk
    if not owner and s.user_id != user.pk:
        raise PermissionDenied
    if op == "read":
        return review_copy(s.body) if owner else s.body
    latest = not task.submission_set.filter(
        user_id=s.user_id, attempt__gt=s.attempt
    ).exists()
    enrolled = task.published and task.course.students.filter(pk=s.user_id).exists()
    if op == "review":
        result = dict(
            body=review_copy(s.body) if owner else s.body,
            notes=s.notes,
            latest=latest,
            enrolled=enrolled,
            submission=sub(s, owner),
        )
        if owner:
            draft = ReviewDraft.objects.filter(submission=s).first()
            result.update(
                version=s.review_version,
                draft=draft.content if draft else None,
                saved=draft.updated if draft else None,
            )
        return result
    if op == "revise" and not owner and enrolled:
        require(latest and s.status == "revision", "Open the latest revision request.")
        body = dict(s.body)
        name = str(body.pop("title", task.title))[:175] + " (revision)"
        body["rules"] = task.rules
        return files(
            user, dict(action="create", kind="document", title=name, body=body)
        )
    if not owner or op not in ("grade", "save_review", "discard_review"):
        raise PermissionDenied
    require(enrolled, "Only current class members can receive feedback.")
    require(latest, "Review the latest attempt.")
    require(
        d.get("version", 1) == s.review_version,
        "Feedback changed in another tab. Copy your edits and reopen this review.",
    )
    if op == "save_review":
        content = assessment(d, task.rubric, True)
        draft, _ = ReviewDraft.objects.update_or_create(
            submission=s, defaults=dict(content=content)
        )
    else:
        if op == "grade":
            content = assessment(d, task.rubric, False)
            s.scores = content["scores"]
            s.feedback = content["feedback"].strip()
            s.notes = content["notes"]
            s.status = "revision" if content["revision"] else "graded"
        ReviewDraft.objects.filter(submission=s).delete()
    s.review_version += 1
    s.save(update_fields=["review_version", "scores", "feedback", "notes", "status"])
    if op == "grade":
        return sub(s, True)
    return dict(
        version=s.review_version, saved=draft.updated if op == "save_review" else None
    )


@transaction.atomic
def courses(u, d):
    op = d["action"]
    if op == "deadlines":
        from .learning import deadlines

        return deadlines(u)
    if op == "progress":
        from .learning import progress_for

        return progress_for(Member.objects.get(user=u))
    p = Member.objects.get(user=u)
    if op == "list":
        return class_summaries(u)
    if op == "brief":
        task = Task.objects.defer("resource").get(
            pk=d["task"], course__students=u, published=True
        )
        previous = task.submission_set.filter(user=u).order_by("-attempt").values(
            "feedback", "notes", "status", "attempt"
        ).first()
        return dict(
            id=task.pk, title=task.title, instructions=task.instructions,
            due=task.due, rubric=task.rubric, rules=task.rules, previous=previous,
        )
    if op == "create":
        require(p.role == "teacher", "Switch to teacher in your profile.")
        from .allowances import licensed

        p = Member.objects.select_for_update().get(user=u)
        require(
            u.course_set.count() < catalog_plans()[licensed(p)]["classes"],
            "Class limit reached.",
        )
        return dict(
            id=Course.objects.create(
                user=u, name=field(d, "name", 160), subject=field(d, "subject", 160)
            ).pk
        )
    if op == "join":
        c = Course.objects.select_for_update().get(invite=field(d, "invite"))
        require(c.user != u, "You teach this class.")
        c.students.add(u)
        return {}
    if op == "preview_material":
        u.course_set.get(pk=d["course"])
        return assignment_copy(u, d["resource"], d["revision"])
    if op == "extend":
        task = Task.objects.select_for_update().get(
            pk=d["task"], course__user=u, published=True
        )
        require(
            type(d.get("version")) is int and d["version"] == task.version,
            "The deadline changed. Refresh the class before extending it.",
        )
        due = assignment_deadline(d)
        require(due > task.due and due > now(), "Choose a later, future deadline.")
        task.due = due
        task.version += 1
        task.save(update_fields=["due", "version"])
        return dict(due=task.due, version=task.version)
    if op in ("task", "edit_task", "rotate", "remove"):
        c = u.course_set.select_for_update().get(pk=d["course"])
        if op == "rotate":
            c.invite = token()
            c.save()
            return {}
        if op == "remove":
            uid = int(d["uid"])
            require(c.students.filter(pk=uid).exists(), "Refresh the class roster.")
            c.students.remove(uid)
            # Revoke the old bearer invitation in the same transaction. A
            # removed learner must not be able to rejoin using that link.
            c.invite = token()
            c.save(update_fields=["invite"])
            return {}
        due = assignment_deadline(d)
        current = None
        if op == "edit_task":
            current = c.task_set.select_for_update().get(pk=d["task"])
            require(
                not current.published and d.get("version") == current.version,
                "This assignment changed. Reopen the current draft.",
            )
        if d.get("resource") == "keep":
            source = current or c.task_set.get(pk=d["copyFrom"])
            require(
                source.resource and d.get("version") == source.version,
                "The attachment changed. Reopen the assignment.",
            )
            material = source.resource
        else:
            material = (
                assignment_copy(u, d["resource"], d.get("materialRevision"))
                if d.get("resource")
                else {}
            )
        sim = d.get("simulation", "")
        from .registry import pages

        require(not sim or sim in pages and pages[sim]["type"] == "lab")
        require(isinstance(d["rules"], dict) and len(json.dumps(d["rules"])) < 20000)
        validate_limits(d["rules"])
        validate_question_plan(d["rules"])
        limits = []
        for key in ("minPages", "pages"):
            value = d["rules"].get(key)
            if value in (None, ""):
                continue
            require(
                type(value) in (str, int)
                and re.fullmatch(r"[1-9][0-9]{0,2}", str(value)),
                "Use a whole page count between 1 and 999.",
            )
            limits.append(int(value))
        require(limits == sorted(limits), "Check minimum and maximum PDF pages.")
        values = dict(
            title=field(d, "title"),
            instructions=field(d, "instructions", 12000),
            due=due,
            rubric=rubric(d["rubric"]),
            rules=d["rules"],
            simulation=sim,
            resource=material,
            published=bool(d.get("published")),
        )
        if current:
            for key, value in values.items():
                setattr(current, key, value)
            current.version += 1
            current.save()
            return dict(id=current.pk)
        return dict(id=c.task_set.create(**values).pk)
    if op in ("review_set", "return_set"):
        from django.db.models import Max

        task = Task.objects.select_for_update().get(
            pk=d["task"], course__user=u, published=True
        )
        selected = d["ids"]
        require(
            isinstance(selected, list)
            and 0 < len(selected) <= (10 if op == "review_set" else 50)
            and all(isinstance(x, str) for x in selected)
            and len(set(selected)) == len(selected),
            "Choose unique submissions within the batch size.",
        )
        roster = task.course.students.values("pk")
        current = dict(
            task.submission_set.filter(user_id__in=roster)
            .values("user_id")
            .annotate(latest=Max("attempt"))
            .values_list("user_id", "latest")
        )
        records = (
            task.submission_set.select_for_update()
            .filter(pk__in=selected)
            .defer("body")
            .order_by("pk")
        )
        rows = list(records)
        require(
            len(rows) == len(selected)
            and all(current.get(r.user_id) == r.attempt for r in rows),
            "Roster or attempt changed. Refresh and review again.",
        )
        if op == "review_set":
            payload = {}
            size_bytes = 0
            by_id = {str(x.pk): x for x in rows}
            for key in selected:
                body = review_copy(by_id[key].body)
                size_bytes += len(json.dumps(body))
                if payload and size_bytes > 5000000:
                    break
                payload[key] = body
            return dict(work=payload)
        from .allowances import licensed

        require(
            len(selected) <= catalog_plans()[licensed(p)]["return_batch"],
            "Choose fewer submissions for this plan.",
        )
        feedback = field(d, "feedback", 6000)
        require(
            all(r.status == "submitted" for r in rows),
            "Already reviewed. Refresh before returning work.",
        )
        require(
            not ReviewDraft.objects.filter(submission__in=rows).exists(),
            "Finish or discard individual feedback drafts before a batch return.",
        )
        for row in rows:
            row.review_version += 1
            row.status = "revision"
            row.feedback = feedback
        Submission.objects.bulk_update(rows, ["status", "feedback", "review_version"])
        Operation.objects.create(actor=u, code="class.return_set")
        return dict(returned=len(rows))
    if op in ("submit", "resource", "publish"):
        t = Task.objects.select_related("course").select_for_update().get(pk=d["task"])
        if op == "publish" and t.course.user == u:
            require(
                d.get("version", 1) == t.version,
                "Refresh to publish the current assignment.",
            )
            t.published = True
            t.version += 1
            t.save(update_fields=["published", "version"])
            return {}
        if op == "resource" and (
            t.course.user == u
            or t.published
            and t.course.students.filter(pk=u.pk).exists()
        ):
            return published_copy(t.resource)
        if (
            op == "submit"
            and t.published
            and t.course.students.filter(pk=u.pk).exists()
        ):
            receipt = d.get("receipt")
            if receipt is not None:
                require(
                    isinstance(receipt, str) and len(receipt) == 36,
                    "Check the submission receipt.",
                )
                existing = t.submission_set.filter(user=u, receipt=receipt).first()
                if existing:
                    require(
                        str(existing.source_id) == str(d["file"])
                        and existing.source_revision == d.get("revision"),
                        "This receipt already belongs to a different submission.",
                    )
                    return sub(existing)
                require(
                    type(d.get("revision")) is int, "Review the saved file version."
                )
            previous = t.submission_set.filter(user=u).order_by("-attempt").first()
            if "previous" in d:
                require(
                    d["previous"] == (previous.attempt if previous else 0),
                    "A newer attempt has been submitted. Refresh your class.",
                )
            require(
                not previous or previous.status == "revision",
                "Ask your teacher to open a revision first.",
            )
            f = u.file_set.select_for_update().get(
                pk=d["file"], trash=False, kind="document"
            )
            require(
                d.get("revision", f.revision) == f.revision,
                "Your document changed. Check requirements again to review the latest saved version.",
            )
            return sub(
                t.submission_set.create(
                    user=u,
                    body=dict(f.body, title=f.title),
                    source_id=f.pk,
                    source_revision=f.revision,
                    receipt=receipt,
                    attempt=previous.attempt + 1 if previous else 1,
                )
            )
        raise PermissionDenied
    return review_submission(u, d)
