from django.db import transaction
from unicodedata import normalize, category
from uuid import UUID
from collections import defaultdict
from .models import Course, Submission, Task
from django.core.exceptions import PermissionDenied
from django.utils.timezone import now
from datetime import timedelta
from hashlib import sha256
from .accounts import require, field
from .models import Institution, Seat, Resource, TeamClass, Invitation, Operation, token
from .workspace import files
from .billing import PLANS, catalog_plans
from .allowances import direct


def summaries(courses):
    """Load aggregate inputs in at most three queries for a set of visible courses."""
    courses = list(courses)
    if not courses:
        return {}
    ids = [course.pk for course in courses]
    rosters = defaultdict(set)
    for course_id, user_id in Course.students.through.objects.filter(
        course_id__in=ids
    ).values_list("course_id", "user_id"):
        rosters[course_id].add(user_id)
    tasks = list(
        Task.objects.filter(course_id__in=ids, published=True).only(
            "pk", "course_id", "title", "due", "rubric"
        )
    )
    by_course = defaultdict(list)
    for task in tasks:
        by_course[task.course_id].append(task)
    task_courses = {task.pk: task.course_id for task in tasks}
    latest = defaultdict(dict)
    for submission in (
        Submission.objects.filter(task_id__in=task_courses)
        .only("task_id", "user_id", "attempt", "status", "scores", "created")
        .iterator(chunk_size=1000)
    ):
        if submission.user_id not in rosters[task_courses[submission.task_id]]:
            continue
        group = latest[submission.task_id]
        previous = group.get(submission.user_id)
        if previous is None or previous.attempt < submission.attempt:
            group[submission.user_id] = submission
    return {
        course.pk: _summarize(course, by_course[course.pk], rosters[course.pk], latest)
        for course in courses
    }


def summary(course):
    return summaries([course])[course.pk]


def _summarize(course, tasks, roster, latest):
    complete = graded = 0
    marks = []
    assignments = []
    for t in tasks:
        submissions = latest[t.pk]
        complete += len(submissions)
        scores = []
        for s in submissions.values():
            if s.status == "graded":
                graded += 1
                scores.append(100 * sum(s.scores) / sum(x["max"] for x in t.rubric))
        marks.extend(scores)
        assignments.append(
            dict(
                title=t.title,
                due=t.due,
                late=sum(s.created > t.due for s in submissions.values()),
                revising=sum(s.status == "revision" for s in submissions.values()),
                received=len(submissions),
                graded=len(scores),
                outstanding=len(roster) - len(submissions),
                mean=round(sum(scores) / len(scores), 1) if scores else None,
            )
        )
    return dict(
        name=course.name,
        assignments=sorted(assignments, key=lambda t: t["due"]),
        students=len(roster),
        expected=len(tasks) * len(roster),
        received=complete,
        graded=graded,
        mean=round(sum(marks) / graded, 1) if graded else None,
    )


def department_change(org, seat, data):
    # Caller holds the institution lock. A department categorizes existing
    # links, never creates course, file or billing privileges.
    if seat.role not in ("admin", "owner"):
        raise PermissionDenied
    op = data["action"]
    if op in ("department_create", "department_rename"):
        name = " ".join(field(data, "name", 100).split())
        identity = normalize("NFKC", name).casefold()
        require(
            0 < len(identity) <= 400
            and not any(category(c) in ("Cc", "Cf", "Cs") for c in identity),
            "Use a plain department name.",
        )
        existing = org.department_set.filter(identity=identity)
        if op == "department_create":
            require(org.department_set.count() < 100, "Department limit reached.")
            require(not existing.exists(), "This department already exists.")
            org.department_set.create(name=name, identity=identity)
        else:
            group = org.department_set.get(pk=data["department"])
            require(
                not existing.exclude(pk=group.pk).exists(),
                "This department already exists.",
            )
            group.name, group.identity = name, identity
            group.save(update_fields=("name", "identity"))
        return
    key = data["department"]
    if op == "department_delete":
        if seat.role != "owner":
            raise PermissionDenied
        group = org.department_set.get(pk=key)
        require(
            not group.seat_set.exists() and not group.teamclass_set.exists(),
            "Move all members and classes before deleting this department.",
        )
        group.delete()
        return
    group = org.department_set.get(pk=key) if key is not None else None
    ids = data["items"]
    require(
        isinstance(ids, list) and 1 <= len(ids) <= 100,
        "Choose between one and 100 records.",
    )
    require(all(isinstance(x, (str, UUID)) for x in ids))
    keys = {UUID(str(x)) for x in ids}
    require(len(keys) == len(ids), "Choose each record only once.")
    if op == "department_roster":
        targets = org.seat_set.filter(pk__in=keys)
        if seat.role != "owner":
            targets = targets.filter(role__in=("student", "educator"))
    else:
        require(op == "department_classes")
        targets = org.teamclass_set.filter(pk__in=keys)
    if targets.update(department=group) != len(keys):
        # Roll back the entire batch, including any valid rows.
        raise PermissionDenied


@transaction.atomic
def teams(u, d):
    op = d["action"]
    if op == "list":
        return {
            "teams": [
                dict(
                    id=s.institution_id,
                    name=s.institution.name,
                    role=s.role,
                    mark=s.institution.mark,
                )
                for s in u.seat_set.select_related("institution")
            ]
        }
    if op == "create":
        from .models import Member

        member = Member.objects.select_for_update().get(user=u)
        require(
            u.institution_set.count()
            < catalog_plans()[direct(member)].get("organizations", 1),
            "Organization allowance reached.",
        )
        org = Institution.objects.create(
            user=u, name=field(d, "name", 140), mark=field(d, "mark", 12)
        )
        Seat.objects.create(user=u, institution=org, role="owner")
    elif op == "accept":
        digest = sha256(field(d, "code").encode()).hexdigest()
        # All team mutations lock the institution before its invitations.
        # Resolve the parent without locking, then revalidate after obtaining
        # the parent lock: a manager may have revoked the invitation meanwhile.
        institution_id = Invitation.objects.values_list(
            "institution_id", flat=True
        ).get(digest=digest, expires__gt=now())
        org = Institution.objects.select_for_update().get(pk=institution_id)
        invitation = org.invitation_set.select_for_update().get(
            digest=digest, expires__gt=now()
        )
        require(
            org.seat_set.count()
            < min(org.limit, catalog_plans()[direct(org.user.member)].get("seats", 20)),
            "Team seat limit reached.",
        )
        require(
            not org.seat_set.filter(user=u).exists(), "You already belong to this team."
        )
        org.seat_set.create(user=u, role=invitation.role)
        invitation.delete()
    else:
        org = Institution.objects.select_for_update().get(pk=d["id"])
        seat = org.seat_set.get(user=u)
        manager = seat.role in ("owner", "admin")
        educator = manager or seat.role == "educator"
        if op == "detail":
            visible_classes = org.teamclass_set.select_related("course")
            if not manager and seat.role != "analyst":
                visible_classes = visible_classes.filter(course__user=u)
            visible_classes = list(visible_classes)
            class_summaries = summaries(c.course for c in visible_classes)
            groups = []
            if manager or seat.role == "analyst":
                groups = list(org.department_set.values("id", "name"))
            return dict(
                departments=groups,
                name=org.name,
                role=seat.role,
                mark=org.mark,
                limit=org.limit,
                count=org.seat_set.count(),
                roster=(
                    [
                        dict(
                            id=s.pk,
                            role=s.role,
                            name=s.user.first_name,
                            department=s.department_id,
                        )
                        for s in org.seat_set.select_related("user")
                    ]
                    if manager
                    else []
                ),
                resources=[
                    dict(
                        id=r.pk,
                        title=r.file.title,
                        kind=r.file.kind,
                        manage=manager or r.file.user_id == u.pk,
                    )
                    for r in org.resource_set.filter(file__trash=False)
                    .defer("file__body")
                    .select_related("file")
                ],
                classes=[
                    dict(
                        id=c.pk,
                        subject=c.course.subject,
                        department=(
                            c.department_id
                            if manager or seat.role == "analyst"
                            else None
                        ),
                        **class_summaries[c.course_id]
                    )
                    for c in visible_classes
                ],
                invites=(
                    list(
                        org.invitation_set.filter(expires__gt=now()).values(
                            "id", "role", "expires"
                        )
                    )
                    if manager
                    else []
                ),
                seats=catalog_plans()[direct(org.user.member)].get("seats", 20),
                audit=(
                    list(
                        org.operation_set.order_by("-created").values(
                            "created", "code"
                        )[:20]
                    )
                    if manager
                    else []
                ),
            )
        if op == "copy":
            r = org.resource_set.select_related("file").get(
                pk=d["resource"], file__trash=False
            )
            body = r.file.body
            # A notebook is reusable by the team. Its owner's classroom and
            # submission destination are specific to that account.
            if r.file.kind == "simulation" and isinstance(body.get("notebook"), dict):
                body = {**body, "notebook": {**body["notebook"], "assignment": ""}}
            return files(
                u,
                dict(
                    action="create",
                    title=r.file.title,
                    kind=r.file.kind,
                    body=body,
                ),
            )
        if op in (
            "department_create",
            "department_rename",
            "department_delete",
            "department_roster",
            "department_classes",
        ):
            department_change(org, seat, d)
        elif op == "publish_selection" and educator:
            from .projects import within

            group = u.workspacefolder_set.select_for_update().get(pk=d["folder"])
            require(
                type(d.get("version")) is int and group.version == d["version"],
                "This folder changed. Refresh and review your selection.",
            )
            selected = d.get("selection")
            require(
                isinstance(selected, list) and 1 <= len(selected) <= 25,
                "Choose one to 25 files.",
            )
            expected = {}
            for choice in selected:
                require(
                    isinstance(choice, dict) and type(choice.get("revision")) is int
                )
                key = UUID(field(choice, "id", 36))
                require(key not in expected, "Select a file only once.")
                expected[key] = (choice["revision"], choice.get("title"))
            source = list(
                u.file_set.select_for_update()
                .filter(pk__in=expected, trash=False)
                .only("pk", "title", "folder", "revision")
                .order_by("pk")
            )
            require(
                len(source) == len(expected)
                and all(
                    within(row.folder, group.path)
                    and (row.revision, row.title) == expected[row.pk]
                    for row in source
                ),
                "A file changed or is unavailable. Refresh and review the entire selection.",
            )
            existing = set(
                org.resource_set.filter(file__in=source).values_list(
                    "file_id", flat=True
                )
            )
            Resource.objects.bulk_create(
                [
                    Resource(institution=org, file=row)
                    for row in source
                    if row.pk not in existing
                ]
            )
        elif op == "publish" and educator:
            f = u.file_set.select_for_update().get(pk=d["file"], trash=False)
            org.resource_set.get_or_create(file=f)
        elif op == "withdraw":
            r = org.resource_set.get(pk=d["resource"])
            if not manager and r.file.user_id != u.pk:
                raise PermissionDenied
            r.delete()
        elif op == "attach" and educator:
            c = u.course_set.get(pk=d["course"])
            require(
                not TeamClass.objects.filter(course=c).exists(),
                "This course is already linked.",
            )
            org.teamclass_set.create(course=c)
        elif op == "detach":
            c = org.teamclass_set.get(pk=d["course"])
            if not manager and c.course.user_id != u.pk:
                raise PermissionDenied
            c.delete()
        elif op == "settings" and seat.role == "owner":
            limit = int(d["limit"])
            require(
                org.seat_set.count()
                <= limit
                <= catalog_plans()[direct(u.member)].get("seats", 20),
                "Check seat allowance and current roster.",
            )
            org.name = field(d, "name", 140)
            org.mark = field(d, "mark", 12)
            org.limit = limit
            org.save()
        elif op == "invite" and manager:
            require(
                org.seat_set.count()
                < min(
                    org.limit, catalog_plans()[direct(org.user.member)].get("seats", 20)
                ),
                "Team seat limit reached.",
            )
            role = d["role"]
            require(
                role in ["educator", "student"]
                or (role == "analyst" and seat.role == "owner")
                or (role == "admin" and seat.role == "owner")
            )
            require(
                org.invitation_set.filter(expires__gt=now()).count() < org.limit,
                "Revoke outstanding invites first.",
            )
            code = token()
            org.invitation_set.create(
                role=role,
                digest=sha256(code.encode()).hexdigest(),
                expires=now() + timedelta(hours=24),
            )
            Operation.objects.create(
                actor=u, institution=org, code="team.invite." + role
            )
            return dict(code=code)
        elif op == "revoke" and manager:
            org.invitation_set.get(pk=d["invite"]).delete()
        elif op in ("remove", "role") and manager:
            other = org.seat_set.get(pk=d["seat"])
            if (
                other.role == "owner"
                or other == seat
                or (other.role in ("admin", "analyst") and seat.role != "owner")
            ):
                raise PermissionDenied
            if op == "remove" or d["role"] in ("student", "analyst"):
                org.resource_set.filter(file__user=other.user).delete()
                org.teamclass_set.filter(course__user=other.user).delete()
                if other.role == "admin":
                    org.invitation_set.all().delete()
            if op == "remove":
                other.delete()
            else:
                require(
                    d["role"] in ("student", "educator")
                    or (d["role"] in ("admin", "analyst") and seat.role == "owner")
                )
                if other.role == "admin":
                    org.invitation_set.all().delete()
                other.role = d["role"]
                other.save()
        else:
            raise PermissionDenied
    Operation.objects.create(actor=u, code="team." + op, institution=org)
    return dict(id=org.pk)
