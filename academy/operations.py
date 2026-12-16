"""Aggregate only records the operator has permission to inspect."""

from datetime import timedelta
from django.db import connection
from django.db.models import Sum, Q, Count, TextField
from django.db.models.functions import Cast, Length
from django.utils.timezone import now
from .models import (
    Operation,
    Member,
    Ticket,
    File,
    Visit,
    Event,
    Institution,
    Maintenance,
)


def run_maintenance(job, action):
    """Track scheduled runs only. Dry runs must never mask a missed job."""
    failed = True
    try:
        action()
        failed = False
    finally:
        Maintenance.objects.update_or_create(
            job=job, defaults={"finished": now(), "failed": failed}
        )


def job_health(instant):
    jobs = Maintenance.objects.in_bulk()
    results = []
    for name, title, limit in [
        ("monitor", "Alert checks", timedelta(minutes=15)),
        ("retention", "Retention", timedelta(hours=26)),
    ]:
        item = jobs.get(name)
        if not item:
            state = "No run recorded"
        elif item.failed:
            state = "Failed"
        elif instant - item.finished > limit:
            state = "Overdue"
        else:
            state = "On schedule"
        results.append(
            dict(title=title, state=state, at=item.finished if item else None)
        )
    return results


def warnings_since(instant):
    recent = Operation.objects.filter(
        created__gte=instant - timedelta(minutes=15), severity="warning"
    )
    return recent.aggregate(
        failures=Count("id", filter=Q(code__regex=r"\.5[0-9]{2}$")),
        limits=Count("id", filter=Q(code__startswith="limit.")),
        denials=Count("id", filter=Q(code__endswith=".403") | Q(code="auth.400")),
    )


def overview(operator):
    allowed = lambda model: operator.has_perm("academy.view_" + model)
    metrics = []

    def metric(model, title, value):
        metrics.append((model, title, value or 0))

    if allowed("ticket"):
        metric("ticket", "Open requests", Ticket.objects.filter(resolved=False).count())
    if allowed("member"):
        metric(
            "member",
            "Active accounts",
            Member.objects.filter(user__is_active=True).count(),
        )
        metric(
            "member",
            "Suspended accounts",
            Member.objects.filter(suspended=True).count(),
        )
    if allowed("institution"):
        metric("institution", "Organizations", Institution.objects.count())
    if allowed("file"):
        usage = File.objects.aggregate(
            total=Count("id"), chars=Sum(Length(Cast("body", TextField())))
        )
        metric("file", "Files including trash", usage["total"])
        metric("file", "Stored JSON characters", usage["chars"])
    if allowed("visit"):
        metric(
            "visit",
            "Recorded page views",
            Visit.objects.aggregate(total=Sum("count"))["total"],
        )
    if allowed("event"):
        metric(
            "event",
            "Payment events · 24 h",
            Event.objects.filter(created__gte=now() - timedelta(days=1)).count(),
        )
    health = None
    if allowed("operation"):
        import os
        from .billing import enabled

        with connection.cursor() as c:
            c.execute("SELECT 1")
            connected = c.fetchone() == (1,)
        try:
            sandbox = "Configured" if enabled() else "Off"
        except ValueError:
            sandbox = "Price conflict"
        health = dict(
            connected=connected,
            jobs=job_health(now()),
            sandbox=sandbox,
            alerts=bool(os.getenv("ALERT_EMAIL")),
            **warnings_since(now())
        )
    return {"metrics": metrics, "health": health}
