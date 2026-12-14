"""Recover missed events from a dedicated Paddle sandbox, without replaying payments."""

import re
import json
from urllib.parse import urlencode
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.dateparse import parse_datetime
from django.utils.timezone import is_aware
from academy.accounts import require
from academy.billing import enabled, apply_event, call
from academy.models import Event, Operation

TYPES = {
    "subscription.created",
    "subscription.activated",
    "subscription.trialing",
    "subscription.updated",
    "subscription.paused",
    "subscription.resumed",
    "subscription.past_due",
    "subscription.canceled",
    "transaction.created",
    "transaction.updated",
    "transaction.completed",
    "transaction.payment_failed",
    "transaction.past_due",
    "transaction.canceled",
    "adjustment.created",
    "adjustment.updated",
}


def fetch_events():
    # Fetch the whole bounded window before writing. Never follow returned URLs.
    query = dict(per_page=50, order_by="id[ASC]", event_type=",".join(sorted(TYPES)))
    records = {}
    remaining = 8 * 1024**2
    for _ in range(20):
        page = call("events?" + urlencode(query), None, "GET", envelope=True)
        items = page["data"]
        remaining -= len(json.dumps(items))
        require(remaining >= 0)
        more = page["meta"]["pagination"]["has_more"]
        require(isinstance(more, bool) and isinstance(items, list) and len(items) <= 50)
        for event in items:
            eid = event["event_id"]
            require(
                re.fullmatch("evt_[a-z0-9]{26}", eid) and event["event_type"] in TYPES
            )
            stamp = parse_datetime(event["occurred_at"])
            require(stamp and is_aware(stamp))
            require(eid not in records)
            records[eid] = (stamp, event)
        if not more:
            return records
        require(items)
        query["after"] = items[-1]["event_id"]
    raise CommandError(
        "Sandbox history exceeds the 1,000 event review window. No changes made."
    )


class Command(BaseCommand):
    help = "Check the dedicated sandbox event stream. Add --apply to persist a successful replay."

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true")

    def handle(self, *args, apply=False, **options):
        try:
            require(enabled())
            records = fetch_events()
        except CommandError:
            raise
        except Exception:
            raise CommandError(
                "Sandbox event retrieval failed. Check permissions, configuration and response format. No changes made."
            ) from None
        try:
            # Resolve adjustments after orders even if delivery was out of order.
            # apply_event independently compares the state timestamps on each entity.
            with transaction.atomic():
                known = set(
                    Event.objects.filter(event__in=records).values_list(
                        "event", flat=True
                    )
                )
                missing = [pair for key, pair in records.items() if key not in known]
                missing.sort(
                    key=lambda pair: (
                        pair[1]["event_type"].startswith("adjustment."),
                        pair[0],
                        pair[1]["event_id"],
                    )
                )
                for _, event in missing:
                    apply_event(event)
                added = Event.objects.filter(event__in=records).count() - len(known)
                if not apply:
                    transaction.set_rollback(True)
                elif added:
                    Operation.objects.create(code="billing.reconciled")
        except Exception:
            raise CommandError(
                "Sandbox replay failed. Check customer bindings, prices and order history. All changes rolled back."
            ) from None
        self.stdout.write(
            f"Sandbox events {len(records)}, existing {len(known)}, {'recorded' if apply else 'would record'} {added}."
        )
