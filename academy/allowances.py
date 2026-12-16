"""Shared plan checks and atomic daily conversion budgets, in UTC."""

from datetime import timedelta
from django.db.models import F
from django.utils.crypto import salted_hmac
from django.utils.timezone import now
from .models import Rate, Seat


def direct(member):
    """Apply a due stop even while the provider notification is delayed."""
    if member.state not in ("active", "trialing") or member.suspended:
        return "free"
    if (
        member.scheduled in ("cancel", "pause")
        and member.effective_at
        and member.effective_at <= now()
    ):
        return "free"
    return (
        member.plan if member.plan in ("student", "teacher", "institution") else "free"
    )


def licensed(member):
    """A seat lends individual allowances, never another team's admin rights."""
    plan = direct(member)
    if plan == "institution":
        return plan
    roles = set(
        Seat.objects.filter(
            user_id=member.user_id,
            institution__user__is_active=True,
            institution__user__member__plan="institution",
            institution__user__member__suspended=False,
            institution__user__member__state__in=("active", "trialing"),
        )
        .exclude(
            institution__user__member__scheduled__in=("cancel", "pause"),
            institution__user__member__effective_at__lte=now(),
        )
        .values_list("role", flat=True)
    )
    if roles & {"admin", "educator"}:
        return "teacher"
    if roles and plan == "free":
        return "student"
    return plan


def budget(identity, plan, reserve=False):
    from .billing import catalog_plans

    limit = catalog_plans()[plan]["conversions"]
    stamp = now()
    reset = (stamp + timedelta(days=1)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    key = salted_hmac(
        "conversion-day", f"{identity}/{stamp.date()}", algorithm="sha256"
    ).hexdigest()
    if reserve:
        Rate.objects.get_or_create(bucket=key, defaults={"expires": reset})
        return (
            Rate.objects.filter(pk=key, count__lt=limit).update(count=F("count") + 1)
            == 1
        )
    used = Rate.objects.filter(pk=key).values_list("count", flat=True).first() or 0
    return dict(used=used, limit=limit, reset=reset, plan=plan)
