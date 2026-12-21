from django.contrib.auth import login, logout, authenticate, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator as tokens
from django.conf import settings
from .account_mail import delivery_available, request_mail
from django.core.validators import validate_email
from django.contrib.sessions.models import Session
from django.utils.timezone import now
from .models import *
from django.core.exceptions import PermissionDenied
from django.db import transaction
import hashlib


def require(ok, msg="Invalid request"):
    if not ok:
        raise ValueError(msg)


def field(d, k, n=200):
    v = d.get(k)
    require(
        isinstance(v, str) and 0 < len(v.strip()) <= n,
        f"Enter {k} (up to {n} characters).",
    )
    return v.strip()


def profile(u):
    if not u.is_authenticated:
        return None
    from .allowances import licensed, direct

    p, _ = Member.objects.get_or_create(user=u)
    return dict(
        benefit=licensed(p),
        formatting=p.formatting,
        id=u.pk,
        email=u.email,
        name=u.first_name,
        role=p.role,
        plan=direct(p),
        state=p.state,
        staff=u.is_staff,
    )


def check_evaluator(email):
    if settings.EVALUATION_USERS is not None:
        require(
            email.casefold() in settings.EVALUATION_USERS,
            "Private evaluation. Use an approved test account.",
        )


def registration_profile(d):
    require(d.get("adult") is True, "You must be at least 18 and accept the terms.")
    require(
        d.get("role") in ("teacher", "student", "researcher"),
        "Choose a workspace role.",
    )
    return field(d, "name", 90), d["role"]


def end_sessions(user, keep=None):
    devices = Device.objects.filter(user=user)
    if keep:
        devices = devices.exclude(key=keep)
    Session.objects.filter(pk__in=devices.values("key")).delete()
    devices.delete()
    if not keep:
        AccountMail.objects.filter(user=user).delete()


def sign_in(r, u):
    check_evaluator(u.email)
    require(u.is_active and not u.is_staff and not u.is_superuser)
    login(r, u)
    if not r.session.session_key:
        r.session.cycle_key()
    Device.objects.update_or_create(
        user=u,
        key=r.session.session_key,
        defaults={"agent": r.headers.get("User-Agent", "")[:150]},
    )


@transaction.atomic
def auth(r, d):
    op = d.get("action")
    u = r.user
    pw = d.get("password", "")
    if op in ("github", "link_github", "unlink_github"):
        from .social import begin

        return begin(r, op, pw)
    if op == "logout":
        if u.is_authenticated:
            Device.objects.filter(user=u, key=r.session.session_key).delete()
        logout(r)
        return {}
    if op == "verify" or op == "reset":
        uid = str(d.get("uid", ""))
        require(
            uid.isascii() and uid.isdecimal() and len(uid) <= 18, "Request a new link."
        )
        u = User.objects.select_for_update().get(id=int(uid))
        require(not u.is_staff and not u.is_superuser)
        check_evaluator(u.email)
        require(not Member.objects.filter(user=u, suspended=True).exists())
        token = d.get("token")
        require(
            isinstance(token, str)
            and len(token) <= 128
            and tokens.check_token(u, token),
            "Link expired or already used.",
        )
        require(isinstance(pw, str) and len(pw) <= 1024, "Enter a valid password.")
        if op == "reset":
            require(u.is_active)
            validate_password(pw, u)
            if Member.objects.filter(user=u, github_id__isnull=False).update(
                github_id=None
            ):
                Operation.objects.create(code="github.reset", actor=u)
            u.set_password(pw)
            end_sessions(u)
            if r.user.is_authenticated and r.user.pk == u.pk:
                logout(r)
        else:
            require(not u.is_active and u.member.awaiting_activation)
            if settings.FREE_RELEASE:
                # Only the mailbox owner chooses identity, role and password.
                u.first_name, u.member.role = registration_profile(d)
            u.member.awaiting_activation = False
            validate_password(pw, u)
            u.member.save(update_fields=["awaiting_activation", "role"])
            u.set_password(pw)
            u.is_active = True
        u.save()
        AccountMail.objects.filter(user=u).delete()
        if op == "verify" and settings.FREE_RELEASE and not r.user.is_authenticated:
            sign_in(r, u)
            return {"signedIn": True}
        return {"message": "You can now sign in."}
    if op in ("register", "login", "forgot", "resend"):
        email = field(d, "email", 150).lower()
        validate_email(email)
        check_evaluator(email)
        if op == "login":
            u = authenticate(r, username=email, password=pw)
            require(
                u is not None and not u.is_staff and not u.is_superuser,
                "Check your credentials and confirm your email first.",
            )
            sign_in(r, u)
            return profile(u)
        if op == "register":
            require(
                settings.ACCOUNT_ACCESS != "members", "New registrations are paused."
            )
            require(
                d.get("adult") is True, "You must be at least 18 and accept the terms."
            )
        require(
            delivery_available("reset" if op == "forgot" else "verify"),
            "Email delivery is temporarily unavailable. Try again later or contact support.",
        )
        u = User.objects.filter(username=email).first()
        if op == "register":
            name, role = (
                ("", "student") if settings.FREE_RELEASE else registration_profile(d)
            )
            if not u:
                pending = User(
                    username=email, email=email, is_active=False, first_name=name
                )
                if settings.FREE_RELEASE:
                    pending.set_unusable_password()
                else:
                    validate_password(pw, pending)
                    pending.set_password(pw)
                u, created = User.objects.get_or_create(
                    username=email,
                    defaults=dict(
                        email=email,
                        is_active=False,
                        first_name=name,
                        password=pending.password,
                    ),
                )
                if created:
                    Member.objects.create(user=u, role=role, awaiting_activation=True)
        if (
            u
            and not u.is_staff
            and not u.is_superuser
            and u.is_active == (op == "forgot")
            and (
                u.is_active
                or Member.objects.filter(user=u, awaiting_activation=True).exists()
            )
        ):
            path = "reset" if u.is_active else "verify"
            request_mail(u, path)
        return {
            "message": "If eligible, check your email for a link valid for one hour."
        }
    if not u.is_authenticated:
        raise PermissionDenied
    if op == "profile":
        require(d["role"] in ["teacher", "student", "researcher"])
        u.first_name = field(d, "name", 90)
        u.save(update_fields=["first_name"])
        u.member.role = d["role"]
        u.member.save(update_fields=["role"])
    elif op == "sessions":
        return {
            "github": bool(u.member.github_id),
            "items": [
                dict(
                    id=x.pk,
                    agent=x.agent,
                    created=x.created,
                    current=x.key == r.session.session_key,
                )
                for x in Device.objects.filter(
                    user=u,
                    key__in=Session.objects.filter(expire_date__gt=now()).values(
                        "session_key"
                    ),
                )
            ],
        }
    elif op == "revoke":
        device = Device.objects.get(pk=d["id"], user=u)
        Session.objects.filter(pk=device.key).delete()
        device.delete()
    elif op in ("password", "delete", "revoke_others"):
        # Serialize password changes with resets and check against the latest hash.
        u = User.objects.select_for_update().get(pk=u.pk)
        require(u.check_password(pw), "Current password required.")
        if op == "revoke_others":
            require(bool(r.session.session_key))
            end_sessions(u, keep=r.session.session_key)
            return {}
        if op == "password":
            validate_password(d["new"], u)
            u.set_password(d["new"])
            u.save(update_fields=["password"])
            update_session_auth_hash(r, u)
            end_sessions(u)
            Device.objects.create(
                user=u,
                key=r.session.session_key,
                agent=r.headers.get("User-Agent", "")[:150],
            )
        else:
            require(
                u.member.state in ["free", "canceled"],
                "Cancel your subscription before deletion.",
            )
            require(
                not u.course_set.filter(students__isnull=False).exists(),
                "Remove class memberships before deleting a teaching account.",
            )
            require(
                not Seat.objects.filter(institution__user=u).exclude(user=u).exists(),
                "Resolve team memberships before deleting an owner account.",
            )
            Session.objects.filter(pk__in=u.device_set.values("key")).delete()
            Ticket.objects.filter(email=u.email).delete()
            u.delete()
            logout(r)
            return {}
    elif op == "export":
        return dict(
            profile=profile(u),
            github_id=u.member.github_id,
            seats=list(u.seat_set.values("institution__name", "role", "created")),
            orders=list(
                u.member.order_set.values(
                    "reference", "changed", "amount", "state", "refunded"
                )
            ),
            formatting=u.member.formatting,
            folders=list(u.workspacefolder_set.values()),
            files=list(
                u.file_set.values(
                    *[f.attname for f in File._meta.fields if f.name != "link"]
                )
            ),
            versions=list(Revision.objects.filter(file__user=u).values()),
            comments=list(u.comment_set.values()),
            classes=list(u.course_set.values("id", "name", "subject", "created")),
            joined=list(u.courses.values("id", "name")),
            assignments=list(Task.objects.filter(course__user=u).values()),
            submissions=list(u.submission_set.values()),
            events=list(u.member.event_set.values()),
            tickets=list(
                Ticket.objects.filter(email=u.email).values(
                    "topic", "details", "created", "resolved", "resolved_at", "abuse"
                )
            ),
        )
    else:
        raise ValueError()
    return profile(u)
