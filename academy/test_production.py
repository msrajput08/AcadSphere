"""Deployment policy and synthetic incident recovery without network access."""

import os
import runpy
import secrets
from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.conf import settings
from django.core.management import call_command, CommandError
from django.db import OperationalError
from django.test import Client, TestCase, SimpleTestCase, override_settings
from django.utils.timezone import now
from django_otp.plugins.otp_totp.models import TOTPDevice

from .models import Maintenance, Operation, User
from .operations import job_health

CHECK = "academy.management.commands.check_services."


def environment(**params):
    values = dict(
        APP_ENV="production",
        ORIGIN="https://course.example.test",
        PGHOST="db",
        SECRET_KEY=secrets.token_urlsafe(64),
    )
    values.update(params)
    with patch.dict(os.environ, values, clear=True):
        return runpy.run_path(str(settings.BASE_DIR / "siteconfig/settings.py"))


class DeploymentSettings(SimpleTestCase):
    def test_malformed_origin_rejected(self):
        for site in (
            "http://site.test",
            "https://site.test:0",
            "https://site.test:90001",
            "https://site.test:",
            "https://site.test:bad",
            "https://site.test/#foo",
            "https://name@site.test",
            "https://site.test\n",
            "https://site.test/abc",
            "https://*.site.test",
        ):
            with self.subTest(site=site), self.assertRaises(ValueError):
                environment(ORIGIN=site)
        valid = environment(ORIGIN="https://course.example.test:8443")
        self.assertEqual(valid["ALLOWED_HOSTS"], ["course.example.test"])
        self.assertTrue(valid["SECURE_SSL_REDIRECT"])
        self.assertNotIn("SECURE_PROXY_SSL_HEADER", valid)
        self.assertFalse(valid["EVALUATION_USERS"])
        self.assertFalse(valid["INDEX"])

    def test_secrets_and_credentials_are_injected_and_checked(self):
        for value in ("", "x" * 96, "django-insecure-" + secrets.token_hex(40)):
            with self.assertRaisesRegex(ValueError, "private random key") as failure:
                environment(SECRET_KEY=value)
            if value:
                self.assertNotIn(value, str(failure.exception))
        with self.assertRaisesRegex(ValueError, "PGHOST"):
            environment(PGHOST="")
        key, relay, database = (secrets.token_hex(40) for _ in range(3))
        actual = environment(SECRET_KEY=key, SMTP_PASSWORD=relay, PGPASSWORD=database)
        self.assertEqual(actual["SECRET_KEY"], key)
        self.assertEqual(actual["EMAIL_HOST_PASSWORD"], relay)
        self.assertEqual(actual["DATABASES"]["default"]["PASSWORD"], database)
        self.assertTrue(actual["EMAIL_USE_TLS"])


@override_settings(INDEX=True)
class WebPolicy(TestCase):
    def test_secure_cookie_rotation_csrf_and_forwarded_https(self):
        config = environment(TLS_PROXY="1")
        names = (
            "SESSION_COOKIE_HTTPONLY",
            "SESSION_COOKIE_SECURE",
            "SESSION_COOKIE_SAMESITE",
            "CSRF_COOKIE_SECURE",
            "CSRF_COOKIE_SAMESITE",
            "CSRF_COOKIE_HTTPONLY",
            "SECURE_PROXY_SSL_HEADER",
            "SECURE_SSL_REDIRECT",
            "SECURE_HSTS_SECONDS",
            "ALLOWED_HOSTS",
        )
        origin = config["ORIGIN"]
        email = "teacher@example.test"
        password = secrets.token_urlsafe(24)
        User.objects.create_user(email, email, password)
        with self.settings(**{name: config[name] for name in names}):
            c = Client(enforce_csrf_checks=True, HTTP_HOST=config["ALLOWED_HOSTS"][0])
            plain = c.get("/")
            self.assertEqual(plain.status_code, 301)
            self.assertEqual(plain["Location"], origin + "/")
            c.defaults["HTTP_X_FORWARDED_PROTO"] = "https"
            first = c.get("/")
            self.assertEqual(first.status_code, 200)
            self.assertEqual(first["Strict-Transport-Security"], "max-age=86400")
            token = first.cookies["csrftoken"].value
            payload = dict(action="login", email=email, password=password)

            def submit(source, csrf):
                return c.post(
                    "/api/auth",
                    payload,
                    content_type="application/json",
                    HTTP_ORIGIN=source,
                    HTTP_X_CSRFTOKEN=csrf,
                )

            self.assertEqual(
                submit("https://other.example.test", token).status_code, 403
            )
            self.assertEqual(submit(origin, "").status_code, 403)
            logged = submit(origin, token)
            self.assertEqual(logged.status_code, 200)
            self.assertNotEqual(logged.cookies["csrftoken"].value, token)
            for name in ("sessionid", "csrftoken"):
                cookie = logged.cookies[name]
                self.assertTrue(cookie["secure"])
                self.assertEqual(cookie["samesite"], "Lax")
                self.assertEqual(cookie["path"], "/")
                self.assertFalse(cookie["domain"])
                self.assertEqual(bool(cookie["httponly"]), name == "sessionid")
            self.assertEqual(submit(origin, token).status_code, 403)
            self.assertEqual(c.get("/workspace/")["Cache-Control"], "private, no-store")

    def assert_private(self, response):
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertEqual(response["X-Robots-Tag"], "noindex, nofollow")
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")
        self.assertIn("camera=()", response["Permissions-Policy"])
        self.assertIn("frame-ancestors 'none'", response["Content-Security-Policy"])

    def test_private_headers_and_csp_on_success_and_early_errors(self):
        self.assertNotIn("X-Robots-Tag", self.client.get("/"))
        for path in (
            "/workspace/",
            "/account/",
            "/classes/",
            "/admin/login/",
            "/?draft=1",
            "/missing/",
        ):
            self.assert_private(self.client.get(path))
        for path in ("/verify/", "/reset/", "/shared/", "/join/", "/api/auth/github/"):
            response = self.client.get(path)
            self.assert_private(response)
            self.assertEqual(response["Referrer-Policy"], "no-referrer")
        for length, status in (("10000000", 413), ("-1", 400), ("bad", 400)):
            res = self.client.get("/api/files", CONTENT_LENGTH=length)
            self.assertEqual(res.status_code, status)
            self.assert_private(res)
        with patch("academy.middleware.take", return_value=False):
            res = self.client.get("/api/files")
            self.assertEqual(res.status_code, 429)
            self.assertEqual(res["Retry-After"], "60")
            self.assert_private(res)

    @patch.dict(os.environ, PADDLE_CLIENT_TOKEN="test_mock")
    @patch("academy.billing.enabled", return_value=True)
    def test_checkout_csp_is_scoped_to_valid_sandbox_page(self, _enabled):
        for path in ("/", "/workspace/", "/billing/checkout/?_ptxn=bad"):
            policy = self.client.get(path)["Content-Security-Policy"]
            self.assertNotIn("paddle.com", policy)
            self.assertIn("script-src 'self';", policy)
            self.assertIn("form-action 'self'", policy)
            self.assertIn("object-src 'none'", policy)
        good = self.client.get("/billing/checkout/?_ptxn=txn_" + "a" * 26)
        self.assertEqual(good.status_code, 200)
        self.assert_private(good)
        self.assertEqual(good["Referrer-Policy"], "no-referrer")
        policy = good["Content-Security-Policy"]
        self.assertIn("script-src 'self' https://cdn.paddle.com;", policy)
        self.assertIn("frame-src https://*.paddle.com;", policy)
        self.assertNotIn("'unsafe-eval'", policy)


@override_settings(APP_ENV="production", ACCOUNT_MAIL_QUEUED=True, INDEX=True)
class Availability(TestCase):
    def heartbeat(self):
        for job in job_health(now()):
            Maintenance.objects.update_or_create(
                job=job["name"], defaults={"finished": now(), "failed": False}
            )

    def test_readiness_and_recovery_without_failed_poll_feedback(self):
        self.assertEqual(self.client.get("/ready/").status_code, 503)
        self.heartbeat()
        with self.assertNumQueries(1):
            reply = self.client.get("/ready/")
        self.assertEqual(reply.json(), {"ready": True})
        self.assertEqual(reply.status_code, 200)
        self.assertEqual(reply["Cache-Control"], "private, no-store")
        self.assertIn("noindex", reply["X-Robots-Tag"])
        self.assertEqual(self.client.head("/ready/").content, b"")
        self.assertEqual(self.client.post("/ready/").status_code, 405)
        for name in ("retention", "monitor", "archive", "services", "account_mail"):
            with self.subTest(job=name):
                job = Maintenance.objects.filter(job=name)
                job.update(finished=now() - timedelta(days=2))
                self.assertEqual(self.client.get("/ready/").status_code, 503)
                job.update(finished=now(), failed=True)
                response = self.client.get("/ready/")
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json(), {"ready": False})
                self.assertEqual(self.client.get("/health/").status_code, 200)
                job.update(failed=False)
                self.assertEqual(self.client.get("/ready/").status_code, 200)
        self.assertFalse(Operation.objects.exists())

    def test_database_outage_is_generic_and_recoverable(self):
        self.heartbeat()
        with patch(
            "academy.operations.Maintenance.objects.in_bulk",
            side_effect=OperationalError("private-db"),
        ):
            response = self.client.get("/ready/")
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json(), {"ready": False})
        with patch(
            "academy.views.connection.cursor",
            side_effect=OperationalError("private-db"),
        ):
            response = self.client.get("/health/")
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json(), {"application": "unavailable"})
        self.assertEqual(self.client.get("/ready/").status_code, 200)
        self.assertFalse(Operation.objects.exists())

    @override_settings(APP_ENV="staging")
    def test_staging_requires_worker_only(self):
        self.assertEqual(self.client.get("/ready/").status_code, 503)
        Maintenance.objects.create(job="account_mail", finished=now())
        self.assertEqual(self.client.get("/ready/").status_code, 200)

    @patch(CHECK + "conversion_ready", return_value=True)
    @patch(CHECK + "deployment_config", return_value=True)
    def test_confirmed_staff_required_for_strict_checks(self, _config, _converter):
        self.heartbeat()
        user = User.objects.create_user(
            "operator", is_staff=True, password=secrets.token_urlsafe(24)
        )
        device = TOTPDevice.objects.create(user=user, confirmed=False)

        def check():
            call_command("check_services", strict=True, stdout=StringIO())

        with self.assertRaisesRegex(CommandError, "confirmed MFA"):
            check()
        device.confirmed = True
        device.save()
        check()
        user.is_active = False
        user.save()
        with self.assertRaisesRegex(CommandError, "confirmed MFA"):
            check()
