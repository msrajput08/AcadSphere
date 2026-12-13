from django.conf import settings
from django.http import JsonResponse
from django.core.cache import cache
from time import time


class Policy:
    def __init__(self, get_response):
        self.next = get_response

    def __call__(self, r):
        if r.path.startswith("/api/") and r.path != "/api/webhook":
            limits = {"auth": 15, "contact": 5, "convert": 30, "doi": 20, "chem": 50}
            op = r.path.split("/")[2]
            k = f"{r.META.get('REMOTE_ADDR')}:{int(time()/60)}:{op}"
            cache.add(k, 0, 90)
            if cache.incr(k) > limits.get(op, 150):
                return JsonResponse(
                    {"error": "Please wait a minute before trying again."}, status=429
                )
            if int(r.META.get("CONTENT_LENGTH") or 0) > 7 * 1024**2:
                return JsonResponse({"error": "File too large."}, status=413)
        x = self.next(r)
        x["Cache-Control"] = "private, no-store"
        x["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if (
            not settings.INDEX
            or r.path.startswith(
                (
                    "/api/",
                    "/admin/",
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
        if not r.path.startswith("/admin/"):
            x["Content-Security-Policy"] = (
                "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; form-action 'self'; connect-src 'self'"
            )
        return x
