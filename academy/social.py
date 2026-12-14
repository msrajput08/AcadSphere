"""Optional identity link for verified non-staff members. No sign-up or email matching."""

from base64 import urlsafe_b64encode
from datetime import timedelta
import hashlib
import http.client
import json
import re
import secrets
from urllib.parse import urlencode

from django.conf import settings
from django.contrib.sessions.models import Session
from django.db import IntegrityError, transaction
from django.http import HttpResponseRedirect
from django.utils.crypto import salted_hmac
from django.utils.timezone import now
from django.views.decorators.http import require_GET

from .accounts import require, sign_in
from .models import Member, Operation, SignInAttempt


def enabled():
    return bool(settings.SOCIAL_GITHUB_ID and settings.SOCIAL_GITHUB_SECRET)


def redirect_uri():
    return settings.ORIGIN + "/api/auth/github/"


def digest(state, key):
    return salted_hmac("github/oauth", f"{state}/{key}", algorithm="sha256").hexdigest()


def begin(r, action, password):
    user = r.user
    link = action != "github"
    require(user.is_authenticated == link, "Check whether you are signed in.")
    if link:
        require(not user.is_staff and not user.is_superuser and user.is_active)
        require(
            isinstance(password, str) and user.check_password(password),
            "Current password required.",
        )
        member = Member.objects.select_for_update().get(
            user=user, awaiting_activation=False
        )
        if action == "unlink_github":
            require(member.github_id is not None)
            member.github_id = None
            member.save(update_fields=["github_id"])
            Session.objects.filter(pk__in=user.device_set.values("key")).exclude(
                pk=r.session.session_key
            ).delete()
            r.session.pop("github", None)
            Operation.objects.create(code="github.unlink", actor=user)
            return {}
        require(member.github_id is None, "Disconnect your previous account first.")
    require(enabled(), "GitHub sign-in is unavailable.")
    if not r.session.session_key:
        r.session.create()
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    key = digest(state, r.session.session_key)
    SignInAttempt.objects.create(digest=key, expires=now() + timedelta(minutes=5))
    r.session["github"] = [key, verifier, user.pk]
    challenge = (
        urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        .decode()
        .rstrip("=")
    )
    return {
        "url": "https://github.com/login/oauth/authorize?"
        + urlencode(
            dict(
                client_id=settings.SOCIAL_GITHUB_ID,
                redirect_uri=redirect_uri(),
                state=state,
                code_challenge=challenge,
                code_challenge_method="S256",
                prompt="select_account",
                allow_signup="false",
                scope="",
            )
        )
    }


def request_json(host, path, data=None, bearer=None):
    # Fixed HTTPS peers only. Never forward a token or client secret on redirects.
    conn = http.client.HTTPSConnection(host, timeout=6)
    headers = {"Accept": "application/json", "User-Agent": "StudyQuire-account"}
    if bearer:
        headers["Authorization"] = "Bearer " + bearer
    if data:
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    try:
        conn.request(
            "POST" if data else "GET",
            path,
            body=urlencode(data) if data else None,
            headers=headers,
        )
        res = conn.getresponse()
        require(res.status == 200)
        data = res.read(65537)
        require(len(data) <= 65536)
        obj = json.loads(data)
        require(isinstance(obj, dict))
        return obj
    finally:
        conn.close()


def identity(code, verifier):
    tokens = request_json(
        "github.com",
        "/login/oauth/access_token",
        dict(
            client_id=settings.SOCIAL_GITHUB_ID,
            client_secret=settings.SOCIAL_GITHUB_SECRET,
            redirect_uri=redirect_uri(),
            code=code,
            code_verifier=verifier,
        ),
    )
    token = tokens.get("access_token")
    require(
        not tokens.get("scope")
        and isinstance(token, str)
        and re.fullmatch(r"[a-zA-Z0-9._~-]{1,1024}", token)
    )
    person = request_json("api.github.com", "/user", bearer=token)
    uid = person.get("id")
    require(type(uid) is int and 0 < uid < 2**63 and person.get("type") == "User")
    return uid


@transaction.atomic
def complete(r, account, github_id):
    members = (
        Member.objects.select_related("user")
        .select_for_update()
        .filter(
            awaiting_activation=False,
            user__is_active=True,
            user__is_staff=False,
            user__is_superuser=False,
        )
    )
    if account is not None:
        member = members.get(user_id=account, github_id=None)
        require(member.user.get_session_auth_hash() == r.user.get_session_auth_hash())
        member.github_id = github_id
        member.save(update_fields=["github_id"])
        Operation.objects.create(code="github.link", actor=member.user)
        return "/account/#linked"
    member = members.get(github_id=github_id)
    sign_in(r, member.user)
    Operation.objects.create(code="github.signin", actor=member.user)
    return "/account/#signed-in"


@require_GET
def callback(r):
    target = "/account/#github-error"
    try:
        require(enabled() and "github" in r.session)
        key, verifier, account = r.session["github"]
        require(account == r.user.pk and r.session.session_key)
        require(
            len(r.GET.getlist("state")) == 1
            and secrets.compare_digest(
                key, digest(r.GET["state"], r.session.session_key)
            )
        )
        # One request wins across replicas even when callback requests overlap.
        require(
            SignInAttempt.objects.filter(digest=key, expires__gt=now()).delete()[0] == 1
        )
        r.session.pop("github", None)
        require("error" not in r.GET and len(r.GET.getlist("code")) == 1)
        code = r.GET["code"]
        require(0 < len(code) <= 512)
        target = complete(r, account, identity(code, verifier))
    except (
        ValueError,
        OSError,
        http.client.HTTPException,
        IntegrityError,
        Member.DoesNotExist,
        OverflowError,
        RecursionError,
    ):
        Operation.objects.create(code="github.failed", severity="warning")
    response = HttpResponseRedirect(target)
    response["Referrer-Policy"] = "no-referrer"
    return response
