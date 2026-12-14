"""Synthetic stream fixtures. Never contact an account or create a real charge."""

from io import StringIO, BytesIO
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qs
from django.test import TestCase
from django.core import signing
from django.core.management import call_command, CommandError
from .billing import call, storage, PLANS, RejectRedirect
from .models import Member, User, Event, Operation, Order
import os


def page(items, more=False):
    return {
        "data": items,
        "meta": {
            "pagination": {
                "next": "https://example.invalid/do-not-follow",
                "has_more": more,
            }
        },
    }


class Reconciliation(TestCase):
    def setUp(self):
        config = patch.dict(
            os.environ,
            PADDLE_SANDBOX_KEY="fixture",
            PADDLE_CLIENT_TOKEN="test_fixture",
            PADDLE_WEBHOOK_SECRET="fixture",
            PADDLE_STUDENT_MONTHLY="pri_student",
            PADDLE_STORAGE_PRICE="pri_space",
        )
        config.start()
        self.addCleanup(config.stop)
        self.member = Member.objects.create(user=User.objects.create_user("learner"))
        self.binding = signing.dumps(self.member.pk, salt="billing")

    def event(self, n, kind="subscription.created", **changes):
        data = dict(
            customer_id="ctm_private",
            custom_data=dict(binding=self.binding),
            status="active",
            id="sub_one",
            items=[dict(price=dict(id="pri_student"))],
        )
        data.update(changes)
        return dict(
            event_id=f"evt_{n:026}",
            event_type=kind,
            occurred_at=f"2026-12-12T13:00:{n:02}Z",
            data=data,
        )

    def replay(self, pages, apply=True):
        out = StringIO()
        with patch(
            "academy.management.commands.reconcile_billing.call", side_effect=pages
        ) as request:
            call_command("reconcile_billing", apply=apply, stdout=out)
            for c in request.call_args_list:
                self.assertEqual(urlsplit(c.args[0]).path, "events")
                self.assertEqual(c.args[1:], (None, "GET"))
            if len(pages) > 1:
                params = parse_qs(urlsplit(request.call_args_list[1].args[0]).query)
                self.assertEqual(params["after"], [pages[0]["data"][-1]["event_id"]])
        self.assertNotIn("ctm_private", out.getvalue())
        self.member.refresh_from_db()
        return out.getvalue()

    def test_missed_activation_renewal_failure_recovery_and_storage_refund(self):
        activation = self.event(1)
        order = self.event(
            2,
            "transaction.completed",
            status="completed",
            id="txn_purchase",
            items=[dict(price=dict(id="pri_space"))],
        )
        refund = self.event(
            3,
            "adjustment.updated",
            action="refund",
            transaction_id="txn_purchase",
            status="approved",
            type="full",
        )
        pages = [page([activation, order], True), page([refund])]
        self.assertIn("would record 3", self.replay(pages, False))
        self.assertEqual(self.member.plan, "free")
        self.assertFalse(Event.objects.exists() or Order.objects.exists())
        self.assertIn("recorded 3", self.replay(pages))
        self.assertEqual(self.member.plan, "student")
        self.assertEqual(Order.objects.get().refunded, "approved")
        self.assertEqual(storage(self.member), PLANS["student"]["storage"])
        self.assertIn("recorded 0", self.replay(pages))
        self.assertEqual(Operation.objects.filter(code="billing.reconciled").count(), 1)
        self.replay([page([self.event(4, "subscription.past_due", status="past_due")])])
        self.assertEqual(self.member.plan, "free")
        self.replay(
            [
                page(
                    [
                        self.event(5, "subscription.activated"),
                        self.event(
                            6,
                            "subscription.updated",
                            next_billed_at="2027-01-12T00:00:00Z",
                        ),
                    ]
                )
            ]
        )
        self.assertEqual(self.member.plan, "student")
        self.assertEqual(self.member.next_bill.year, 2027)
        self.replay([page([self.event(7, "subscription.canceled", status="canceled")])])
        self.assertEqual(self.member.plan, "free")

    def test_outage_circular_pages_customer_swap_and_missing_order_roll_back(self):
        first = self.event(1)
        order = self.event(2, "transaction.completed", id="txn_one", status="completed")
        adjustment = self.event(
            3,
            "adjustment.created",
            transaction_id="txn_one",
            customer_id="ctm_other",
            status="approved",
            type="full",
            action="refund",
        )
        for series in [
            [page([first], True), TimeoutError("sensitive")],
            [page([first], True), page([first])],
            [page([first, self.event(2, customer_id="ctm_other")])],
            [page([first, order, adjustment])],
            [page([first, adjustment])],
            [page([], True)],
            [page([dict(first, event_id="not-a-cursor")])],
        ]:
            with self.assertRaises(CommandError) as err:
                self.replay(series)
            self.assertNotIn("sensitive", str(err.exception))
            self.member.refresh_from_db()
            self.assertEqual(self.member.plan, "free")
            self.assertFalse(Event.objects.exists() or Order.objects.exists())

    def test_sandbox_transport_fixed_host_and_size_bound(self):
        with patch("academy.billing.urllib.request.build_opener") as build:
            build.return_value.open.return_value = BytesIO(b'{"data":{"status":"ok"}}')
            self.assertEqual(call("events", None, "GET"), {"status": "ok"})
            build.assert_called_once_with(RejectRedirect)
            req = build.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url, "https://sandbox-api.paddle.com/events")
            self.assertIsNone(
                RejectRedirect().redirect_request(
                    req, None, 302, None, None, "https://example.invalid"
                )
            )
            build.return_value.open.return_value = BytesIO(b" " * (4 * 1024**2 + 1))
            with self.assertRaises(ValueError):
                call("events", None, "GET")
