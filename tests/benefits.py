"""Use the local synthetic classroom only, without a payment provider."""

from browser import *
from subprocess import check_output
import sys

python = os.getenv("DJANGO_PYTHON", sys.executable)
accounts = check_output([python, "manage.py", "sample_class"], text=True).splitlines()
role, address, password = accounts[0].split()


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
        p.select_option("[name=citationStyle]", "ieee")
        p.select_option("[name=paper]", "Letter")
        p.check("[name=syncProfile]")
        p.fill("[name=margin]", "23")
        p.click("#layout button")
        p.locator("dialog").wait_for(state="hidden")
        p.evaluate("localStorage.clear()")
        open_styles()
        p.select_option("[name=profileName]", label="Account · Seminar")
        assert p.input_value("[name=margin]") == "23"
        assert p.input_value("[name=citationStyle]") == "ieee"
        assert p.input_value("[name=paper]") == "Letter"
        shot(p, "academic-format-profiles")
        p.keyboard.press("Escape")
        p.locator(".tiptap").evaluate(
            """el=>el.editor.commands.setContent('<h2>Results</h2><p>Thermal measurements</p><table><tr><th>Trial</th><th>Temperature</th></tr><tr><td>1</td><td>301 K</td></tr></table>')"""
        )
        p.click("#export")
        shot(p, "research-bundle")
        with p.expect_download() as download:
            p.click("[data-export=zip]")
        path = out / "research-example.zip"
        download.value.save_as(path)
        with zipfile.ZipFile(path) as study:
            assert b"Thermal measurements" in study.read("report.md")
            assert json.loads(study.read("tables.json"))[0]["rows"][1][1] == "301 K"
        print("PASS entitled Word, Markdown, reference and data bundle")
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
    go(p, "/workspace/")
    p.wait_for_selector('.labgrid a[href="/tools/academic-report-maker/"]')
    p.click("#items [data-edit]")
    p.fill("#organize [name=tags]", "seminar dynamics")
    p.check("[name=favorite]")
    p.click("#organize button")
    p.wait_for_selector("#items button:has-text('★')")
    p.reload()
    p.select_option("#filterFiles", label="Favorites")
    assert p.locator("#items a").count() == 1
    path = p.locator("#items a").get_attribute("href")
    p.keyboard.press("Control+k")
    p.fill("dialog input", "dynamics seminar")
    p.wait_for_selector("#results a")
    assert p.locator("#results a").get_attribute("href") == path
    p.keyboard.press("Escape")
    p.evaluate(
        """localStorage.setItem("recent"+JSON.parse(document.querySelector("#context").textContent).user.id, "bad history")"""
    )
    p.reload()
    p.wait_for_selector("#items button:has-text('★')")
    assert p.locator('.labgrid a[href="/tools/"]').count() == 1
    p.click("#items [data-edit]")
    p.uncheck("[name=favorite]")
    p.click("#organize button")
    p.wait_for_selector("#items button:text-is('Organize')")
    p.select_option("#filterFiles", label="Favorites")
    assert p.locator("#items a").count() == 0
    print(
        "PASS scoped recent tools, malformed history recovery, favorite persistence and tag search"
    )
    assert not errors, errors
    print("PASS cross-session account styles and post-downgrade deletion")
    p.close()
    role, address, password = accounts[1].split()
    assert role == "student"
    p = browser.new_page(viewport={"width": 390, "height": 844})
    setup(p)
    go(p, "/account/")
    p.fill("[name=email]", address)
    p.fill("[name=password]", password)
    p.click("#auth button")
    p.wait_for_url("**/workspace/")
    p.wait_for_selector("#calendar")
    assert p.locator("#myProgress").count() == 0
    try:
        set_plan("student", "active")
        p.reload()
        p.click("#myProgress")
        p.click("#studyRows summary")
        assert "Attempt 1" in p.inner_text("#studyRows")
        assert "Revision requested" in p.inner_text("#studyRows")
        assert p.locator("#studyRows progress").count() == 0
        p.select_option("#studyFilter", "graded")
        assert p.locator("#studyExport").is_disabled()
        p.select_option("#studyFilter", "revision")
        with p.expect_download() as export_csv:
            p.click("#studyExport")
        data = export_csv.value.path().read_text()
        assert (
            "Revision requested" in data
            and "Sample feedback" not in data
            and address not in data
        )
        p.click("#studyRows summary")
        p.locator("#myProgress").scroll_into_view_if_needed()
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.locator(".learning").screenshot(path=out / "my-progress.png")
        p.click("#myProgress")
        assert p.locator("#studyRows").count() == 0
        # Exercise a resubmission through the real service using the two disposable users.
        fixture = """from academy.models import User
from academy.workspace import courses
from django.conf import settings
import os
assert settings.DEBUG
learner=User.objects.get(email=os.environ['FIXTURE_ADDRESS'])
task=learner.courses.get().task_set.get()
submission=courses(learner,dict(action="submit",task=task.id,file=learner.file_set.get().id))
courses(task.course.user,dict(action="grade",id=submission["id"],scores=[6,3],feedback="Trial complete"))
"""
        check_output(
            [python, "manage.py", "shell", "-c", fixture],
            env={**os.environ, "FIXTURE_ADDRESS": address},
        )
        p.click("#myProgress")
        p.click("#studyRows summary")
        assert p.locator("#studyRows progress").get_attribute("value") == "90"
        assert p.locator("#studyRows li").count() == 2
        assert "Model and units" in p.inner_text("#studyRows")
        assert p.locator("#progressDetails > p").evaluate(
            "el=>el.getBoundingClientRect().width>250"
        )
        p.locator(".learning").screenshot(path=out / "my-marks.png")
        p.evaluate(Path("node_modules/axe-core/axe.min.js").read_text() + "\n;void 0;")
        for width in (390, 768, 1366):
            p.set_viewport_size(dict(width=width, height=900))
            for _ in range(2):
                assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
                problems = p.evaluate(
                    """async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>[v.id,v.nodes.slice(0,3).map(n=>n.target)])"""
                )
                assert not problems, problems
                p.click("#theme")
                p.wait_for_timeout(180)
        print(
            "PASS grade after revision, criterion marks and six personal progress accessibility scans"
        )

        assert not errors, errors
        print(
            "PASS phone progress, revision without draft scores, status filter and private CSV"
        )
    finally:
        set_plan("free", "canceled")
    browser.close()
