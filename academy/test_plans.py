from django.http import JsonResponse
from django.test import TestCase
from django.core import signing
from django.utils.timezone import now
from datetime import timedelta
from unittest.mock import patch
import os
from .models import User, Member, Institution, Seat
from .billing import billing, apply_event, storage, prices, PLANS
from .allowances import licensed, budget
from .workspace import courses


class Allowances(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("sunil")
        self.m = Member.objects.create(user=self.owner)
        self.person = User.objects.create_user("reader")
        self.r = Member.objects.create(user=self.person, role="teacher")
        self.catalog = {
            "PADDLE_" + p.upper() + "_" + c.upper(): "pri_" + p + c
            for p in ("student", "teacher", "institution")
            for c in ("monthly", "annual")
        }
        env = patch.dict(
            os.environ,
            **self.catalog,
            PADDLE_CLIENT_TOKEN="test_only",
            PADDLE_WEBHOOK_SECRET="fixture",
            PADDLE_SANDBOX_KEY="fixture"
        )
        env.start()
        self.addCleanup(env.stop)
        self.start = now()

    def event(self, n, price="pri_institutionannual", state="active", **fields):
        data = dict(
            custom_data=dict(binding=signing.dumps(self.m.pk, salt="billing")),
            id="sub_class",
            customer_id="ctm_class",
            status=state,
            items=[dict(price=dict(id=price))],
        )
        data.update(fields)
        apply_event(
            dict(
                event_id="evt_" + str(n),
                event_type="subscription.updated",
                occurred_at=(self.start + timedelta(seconds=n)).isoformat(),
                data=data,
            )
        )
        self.m.refresh_from_db()

    def test_cycles_and_scheduled_change(self):
        for n, (price, (plan, cycle)) in enumerate(prices().items()):
            self.event(n, price)
            self.assertEqual((self.m.plan, self.m.cycle), (plan, cycle))
        self.assertEqual(len(prices()), 6)
        self.event(
            7,
            scheduled_change=dict(action="pause", effective_at=self.start.isoformat()),
        )
        self.event(7, state="canceled")
        self.assertEqual(
            billing(self.owner, dict(action="history"))["scheduled"], "pause"
        )
        with patch("academy.billing.call") as api:
            with self.assertRaises(ValueError):
                billing(
                    self.owner, dict(action="checkout", plan="teacher", cycle="monthly")
                )
            api.assert_not_called()
        self.event(8, state="paused")
        self.assertEqual(storage(self.m), 20)
        self.event(9, next_billed_at=self.start.isoformat())
        self.assertEqual(self.m.next_bill, self.start)
        self.assertEqual(self.m.scheduled, "")
        self.event(10, state="past_due")
        self.assertEqual(self.m.plan, "free")
        with self.assertRaises(ValueError):
            self.event(
                11, items=[dict(price=dict(id="pri_studentmonthly"), quantity=2)]
            )
        with patch.dict(os.environ, PADDLE_STORAGE_PRICE="pri_teacherannual"):
            with self.assertRaises(ValueError):
                prices()

    def test_revocable_institution_limits(self):
        org = Institution.objects.create(user=self.owner, name="Lab", mark="T")
        seat = Seat.objects.create(user=self.person, institution=org, role="student")
        self.event(1)
        self.assertEqual(licensed(self.r), "student")
        seat.role = "educator"
        seat.save()
        self.assertEqual(storage(self.r), 500)
        for i in range(2):
            courses(self.person, dict(action="create", name=str(i), subject="Math"))
        self.event(2, state="past_due")
        self.assertEqual(licensed(self.r), "free")
        with self.assertRaises(ValueError):
            courses(self.person, dict(action="create", name="3", subject="Math"))
        self.assertEqual(self.person.course_set.count(), 2)
        self.event(3)
        self.assertEqual(licensed(self.r), "teacher")
        seat.delete()
        self.assertEqual(storage(self.r), 20)

    def test_cannot_spoof_usage_and_midnight_reset(self):
        self.client.force_login(self.person)
        with patch.dict(PLANS["free"], conversions=1), patch(
            "academy.views.worker", return_value=JsonResponse({})
        ) as dispatch:

            def post():
                return self.client.post(
                    "/api/convert",
                    dict(plan="institution", action="import"),
                    content_type="application/json",
                )

            self.assertEqual(post().status_code, 200)
            self.assertEqual(post().status_code, 429)
            self.assertEqual(dispatch.call_count, 1)
            self.assertEqual(
                billing(self.person, dict(action="history"))["usage"]["used"], 1
            )
            with patch(
                "academy.allowances.now", return_value=now() + timedelta(days=1)
            ):
                self.assertEqual(post().status_code, 200)
            self.assertEqual(budget("user" + str(self.owner.pk), "free")["used"], 0)

    def test_cloud_profiles_restricted_owner_only_and_removable_after_expiry(self):
        from .workspace import files

        payload = dict(
            action="format_save",
            name="Thesis",
            size=12,
            spacing=2,
            font="Georgia",
            paper="Letter",
            margin=25,
        )
        with self.assertRaises(ValueError):
            files(self.owner, payload)
        self.event(1, price="pri_studentannual")
        profile = files(self.owner, payload)["formatting"]["Thesis"]
        self.assertEqual(profile["paper"], "Letter")
        for style in ("apa", "mla", "chicago", "ieee", "harvard1", "vancouver"):
            saved = files(self.owner, dict(payload, citationStyle=style))
            self.assertEqual(saved["formatting"]["Thesis"]["citationStyle"], style)
        with self.assertRaises(ValueError):
            files(self.owner, dict(payload, citationStyle="unknown"))
        landscape = files(self.owner, dict(payload, paper="Letter Landscape"))["formatting"]["Thesis"]
        self.assertEqual(landscape["paper"], "Letter Landscape")
        with self.assertRaises(ValueError):
            files(self.owner, dict(payload, paper="Unsupported"))
        self.assertEqual(self.r.formatting, {})
        with self.assertRaises(ValueError):
            files(self.owner, dict(payload, margin=200))
        with self.assertRaises(ValueError):
            files(self.person, dict(payload, action="format_remove"))
        self.event(2, state="canceled")
        with self.assertRaises(ValueError):
            files(self.owner, payload)
        self.assertEqual(
            files(self.owner, dict(payload, action="format_remove"))["formatting"], {}
        )

    def test_change_quote_cannot_mutate_entitlement(self):
        self.event(1)
        offer = dict(action="preview", plan="teacher", cycle="monthly")
        result = dict(
            next_transaction=dict(
                details=dict(totals=dict(grand_total="450", currency_code="USD"))
            ),
            immediate_transaction=None,
            recurring_transaction_details=dict(
                totals=dict(total="990", currency_code="USD")
            ),
        )
        with patch("academy.billing.call", return_value=result) as provider:
            quote = billing(self.owner, offer)
            self.assertEqual(quote["next"]["total"], "450")
            self.assertIsNone(quote["now"])
            self.assertEqual(quote["recurring"]["total"], "990")
            self.assertEqual(
                provider.call_args.args[0], "subscriptions/sub_class/preview"
            )
            self.m.refresh_from_db()
            self.assertEqual(self.m.plan, "institution")
            with self.assertRaises(ValueError):
                billing(self.person, offer)
            self.assertEqual(provider.call_count, 1)
