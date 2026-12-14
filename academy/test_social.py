"""Local provider contract. No client credentials or access to GitHub required."""

from base64 import urlsafe_b64encode
from datetime import timedelta
import hashlib
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qs

from django.contrib.auth.tokens import default_token_generator
from django.contrib.auth.models import User
from django.test import TestCase, Client, override_settings
from django.utils.timezone import now

from .models import Device, Member, SignInAttempt
from .social import request_json

pw = "a synthetic passphrase 3838"
path = "/api/auth/github/"


@override_settings(
    SOCIAL_GITHUB_ID="fake-id",
    SOCIAL_GITHUB_SECRET="fixture-only",
    ORIGIN="https://example.test",
)
class LinkedAccounts(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user("reader", "reader@example.test", pw)
        Member.objects.create(user=cls.user)

    def post(self, action, **kwargs):
        return self.client.post(
            "/api/auth", {"action": action, **kwargs}, content_type="application/json"
        )

    def begin(self, action="github"):
        response = self.post(action, password=pw)
        self.assertEqual(response.status_code, 200, response.content)
        url = urlsplit(response.json()["url"])
        self.assertEqual(url.netloc, "github.com")
        params = parse_qs(url.query, keep_blank_values=True)
        self.assertEqual(params["redirect_uri"], ["https://example.test" + path])
        self.assertEqual(params["scope"], [""])
        self.assertEqual(params["code_challenge_method"], ["S256"])
        self.assertNotIn("fixture-only", response.content.decode())
        self.challenge = params["code_challenge"][0]
        return {"state": params["state"][0], "code": "synthetic"}

    @patch("academy.social.request_json")
    def test_flow(self, provider):
        provider.side_effect = [
            {"access_token": "fixture-token", "scope": ""},
            {"id": 72, "type": "User", "login": "reader"},
        ] * 2
        self.client.force_login(self.user)
        fields = self.begin("link_github")
        resp = self.client.get(path, fields)
        self.assertEqual(resp.url, "/account/#linked")
        self.assertEqual(resp["Referrer-Policy"], "no-referrer")
        self.assertIn("noindex", resp["X-Robots-Tag"])
        self.assertEqual(Member.objects.get().github_id, 72)
        exchange = provider.call_args_list[0].args
        self.assertEqual(exchange[:2], ("github.com", "/login/oauth/access_token"))
        verifier = exchange[2]["code_verifier"]
        self.assertEqual(
            self.challenge,
            urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
            .decode()
            .rstrip("="),
        )
        provider.assert_called_with("api.github.com", "/user", bearer="fixture-token")
        self.assertNotIn("fixture-token", str(dict(self.client.session)))
        self.assertEqual(self.client.get(path, fields).url, "/account/#github-error")
        self.assertEqual(provider.call_count, 2)
        self.post("logout")
        fields = self.begin()
        oldkey = self.client.session.session_key
        self.assertEqual(self.client.get(path, fields).url, "/account/#signed-in")
        self.assertNotEqual(oldkey, self.client.session.session_key)
        self.assertTrue(
            Device.objects.filter(
                user=self.user, key=self.client.session.session_key
            ).exists()
        )
        self.assertEqual(self.post("export").json()["github_id"], 72)
        self.assertEqual(self.post("unlink_github", password="wrong").status_code, 400)
        second = Client()
        second.cookies = self.client.cookies.copy()
        self.client = Client()
        self.client.force_login(self.user)
        with self.settings(SOCIAL_GITHUB_ID=""):
            self.assertEqual(self.post("unlink_github", password=pw).status_code, 200)
        self.assertNotIn("_auth_user_id", second.session)
        self.assertIsNone(Member.objects.get().github_id)

    @patch("academy.social.request_json")
    def test_session_binding_expiry_denial_and_duplicate_parameters(self, provider):
        fields = self.begin()
        self.assertEqual(Client().get(path, fields).url, "/account/#github-error")
        for invalid in (dict(state="wrong"), dict(state=[fields["state"]] * 2)):
            self.assertEqual(
                self.client.get(path, {**fields, **invalid}).url,
                "/account/#github-error",
            )
        SignInAttempt.objects.update(expires=now() - timedelta(seconds=1))
        self.assertEqual(self.client.get(path, fields).url, "/account/#github-error")
        for invalid in (dict(error="denied"), dict(code=["a", "b"]), dict(code="")):
            self.assertEqual(
                self.client.get(path, {**self.begin(), **invalid}).url,
                "/account/#github-error",
            )
        provider.assert_not_called()

    @patch("academy.social.identity", return_value=72)
    def test_restrictions(self, identity):
        # Same address grants no access without an explicit link.
        self.assertEqual(
            self.client.get(path, self.begin()).url, "/account/#github-error"
        )
        self.assertNotIn("_auth_user_id", self.client.session)
        Member.objects.update(github_id=72)
        for attrs in (
            dict(is_staff=True),
            dict(is_superuser=True),
            dict(is_active=False),
        ):
            User.objects.filter(pk=self.user.pk).update(**attrs)
            self.assertEqual(
                self.client.get(path, self.begin()).url, "/account/#github-error"
            )
            self.assertNotIn("_auth_user_id", self.client.session)
            User.objects.filter(pk=self.user.pk).update(
                is_staff=False, is_superuser=False, is_active=True
            )
        Member.objects.update(awaiting_activation=True)
        self.assertEqual(
            self.client.get(path, self.begin()).url, "/account/#github-error"
        )
        other = User.objects.create_user("other", password=pw)
        Member.objects.create(user=other)
        self.client.force_login(other)
        self.assertEqual(self.post("github").status_code, 400)
        self.assertEqual(self.post("link_github", password="wrong").status_code, 400)
        self.assertEqual(
            self.client.get(path, self.begin("link_github")).url,
            "/account/#github-error",
        )
        self.assertIsNone(Member.objects.get(user=other).github_id)

    def test_disabled_reset_and_csrf(self):
        with self.settings(SOCIAL_GITHUB_SECRET=""):
            self.assertEqual(self.post("github").status_code, 400)
            self.assertFalse(self.client.get("/account/").context["data"]["github"])
        self.assertEqual(
            Client(enforce_csrf_checks=True)
            .post("/api/auth", dict(action="github"), content_type="application/json")
            .status_code,
            403,
        )
        Member.objects.update(github_id=72)
        self.assertEqual(
            self.post(
                "reset",
                uid=self.user.pk,
                token=default_token_generator.make_token(self.user),
                password="fresh and unique sample 789",
            ).status_code,
            200,
        )
        self.assertIsNone(Member.objects.get().github_id)

    @patch("academy.social.request_json")
    def test_provider_errors(self, provider):
        for replies in (
            [TimeoutError()],
            [{"error": "denied"}],
            [{"access_token": "x", "scope": "repo"}],
            [{"access_token": "x"}, {"type": "User", "id": True}],
            [{"access_token": "x"}, {"type": "Bot", "id": 72}],
        ):
            provider.side_effect = replies
            self.assertEqual(
                self.client.get(path, self.begin()).url, "/account/#github-error"
            )
            self.assertNotIn("_auth_user_id", self.client.session)

    @patch("academy.social.http.client.HTTPSConnection")
    def test_fixed_destinations_and_response_limits(self, https):
        connection = https.return_value
        response = connection.getresponse.return_value
        for status, data in (
            (302, b"{}"),
            (200, b"a" * 65537),
            (200, b"[]"),
            (200, b""),
        ):
            response.status = status
            response.read.return_value = data
            with self.assertRaises(ValueError):
                request_json("api.github.com", "/user", bearer="token")
        self.assertEqual(https.call_count, 4)
        self.assertEqual(connection.close.call_count, 4)
