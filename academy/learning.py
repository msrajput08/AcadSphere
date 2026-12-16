"""Read-only student views scoped to current memberships. No submission content."""

from django.core.exceptions import PermissionDenied
from django.db.models import OuterRef, Subquery, Q
from django.utils.timezone import now

from .allowances import licensed
from .models import Task, Submission


def deadlines(user):
    own = Submission.objects.filter(task_id=OuterRef("pk"), user=user).order_by(
        "-attempt"
    )
    # A calendar needs neither files and the rubric nor anybody else's marks.
    tasks = (
        Task.objects.filter(published=True)
        .filter(Q(course__user=user) | Q(course__in=user.courses.all()))
        .annotate(current=Subquery(own.values("status")[:1]))
        .order_by("due", "pk")
        .values("id", "title", "due", "course__user_id", "current")
    )
    return {
        "items": [
            dict(
                id=t["id"],
                title=t["title"],
                due=t["due"],
                owner=t["course__user_id"] == user.pk,
                status=t["current"],
            )
            for t in tasks
        ]
    }


def progress_for(member):
    from .billing import catalog_plans

    if not catalog_plans()[licensed(member)]["progress"]:
        raise PermissionDenied
    uid = member.user_id
    # Keep rubric labels scoped to each assignment. Identical wording across
    # modules does not establish that they measure the same skill.
    tasks = list(
        Task.objects.filter(course__students=uid, published=True)
        .order_by("-due", "pk")
        .values("pk", "due", "title", "course__name", "rubric")[:101]
    )
    window = tasks[:100]
    by_task = {t["pk"]: [] for t in window}
    attempts = (
        Submission.objects.filter(user_id=uid, task_id__in=by_task)
        .order_by("task_id", "attempt")
        .values("task_id", "attempt", "status", "created", "scores")
    )
    for attempt in attempts:
        by_task[attempt["task_id"]].append(attempt)
    instant = now()
    rows = []
    percentages = []
    for task in window:
        history = by_task[task["pk"]]
        latest = history[-1] if history else None
        status = (
            latest["status"]
            if latest
            else ("overdue" if task["due"] < instant else "open")
        )
        criteria = []
        score = None
        if status == "graded":
            rubric = task["rubric"]
            scores = latest["scores"]
            maximum = sum(r["max"] for r in rubric)
            if maximum > 0 and len(scores) == len(rubric):
                criteria = [
                    dict(label=r["label"], earned=s, possible=r["max"])
                    for s, r in zip(scores, rubric)
                ]
                ratio = 100 * sum(scores) / maximum
                score = round(ratio, 1)
                percentages.append(ratio)
        rows.append(
            dict(
                title=task["title"],
                course=task["course__name"],
                due=task["due"],
                status=status,
                first_late=history[0]["created"] > task["due"] if history else None,
                score=score,
                criteria=criteria,
                attempts=[
                    dict(attempt=a["attempt"], status=a["status"], created=a["created"])
                    for a in history
                ],
            )
        )
    return dict(
        items=rows,
        truncated=len(tasks) > 100,
        submitted=sum(bool(r["attempts"]) for r in rows),
        revision=sum(r["status"] == "revision" for r in rows),
        graded=len(percentages),
        mean=round(sum(percentages) / len(percentages), 1) if percentages else None,
    )
