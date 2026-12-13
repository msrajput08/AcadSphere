"""Sandbox only. Never trust a client-selected entitlement."""

import os, time, hmac, json, secrets, urllib.request
from django.core import signing
from django.db import transaction
from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.utils.dateparse import parse_datetime
from django.utils.timezone import is_aware
from .models import Member, Event
from .accounts import require

PLANS = json.loads(
    os.getenv(
        "PLANS",
        """{"free":{"storage":20,"classes":1,"usd":"0","inr":0},"student":{"storage":250,"classes":1,"usd":"4.99","inr":199},"teacher":{"storage":500,"classes":30,"usd":"9.99","inr":399},"institution":{"storage":2000,"classes":100,"usd":null,"inr":null}}""",
    )
)


def prices():
    return {
        v: (p, f)
        for p in ("student", "teacher")
        for f in ("monthly", "annual")
        if (v := os.getenv(f"PADDLE_{p}_{f}".upper()))
    }


def enabled():
    return bool(
        os.getenv("PADDLE_SANDBOX_KEY")
        and os.getenv("PADDLE_WEBHOOK_SECRET")
        and prices()
    )


def call(path, payload, method="POST"):
    req = urllib.request.Request(
        "https://sandbox-api.paddle.com/" + path,
        data=json.dumps(payload).encode(),
        method=method,
        headers={
            "Authorization": "Bearer " + os.environ["PADDLE_SANDBOX_KEY"],
            "Content-Type": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=10) as res:
        return json.load(res)["data"]


def billing(user, d):
    p = user.member
    if d["action"] == "history":
        return dict(
            events=list(
                p.event_set.order_by("-created").values(
                    "kind", "state", "amount", "created"
                )
            ),
            enabled=enabled(),
            portal=bool(p.customer),
        )
    require(enabled(), "Sandbox billing is not configured.")
    if d["action"] == "portal" and p.customer:
        return dict(
            url=call("customers/" + p.customer + "/portal-sessions", {})["urls"][
                "general"
            ]["overview"]
        )
    if d["action"] == "cancel" and p.subscription:
        call(
            "subscriptions/" + p.subscription + "/cancel",
            {"effective_from": "next_billing_period"},
        )
        return {}
    price = next((k for k, v in prices().items() if v == (d["plan"], d["cycle"])), None)
    require(price, "No sandbox price configured for this period.")
    items = [dict(price_id=price, quantity=1)]
    if p.subscription and p.state != "canceled":
        call(
            "subscriptions/" + p.subscription,
            dict(items=items, proration_billing_mode="prorated_next_billing_period"),
            "PATCH",
        )
        return {}
    data = call(
        "transactions",
        dict(
            items=items, custom_data=dict(binding=signing.dumps(p.pk, salt="billing"))
        ),
    )
    return dict(url=data["checkout"]["url"])


@csrf_exempt
@transaction.atomic
def webhook(r):
    key = os.getenv("PADDLE_WEBHOOK_SECRET", "")
    if not key or r.method != "POST":
        return HttpResponse(status=403)
    try:
        parts = r.headers["Paddle-Signature"].split(";")
        ts = next(x[3:] for x in parts if x.startswith("ts="))
        signature = hmac.digest(
            key.encode(), ts.encode() + b":" + r.body, "sha256"
        ).hex()
        if abs(time.time() - int(ts)) > 60 or not any(
            hmac.compare_digest(x, "h1=" + signature) for x in parts
        ):
            return HttpResponse(status=403)
        obj = json.loads(r.body)
        kind = obj["event_type"]
        data = obj["data"]
        if not kind.startswith(("transaction.", "subscription.")):
            return HttpResponse(status=204)
        if Event.objects.filter(event=obj["event_id"]).exists():
            return HttpResponse(status=204)
        at = parse_datetime(obj["occurred_at"])
        require(at and is_aware(at))
        p = Member.objects.select_for_update().get(
            pk=signing.loads(data["custom_data"]["binding"], salt="billing")
        )
        state = data["status"]
        if kind.startswith("subscription.") and (not p.event_time or at > p.event_time):
            require(
                not p.subscription
                or p.subscription == data["id"]
                or p.state == "canceled"
            )
            plan = (
                prices()[data["items"][0]["price"]["id"]][0]
                if state in ("active", "trialing")
                else "free"
            )
            p.event_time = at
            p.customer = data["customer_id"]
            p.subscription = data["id"]
            p.plan = plan
            p.state = state
            p.save()
        totals = (data.get("details") or {}).get("totals") or {}
        Event.objects.create(
            event=obj["event_id"],
            kind=kind,
            state=state,
            member=p,
            amount=(
                str(totals.get("total", "")) + " " + data.get("currency_code", "")
            ).strip(),
        )
    except (
        KeyError,
        ValueError,
        AttributeError,
        TypeError,
        StopIteration,
        IndexError,
        signing.BadSignature,
        Member.DoesNotExist,
    ):
        return HttpResponse(status=400)
    return HttpResponse(status=204)
