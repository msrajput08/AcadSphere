"""Run against an isolated local test DB, with synthetic coursework only."""

import sys, hmac, struct
from subprocess import run
from browser import *

fixture = """
from django.conf import settings
from django.contrib.auth.models import User, Permission
from django.db import transaction
from academy.models import Ticket,CatalogRevision
from django_otp.plugins.otp_totp.models import TOTPDevice
import os
if not (settings.DEBUG and settings.ORIGIN=="http://127.0.0.1:8000" and settings.EMAIL_BACKEND.endswith("filebased.EmailBackend")):
    raise RuntimeError("Local test database required")
addr=os.environ["TEST_ADDRESS"]
if os.environ["FIXTURE_MODE"]=="setup":
    with transaction.atomic():
        staff=User.objects.create_user(addr,addr,os.environ["TEST_PASSWORD"],is_staff=True)
        TOTPDevice.objects.create(user=staff,name="Fixture",key=os.environ["TEST_OTP"],confirmed=True)
        staff.user_permissions.add(*Permission.objects.filter(content_type__app_label="academy",codename__in=["view_member","view_file","view_visit","view_ticket","change_ticket","view_event"]))
elif os.environ["FIXTURE_MODE"]=="grant_health":
    staff=User.objects.get(username=addr,is_superuser=False,is_staff=True)
    staff.user_permissions.add(*Permission.objects.filter(content_type__app_label="academy",codename__in=["view_operation","add_catalogrevision","view_catalogrevision"]))
else:
    CatalogRevision.objects.filter(author__username=addr,state="pending").delete()
    Ticket.objects.filter(email=addr).delete()
    User.objects.filter(username=addr,is_superuser=False,is_staff=True).delete()
"""

address = "staff-" + secrets.token_hex(10) + "@example.test"
password = secrets.token_urlsafe(24)
seed = secrets.token_hex(20)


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
            "TEST_OTP": seed,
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
        p.locator("input[type=submit]").first.click()
        p.wait_for_selector("#id_otp_token")
        assert not p.locator("#user-tools").count()
        p.fill("#id_password", password)
        digest = hmac.digest(
            bytes.fromhex(seed), struct.pack(">Q", int(time.time() / 30)), "sha1"
        )
        slot = digest[-1] & 15
        token = (int.from_bytes(digest[slot : slot + 4], "big") & 0x7FFFFFFF) % 1000000
        p.fill("#id_otp_token", f"{token:06}")
        p.locator("input[type=submit]").first.click()
        p.wait_for_selector("#user-tools")
        assert "Open requests" in p.inner_text("#operations")
        assert "Service checks" not in p.inner_text("#operations")
        shot(p, "staff-overview")
        p.set_viewport_size({"width": 390, "height": 844})
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        shot(p, "staff-overview-mobile")
        p.set_viewport_size({"width": 1366, "height": 900})
        p.get_by_role("link", name=re.compile("Open requests")).click()
        p.wait_for_url("**/ticket/")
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
        prepare("grant_health")
        p.goto(base + "/admin/")
        for text in ("Service checks", "Alert checks", "Retention", "No run recorded"):
            assert text in p.inner_text("#operations"), text
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        shot(p, "staff-health-mobile")
        print("PASS permission-scoped service checks and missed job visibility")
        p.goto(base + "/admin/academy/catalogrevision/add/")
        p.select_option("#id_path", "/templates/research-paper/")
        p.fill(
            "#id_description",
            "Structure an experimental paper around research questions, measurement uncertainty and reproducible results.",
        )
        p.fill(
            "#id_guidance",
            "Explain your experimental design before listing observations.",
        )
        p.fill(
            "#id_headings",
            "Abstract\nResearch question\nMeasurement uncertainty\nAnalysis\nReferences",
        )
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.set_viewport_size({"width": 1366, "height": 960})
        shot(p, "course-material")
        p.click("[name=_save]")
        p.wait_for_url("**/catalogrevision/")
        assert "Pending" in p.inner_text("#result_list")
        assert not p.locator("option[value=approve]").count()
        go(p, "/templates/research-paper/?new=1")
        assert "Measurement uncertainty" not in p.inner_text(".tiptap")
        print("PASS mobile lesson authoring, pending status and private outline")
        assert not errors, errors
        print(
            "PASS guest support request, scoped staff sign-in, five admin views, resolution and mobile width"
        )
finally:
    prepare("cleanup")
