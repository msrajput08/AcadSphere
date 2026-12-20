from django.conf import settings
from django.http import JsonResponse
from django.utils.timezone import now
from datetime import timedelta
from django.db.models import F
from django.db import transaction
from django.utils.crypto import salted_hmac
from .models import Rate, Operation


@transaction.atomic
def take(op, identity, limit):
    key = salted_hmac(
        "quota", f"{op}/{identity}/{int(time()/60)}", algorithm="sha256"
    ).hexdigest()
    b, _ = Rate.objects.get_or_create(
        bucket=key, defaults={"expires": now() + timedelta(seconds=120)}
    )
    if Rate.objects.filter(bucket=key, count__lt=limit).update(count=F("count") + 1):
        return True
    if Rate.objects.filter(bucket=key, count=limit).update(count=F("count") + 1):
        Operation.objects.create(code="limit." + op[:40], severity="warning")
    return False


from time import time


class Policy:
    def __init__(self, get_response):
        self.next = get_response

    def process_view(self, request, view, args, kwargs):
        # Authentication middleware has run. Terminate existing non-staff
        # sessions as soon as a test account leaves the approved list.
        if settings.EVALUATION_USERS is None or request.path == "/api/webhook":
            return
        user = request.user
        if (
            user.is_authenticated
            and not user.is_staff
            and user.email.casefold() not in settings.EVALUATION_USERS
        ):
            from django.contrib.auth import logout

            logout(request)
            if request.path.startswith("/api/"):
                return JsonResponse(
                    {"error": "This evaluation session has ended."}, status=403
                )

    def dispatch(self, r):
        if (r.path.startswith("/api/") and r.path != "/api/webhook") or (
            r.path == "/admin/login/" and r.method == "POST"
        ):
            limits = {
                "auth": 15,
                "login": 10,
                "contact": 5,
                "convert": 30,
                "doi": 20,
                "chem": 50,
                "sync": 320,
            }
            op = r.path.split("/")[2]
            if op not in (*limits, "classes", "billing", "teams", "visit", "files"):
                op = "other"
            ip = r.META.get("REMOTE_ADDR", "")
            import ipaddress, os

            trusted = os.getenv("TRUSTED_PROXY_IPS", "").split(",")
            if ip and ip in trusted and "HTTP_X_REAL_IP" in r.META:
                try:
                    ip = str(ipaddress.ip_address(r.META["HTTP_X_REAL_IP"]))
                except ValueError:
                    return JsonResponse({"error": "Invalid proxy header."}, status=400)
            uid = r.session.get("_auth_user_id") if hasattr(r, "session") else None
            identity = (
                "user" + str(uid) if uid and op not in ("login", "auth") else "ip" + ip
            )
            r.quota_identity = identity
            if not take(op, identity, limits.get(op, 150)):
                return JsonResponse(
                    {"error": "Please wait a minute before trying again."},
                    status=429,
                    headers={"Retry-After": "60"},
                )
            length = str(r.META.get("CONTENT_LENGTH") or 0)
            if not length.isascii() or not length.isdecimal() or len(length) > 20:
                return JsonResponse({"error": "Invalid content length."}, status=400)
            if int(length) > 7 * 1024**2:
                return JsonResponse({"error": "File too large."}, status=413)
        return self.next(r)

    def __call__(self, r):
        # Apply the same response policy to errors returned by our own guards.
        x = self.dispatch(r)
        if (
            (r.path == "/api/auth" and x.status_code == 400)
            or (x.status_code >= 500 and r.path not in ("/ready/", "/health/"))
            or (r.path.startswith("/api/") and x.status_code in (401, 403))
        ):
            import logging

            endpoint = (
                r.path.split("/")[2][:24] if r.path.startswith("/api/") else "web"
            )
            if endpoint not in (
                "auth",
                "teams",
                "classes",
                "billing",
                "webhook",
                "files",
                "sync",
                "convert",
                "chem",
                "doi",
            ):
                endpoint = "other"
            logging.getLogger("django.security.study").warning(
                "Request rejected %s %s", endpoint, x.status_code
            )
            try:
                Operation.objects.create(
                    code=f"{endpoint}.{x.status_code}", severity="warning"
                )
            except Exception:
                logging.getLogger("django.security.study").error(
                    "Audit database unavailable"
                )
        x["Cache-Control"] = "private, no-store"
        x["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if (
            not settings.INDEX
            or x.status_code >= 400
            or r.path in ("/health/", "/ready/")
            or r.path.startswith(
                (
                    "/api/",
                    "/admin/",
                    "/teams/",
                    "/workspace/",
                    "/account/",
                    "/classes/",
                    "/shared/",
                    "/join/",
                    "/reset/",
                    "/verify/",
                    "/billing/",
                )
            )
            or r.GET
        ):
            x["X-Robots-Tag"] = "noindex, nofollow"
        x["Content-Security-Policy"] = (
            "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; form-action 'self'; connect-src 'self'"
        )
        if r.path.startswith(
            (
                "/reset/",
                "/verify/",
                "/shared/",
                "/join/",
                "/api/auth/github/",
                "/billing/checkout/",
            )
        ):
            x["Referrer-Policy"] = "no-referrer"
        if r.path == "/billing/checkout/" and x.status_code == 200:
            x["Content-Security-Policy"] = (
                "default-src 'self'; form-action 'self'; script-src 'self' https://cdn.paddle.com; frame-src https://*.paddle.com; connect-src 'self' https://*.paddle.com; img-src 'self' data: https://*.paddle.com; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"
            )
        return x
