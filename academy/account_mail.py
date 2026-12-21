"""Short-lived activation and recovery intents. SMTP runs outside the DB lease transaction."""

from datetime import timedelta
from uuid import uuid4
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.db import connection, transaction
from django.utils.crypto import constant_time_compare, salted_hmac
from django.utils.timezone import now

from .models import AccountMail, Member, Operation, Rate, User

RETRY_SECONDS = (30, 120, 300, 600)
LEASE_SECONDS = 120


def daily_budget(stamp):
    # Count relay attempts across all worker processes, including retries.
    key = "account-mail:" + stamp.date().isoformat()
    reset = stamp.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
    return key, reset


def mail_limit(purpose):
    limit = settings.ACCOUNT_MAIL_DAILY_LIMIT
    # Leave room for password recovery even during a registration spike.
    return limit - limit // 10 if purpose == "verify" else limit


def delivery_available(purpose):
    if not settings.FREE_RELEASE:
        return True
    from .operations import job_health

    stamp = now()
    if not any(
        job["name"] == "account_mail" and job["state"] == "On schedule"
        for job in job_health(stamp)
    ):
        return False
    key, _ = daily_budget(stamp)
    return not Rate.objects.filter(pk=key, count__gte=mail_limit(purpose)).exists()


@transaction.atomic
def reserve_attempt(purpose):
    from django.db.models import F

    key, reset = daily_budget(now())
    Rate.objects.get_or_create(bucket=key, defaults={"expires": reset})
    return Rate.objects.filter(pk=key, count__lt=mail_limit(purpose)).update(
        count=F("count") + 1
    )


def binding(user, purpose):
    # Re-evaluate account state after a delayed retry, including a changed
    # mailbox, login, password, deployment origin or signing secret.
    value = repr(
        (
            purpose,
            settings.ORIGIN,
            user.pk,
            user.email,
            user.username,
            user.password,
            user.last_login,
            user.is_active,
        )
    )
    return salted_hmac("academy.account-mail", value, algorithm="sha256").hexdigest()


def eligible(user, purpose):
    allowed = settings.EVALUATION_USERS
    if (
        not user.email
        or user.username.casefold() != user.email.casefold()
        or user.is_staff
        or user.is_superuser
        or (allowed is not None and user.email.casefold() not in allowed)
    ):
        return False
    if purpose == "verify":
        return (
            not user.is_active
            and Member.objects.filter(
                user=user, awaiting_activation=True, suspended=False
            ).exists()
        )
    return (
        purpose == "reset"
        and user.is_active
        and user.has_usable_password()
        and not Member.objects.filter(user=user, suspended=True).exists()
    )


def deliver(user, purpose):
    token = default_token_generator.make_token(user)
    link = f"{settings.ORIGIN}/{purpose}/#{user.pk}/{token}"
    action = "Confirm your email" if purpose == "verify" else "Reset your password"
    return send_mail(
        action + " · StudyQuire",
        f"{action} by opening this private link within one hour.\n\n{link}\n\n"
        "Do not forward this link. If you did not request it, ignore this email.",
        settings.DEFAULT_FROM_EMAIL,
        [user.email],
        fail_silently=False,
    )


@transaction.atomic
def request_mail(user, purpose):
    if not settings.ACCOUNT_MAIL_QUEUED:
        if eligible(user, purpose) and deliver(user, purpose) != 1:
            raise OSError("Local email delivery failed.")
        return
    user = User.objects.select_for_update().get(pk=user.pk)
    if not eligible(user, purpose):
        return
    stamp = now()
    state = binding(user, purpose)
    pending = (
        AccountMail.objects.select_for_update()
        .filter(user=user, purpose=purpose)
        .first()
    )
    if pending:
        if pending.expires > stamp and constant_time_compare(pending.binding, state):
            return
        pending.delete()
    # Coalesce repeated requests even if the worker already sent the first mail.
    key = salted_hmac("account-mail-cooldown", state, algorithm="sha256").hexdigest()
    expires = stamp + timedelta(seconds=60)
    _, created = Rate.objects.get_or_create(bucket=key, defaults={"expires": expires})
    if not created and not Rate.objects.filter(pk=key, expires__lte=stamp).update(
        expires=expires
    ):
        return
    AccountMail.objects.create(
        user=user,
        purpose=purpose,
        binding=state,
        due=stamp,
        expires=stamp + timedelta(minutes=30),
    )


@transaction.atomic
def claim():
    stamp = now()
    jobs = AccountMail.objects.filter(due__lte=stamp).order_by("due", "id")
    if connection.features.has_select_for_update_skip_locked:
        jobs = jobs.select_for_update(skip_locked=True)
    else:
        jobs = jobs.select_for_update()
    job = jobs.first()
    if not job:
        return None
    job.lease = uuid4()
    job.due = stamp + timedelta(seconds=LEASE_SECONDS)
    job.attempts += 1
    job.save(update_fields=["lease", "due", "attempts"])
    return job


@transaction.atomic
def finish(job, result):
    current = (
        AccountMail.objects.select_for_update()
        .filter(pk=job.pk, lease=job.lease)
        .first()
    )
    if not current:
        return "superseded"
    if result == "retry":
        if current.attempts <= len(RETRY_SECONDS):
            retry_at = now() + timedelta(seconds=RETRY_SECONDS[current.attempts - 1])
            if retry_at < current.expires:
                current.due = retry_at
                current.lease = None
                current.save(update_fields=["due", "lease"])
            else:
                result = "failed"
        else:
            result = "failed"
    if result != "retry":
        current.delete()
    Operation.objects.create(
        code="mail." + result,
        severity="warning" if result in ("failed", "retry", "expired") else "info",
    )
    return result


def deliver_one():
    job = claim()
    if not job:
        return None
    if job.expires <= now():
        return finish(job, "expired")
    if job.attempts > len(RETRY_SECONDS) + 1:
        return finish(job, "failed")
    user = User.objects.filter(pk=job.user_id).first()
    if (
        not user
        or not eligible(user, job.purpose)
        or not constant_time_compare(job.binding, binding(user, job.purpose))
    ):
        return finish(job, "discarded")
    if not AccountMail.objects.filter(
        pk=job.pk, lease=job.lease, due__gt=now()
    ).exists():
        return "superseded"
    if settings.FREE_RELEASE and not reserve_attempt(job.purpose):
        return finish(job, "failed")
    try:
        accepted = deliver(user, job.purpose) == 1
    except Exception:
        # Relay responses can contain credentials, mailboxes and full links.
        accepted = False
    return finish(job, "sent" if accepted else "retry")
