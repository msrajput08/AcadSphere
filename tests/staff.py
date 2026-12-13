"""Run against an isolated local test DB, with synthetic coursework only."""

import sys
from subprocess import run
from browser import *

fixture = """
from django.conf import settings
from django.contrib.auth.models import User, Permission
from django.db import transaction
from academy.models import Ticket
import os
if not (settings.DEBUG and settings.ORIGIN=="http://127.0.0.1:8000" and settings.EMAIL_BACKEND.endswith("filebased.EmailBackend")):
    raise RuntimeError("Local test database required")
addr=os.environ["TEST_ADDRESS"]
if os.environ["FIXTURE_MODE"]=="setup":
    with transaction.atomic():
        staff=User.objects.create_user(addr,addr,os.environ["TEST_PASSWORD"],is_staff=True)
        staff.user_permissions.add(*Permission.objects.filter(content_type__app_label="academy",codename__in=["view_member","view_file","view_visit","view_ticket","change_ticket","view_event"]))
else:
    Ticket.objects.filter(email=addr).delete()
    User.objects.filter(username=addr,is_superuser=False,is_staff=True).delete()
"""

address = "staff-" + secrets.token_hex(10) + "@example.test"
password = secrets.token_urlsafe(24)


def prepare(mode):
    run(
        [
            os.getenv("DJANGO_PYTHON", sys.executable),
            "manage.py",
            "shell",
            "-c",
            fixture,
        ],
        env={
            **os.environ,
            "TEST_ADDRESS": address,
            "TEST_PASSWORD": password,
            "FIXTURE_MODE": mode,
        },
        check=True,
    )


prepare("setup")
try:
    with sync_playwright() as w:
        b = w.chromium.launch(
            executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
        )
        p = b.new_page(viewport={"width": 1366, "height": 900})
        setup(p)
        go(p, "/contact/")
        topic = "Sample export guidance " + secrets.token_hex(4)
        p.fill("[name=email]", address)
        p.fill("[name=topic]", topic)
        p.fill("[name=details]", "Which columns appear in the CSV export?")
        p.click("#contact button")
        p.locator("#contact").wait_for(state="detached")
        response = p.goto(base + "/admin/")
        assert response.headers["referrer-policy"] == "same-origin"
        p.fill("#id_username", address)
        p.fill("#id_password", password)
        p.click("input[type=submit]")
        p.wait_for_selector("#user-tools")
        for section in ["member", "file", "event", "visit", "ticket"]:
            response = p.goto(base + "/admin/academy/" + section + "/")
            assert response.status == 200 and p.locator("#changelist").count(), section
            assert not p.locator("#login-form").count()
            assert not p.locator("#content-main .addlink").count()
        row = p.locator("#result_list tbody tr").filter(has_text=topic)
        row.locator("th a").click()
        p.check("#id_resolved")
        p.click("[name=_save]")
        p.wait_for_url("**/ticket/")
        assert row.locator('.field-resolved img[alt="True"]').count()
        p.set_viewport_size({"width": 390, "height": 844})
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert not errors, errors
        print(
            "PASS guest support request, scoped staff sign-in, five admin views, resolution and mobile width"
        )
finally:
    prepare("cleanup")
