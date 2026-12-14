"""Use the local synthetic classroom only, without a payment provider."""

from browser import *
from subprocess import check_output
import sys

python = os.getenv("DJANGO_PYTHON", sys.executable)
role, address, password = (
    check_output([python, "manage.py", "sample_class"], text=True)
    .splitlines()[0]
    .split()
)


def set_plan(plan, state):
    code = """from academy.models import Member
from django.conf import settings
import os
assert settings.DEBUG
assert Member.objects.filter(user__email=os.environ["FIXTURE_ADDRESS"]).update(plan=os.environ["FIXTURE_PLAN"],state=os.environ["FIXTURE_STATE"])==1"""
    check_output(
        [python, "manage.py", "shell", "-c", code],
        env={
            **os.environ,
            "FIXTURE_ADDRESS": address,
            "FIXTURE_PLAN": plan,
            "FIXTURE_STATE": state,
        },
    )


with sync_playwright() as w:
    browser = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = browser.new_page(viewport={"width": 1366, "height": 900})
    setup(p)
    go(p, "/pricing/")
    assert p.locator(".plans section").count() == 4
    assert "Account styles" in p.inner_text(".plans")
    shot(p, "plan-comparison")
    go(p, "/account/")
    p.fill("[name=email]", address)
    p.fill("[name=password]", password)
    p.click("#auth button")
    p.wait_for_url("**/workspace/")

    def open_styles():
        go(p, "/tools/academic-report-maker/?new=1")
        p.click("#layoutBtn")

    try:
        set_plan("student", "active")
        open_styles()
        p.fill("[name=saveName]", "Seminar")
        p.select_option("[name=paper]", "Letter")
        p.check("[name=syncProfile]")
        p.fill("[name=margin]", "23")
        p.click("#layout button")
        p.locator("dialog").wait_for(state="hidden")
        p.evaluate("localStorage.clear()")
        open_styles()
        p.select_option("[name=profileName]", label="Account · Seminar")
        assert p.input_value("[name=margin]") == "23"
        assert p.input_value("[name=paper]") == "Letter"
        shot(p, "academic-format-profiles")
    finally:
        set_plan("free", "canceled")
    open_styles()
    assert p.locator("[name=syncProfile]").count() == 0
    p.select_option("[name=profileName]", label="Account · Seminar")
    p.check("[name=removeProfile]")
    p.click("#layout button")
    p.locator("dialog").wait_for(state="hidden")
    open_styles()
    assert "Account · Seminar" not in p.inner_text("dialog")
    assert not errors, errors
    print("PASS cross-session account styles and post-downgrade deletion")
    browser.close()
