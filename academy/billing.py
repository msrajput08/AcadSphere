"""Sandbox only. Never trust a client-selected entitlement."""

import os, time, hmac, json, secrets, urllib.request
from django.core import signing
from django.db import transaction
from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.utils.dateparse import parse_datetime
from django.utils.timezone import is_aware
from .models import Member, Event, Order
from .accounts import require

PLANS = json.loads(
    os.getenv(
        "PLANS",
        """{"free":{"storage":20,"classes":1,"usd":"0","inr":0},"student":{"storage":250,"classes":1,"usd":"4.99","inr":199},"teacher":{"storage":500,"classes":30,"usd":"9.99","inr":399},"institution":{"seats":500,"organizations":5,"storage":2000,"classes":100,"usd":null,"inr":null}}""",
    )
)


from .allowances import licensed, budget

for name, default in {
    "free": 40,
    "student": 150,
    "teacher": 400,
    "institution": 1200,
}.items():
    PLANS[name].setdefault("conversions", default)
    PLANS[name].setdefault("progress", name != "free")
    PLANS[name].setdefault("research_export", name != "free")
    PLANS[name].setdefault(
        "profiles", {"free": 0, "student": 10, "teacher": 25, "institution": 40}[name]
    )
    PLANS[name].setdefault(
        "return_batch",
        {"free": 5, "student": 5, "teacher": 30, "institution": 50}[name],
    )


def catalog_plans():
    """Fresh copy across workers. Only declared limits and indicative rates can change."""
    from .models import PlanPolicy

    result = {key: values.copy() for key, values in PLANS.items()}
    for rule in PlanPolicy.objects.all():
        rule.clean()
        result[rule.plan].update(rule.overrides())
    return result


def prices():
    configured = [
        (v, (p, f))
        for p in ("student", "teacher", "institution")
        for f in ("monthly", "annual")
        if (v := os.getenv(f"PADDLE_{p}_{f}".upper()))
    ]
    ids = [k for k, v in configured]
    require(
        len(ids) == len(set(ids)) and os.getenv("PADDLE_STORAGE_PRICE") not in ids,
        "Conflicting sandbox prices. Contact the administrator.",
    )
    return dict(configured)


def enabled():
    return bool(
        os.getenv("PADDLE_SANDBOX_KEY")
        and os.getenv("PADDLE_CLIENT_TOKEN", "").startswith("test_")
        and os.getenv("PADDLE_WEBHOOK_SECRET")
        and (prices() or os.getenv("PADDLE_STORAGE_PRICE"))
    )


class RejectRedirect(urllib.request.HTTPRedirectHandler):
    """Never forward the API authorization header to a redirect destination."""

    def redirect_request(self, *args, **kwargs):
        return None


def call(path, payload, method="POST", *, envelope=False):
    req = urllib.request.Request(
        "https://sandbox-api.paddle.com/" + path,
        data=json.dumps(payload).encode() if payload is not None else None,
        method=method,
        headers={
            "Authorization": "Bearer " + os.environ["PADDLE_SANDBOX_KEY"],
            "Content-Type": "application/json",
        },
    )
    with urllib.request.build_opener(RejectRedirect).open(req, timeout=10) as res:
        raw = res.read(4 * 1024**2 + 1)
        require(len(raw) <= 4 * 1024**2)
        response = json.loads(raw)
        return response if envelope else response["data"]


def storage(p):
    addon = os.getenv("PADDLE_STORAGE_PRICE")
    count = (
        p.order_set.filter(price=addon, state="completed")
        .exclude(refunded="approved")
        .count()
        if addon
        else 0
    )
    return catalog_plans()[licensed(p)]["storage"] + count * int(
        os.getenv("STORAGE_ADDON_MB", "250")
    )


@transaction.atomic
def billing(user, d):
    action = d["action"]
    p = Member.objects.select_for_update().get(user=user)
    if action == "history":
        return dict(
            usage=budget("user" + str(user.pk), licensed(p)),
            cycle=p.cycle,
            next_bill=p.next_bill,
            scheduled=p.scheduled,
            effective_at=p.effective_at,
            events=list(
                p.event_set.order_by("-created").values(
                    "kind", "state", "amount", "created"
                )
            ),
            orders=list(
                p.order_set.order_by("-changed").values(
                    "id", "state", "amount", "refunded", "changed"
                )
            ),
            enabled=enabled(),
            portal=bool(p.customer),
            subscribed=bool(p.subscription and p.state != "canceled"),
            offers=list(prices().values()),
            addon=(
                int(os.getenv("STORAGE_ADDON_MB", "250"))
                if os.getenv("PADDLE_STORAGE_PRICE")
                else None
            ),
        )
    require(enabled(), "Sandbox billing is not configured.")
    if action == "reconcile":
        reconcile(p)
        return {"refreshed": True}
    sub = "subscriptions/" + p.subscription
    if action == "portal":
        require(p.customer)
        return dict(
            url=call("customers/" + p.customer + "/portal-sessions", {})["urls"][
                "general"
            ]["overview"]
        )
    if action in {"invoice", "refund"}:
        order = p.order_set.select_for_update().get(pk=d["order"], state="completed")
        if action == "invoice":
            return dict(
                url=call("transactions/" + order.reference + "/invoice", None, "GET")[
                    "url"
                ]
            )
        require(order.refunded in ("", "rejected"), "Already requested or refunded.")
        from .accounts import field

        call(
            "adjustments",
            dict(
                transaction_id=order.reference,
                type="full",
                action="refund",
                reason=field(d, "reason", 200),
            ),
        )
        order.refunded = "requested"
        order.save(update_fields=["refunded"])
        return {}
    if action in ("cancel", "pause", "resume", "retain"):
        require(p.subscription and p.state != "canceled")
        if action == "retain":
            call(sub, {"scheduled_change": None}, "PATCH")
        else:
            require(action != "resume" or p.state == "paused")
            call(
                sub + "/" + action,
                {
                    "effective_from": (
                        "immediately" if action == "resume" else "next_billing_period"
                    )
                },
            )
        return {}
    require(action in ("checkout", "storage", "preview"))
    code = d.get("discount", "").strip().upper()
    discount = json.loads(os.getenv("PADDLE_DISCOUNTS", "{}")).get(code)
    require(not code or discount, "Unrecognized sandbox discount.")
    price = (
        os.getenv("PADDLE_STORAGE_PRICE")
        if action == "storage"
        else next(
            (k for k, v in prices().items() if v == (d["plan"], d["cycle"])), None
        )
    )
    require(price, "No sandbox price for this offer.")
    payload = dict(items=[dict(price_id=price, quantity=1)])
    if action == "preview":
        require(p.subscription and p.state in ("active", "trialing"))
    if action in ("checkout", "preview") and p.subscription and p.state != "canceled":
        require(
            p.state in ("active", "trialing"),
            "Resume or update payment details before changing plans.",
        )
        require(not p.scheduled, "Clear the scheduled change before changing plans.")
        if discount:
            payload["discount"] = dict(
                id=discount, effective_from="next_billing_period"
            )
        payload["proration_billing_mode"] = "prorated_next_billing_period"
        if action == "preview":
            preview = call(sub + "/preview", payload, "PATCH")

            def summary(prop):
                data = preview.get(prop)
                if not data:
                    return None
                totals = (data.get("details") or data).get("totals") or {}
                return {
                    "currency": totals.get("currency_code")
                    or data.get("currency_code")
                    or preview.get("currency_code"),
                    "total": totals.get("grand_total", totals.get("total")),
                }

            return dict(
                now=summary("immediate_transaction"),
                next=summary("next_transaction"),
                recurring=summary("recurring_transaction_details"),
            )
        call(sub, payload, "PATCH")
        return {}
    if discount:
        payload["discount_id"] = discount
    if p.customer:
        payload["customer_id"] = p.customer
    payload["custom_data"] = dict(binding=signing.dumps(p.pk, salt="billing"))
    return dict(url=call("transactions", payload)["checkout"]["url"])


@transaction.atomic
def apply_event(obj):
    kind = obj["event_type"]
    data = obj["data"]
    if not kind.startswith(("transaction.", "subscription.", "adjustment.")):
        return
    if Event.objects.filter(event=obj["event_id"]).exists():
        return
    at = parse_datetime(obj["occurred_at"])
    require(at and is_aware(at))
    state = data["status"]
    require(isinstance(obj["event_id"], str) and 0 < len(obj["event_id"]) <= 100)
    if not kind.startswith("adjustment.") and (
        kind.startswith("transaction.") or state in ("active", "trialing")
    ):
        require(len(data["items"]) == 1 and data["items"][0].get("quantity", 1) == 1)

    totals = (data.get("details") or {}).get("totals") or {}
    amount = (
        str(totals.get("total", "")) + " " + data.get("currency_code", "")
    ).strip()
    if kind.startswith("adjustment."):
        if data["action"] not in ("refund", "chargeback", "chargeback_reverse"):
            return
        order = Order.objects.get(reference=data["transaction_id"])
        p = Member.objects.select_for_update().get(pk=order.member_id)
        order.refresh_from_db()
        require(not data.get("customer_id") or data["customer_id"] == order.customer)
        if not order.adjusted or at > order.adjusted:
            if data["action"] == "chargeback_reverse" and state == "approved":
                order.refunded = ""
            elif data.get("type") == "full" or data["action"] == "chargeback":
                order.refunded = state
            else:
                order.refunded = "partial_" + state
            order.adjusted = at
            order.save()
    else:
        binding = (data.get("custom_data") or {}).get("binding")
        cust = data.get("customer_id") or ""
        if binding:
            p = Member.objects.select_for_update().get(
                pk=signing.loads(binding, salt="billing")
            )
        else:
            require(cust)
            p = Member.objects.select_for_update().get(customer=cust)
        require(not cust or not p.customer or p.customer == cust)
        if Event.objects.filter(event=obj["event_id"]).exists():
            return
        if kind.startswith("subscription."):
            if not p.event_time or at > p.event_time:
                require(
                    cust
                    and (
                        not p.subscription
                        or p.subscription == data["id"]
                        or p.state == "canceled"
                    )
                )
                require(
                    state in ("active", "trialing", "canceled", "past_due", "paused")
                )
                if state in ("active", "trialing"):
                    _, p.cycle = prices()[data["items"][0]["price"]["id"]]
                else:
                    p.cycle = ""
                scheduled = data.get("scheduled_change") or {}
                p.scheduled = scheduled.get("action") or ""
                require(p.scheduled in ("", "pause", "cancel", "resume"))

                def date_field(raw):
                    if not raw:
                        return None
                    val = parse_datetime(raw)
                    require(val and is_aware(val))
                    return val

                p.next_bill = date_field(data.get("next_billed_at"))
                p.effective_at = date_field(scheduled.get("effective_at"))
                p.plan = (
                    prices()[data["items"][0]["price"]["id"]][0]
                    if state in ("active", "trialing")
                    else "free"
                )
                p.state = state
                p.customer = cust
                p.event_time = at
                p.subscription = data["id"]
                p.save()
        else:
            item = data["items"][0]
            price = (item.get("price") or {}).get("id") or item["price_id"]
            if kind == "transaction.payment_failed":
                state = "payment_failed"
            if state == "completed":
                require(
                    cust
                    and (
                        price in prices() or price == os.getenv("PADDLE_STORAGE_PRICE")
                    )
                )
                if not p.customer:
                    p.customer = cust
                    p.save(update_fields=["customer"])
            order = Order.objects.filter(reference=data["id"]).first()
            require(not order or order.member_id == p.pk)
            if not order or at > order.changed:
                Order.objects.update_or_create(
                    reference=data["id"],
                    defaults=dict(
                        member=p,
                        price=price,
                        changed=at,
                        customer=cust,
                        state=state,
                        amount=amount,
                    ),
                )
    Event.objects.get_or_create(
        event=obj["event_id"],
        defaults=dict(kind=kind, state=state, member=p, amount=amount),
    )


def signature_matches(header, body, current, instant):
    # Accept several signatures during rotation, never multiple timestamps.
    if not current or len(header) > 2048:
        return False
    parts = [v.strip() for v in header.split(";")]
    stamps = [v[3:] for v in parts if v.startswith("ts=")]
    signatures = [v[3:] for v in parts if v.startswith("h1=")]
    if (
        len(stamps) != 1
        or not stamps[0].isascii()
        or not stamps[0].isdigit()
        or abs(instant - int(stamps[0])) > 60
    ):
        return False
    keys = [current]
    prior = os.getenv("PADDLE_WEBHOOK_PREVIOUS_SECRET")
    deadline = os.getenv("PADDLE_WEBHOOK_PREVIOUS_UNTIL", "")
    if (
        prior
        and deadline.isascii()
        and deadline.isdigit()
        and len(deadline) <= 12
        and instant < int(deadline) <= instant + 86400
    ):
        keys.append(prior)
    signed = stamps[0].encode() + b":" + body
    return any(
        token.isascii()
        and hmac.compare_digest(
            token, hmac.digest(key.encode(), signed, "sha256").hex()
        )
        for key in keys
        for token in signatures
    )


@csrf_exempt
@transaction.atomic
def webhook(r):
    from django.db import IntegrityError

    if len(r.body) > 1024 * 1024:
        return HttpResponse(status=413)
    key = os.getenv("PADDLE_WEBHOOK_SECRET", "")
    if not key or r.method != "POST":
        return HttpResponse(status=403)
    try:
        if not signature_matches(
            r.headers.get("Paddle-Signature", ""), r.body, key, time.time()
        ):
            return HttpResponse(status=403)
        obj = json.loads(r.body)
        apply_event(obj)
    except Order.DoesNotExist:
        # Ask Paddle to redeliver if the underlying transaction has not arrived yet.
        return HttpResponse(status=503)
    except (
        IntegrityError,
        OverflowError,
        Member.MultipleObjectsReturned,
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


def checkout(request):
    """Only the provider's public sandbox token may reach this isolated page."""
    from django.shortcuts import render
    from django.http import Http404
    import re

    token = os.getenv("PADDLE_CLIENT_TOKEN", "")
    if not enabled() or not re.fullmatch(r"test_[A-Za-z0-9_]+", token):
        raise Http404
    if request.method != "GET" or not re.fullmatch(
        r"txn_[a-z0-9]{26}", request.GET.get("_ptxn", "")
    ):
        return HttpResponse(
            "Open a sandbox checkout link from your subscription page.", status=400
        )
    return render(request, "checkout.html", {"client_token": token})


def reconcile(member):
    """Re-read an already associated subscription after delivery interruption."""
    require(enabled() and member.customer and member.subscription)
    sub = call("subscriptions/" + member.subscription, None, "GET")
    require(sub["id"] == member.subscription and sub["customer_id"] == member.customer)
    payload = dict(
        sub, custom_data=dict(binding=signing.dumps(member.pk, salt="billing"))
    )
    apply_event(
        dict(
            event_id="sync." + sub["id"] + "." + sub["updated_at"],
            event_type="subscription.reconciled",
            occurred_at=sub["updated_at"],
            data=payload,
        )
    )
