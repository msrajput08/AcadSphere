"""Run against a fresh local migrated DB and file email backend only."""

from playwright.sync_api import sync_playwright
from pathlib import Path
from datetime import date, timedelta
import os, re, time, json, secrets, uuid, tempfile, zipfile, email, email.policy

base = "http://127.0.0.1:8000"
out = Path(os.getenv("QA_DIR", "qa-output"))
out.mkdir(exist_ok=True)
errors = []


def setup(page):
    page.set_default_timeout(8000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "response",
        lambda r: errors.append([r.status, r.url]) if r.status >= 400 else None,
    )


def go(p, path):
    p.goto(base + path)
    if p.locator("#app").count():
        p.wait_for_selector('#app[data-state][aria-busy="false"]', state="attached")
        assert p.locator("#app").get_attribute("data-state") == "ready", (
            path,
            p.inner_text("#app")[:160],
        )
    p.locator(".loading").wait_for(state="hidden")
    p.wait_for_selector("main")
    p.evaluate("document.fonts.ready")


def shot(p, name):
    p.wait_for_timeout(250)
    p.screenshot(path=out / (name + ".png"))


def register(browser, role, check_devices=False):
    p = browser.new_page(viewport={"width": 1366, "height": 960})
    setup(p)
    addr = uuid.uuid4().hex[:10] + "@example.test"
    pw = secrets.token_urlsafe(18)
    go(p, "/account/")
    p.click("#other")
    p.fill("[name=name]", {"teacher": "Alex", "student": "Sam"}[role])
    p.select_option("[name=role]", role)
    p.fill("[name=email]", addr)
    p.fill("[name=password]", pw)
    p.check("[name=adult]")
    p.click("#auth button")
    p.wait_for_selector("#message:has-text('email')")
    mail = max(Path("outbox").glob("*.log"), key=lambda x: x.stat().st_mtime)
    msg = email.message_from_bytes(mail.read_bytes(), policy=email.policy.default)
    assert msg["to"] == addr
    link = re.search(r"/verify/#[\w/-]+", msg.get_content())[0]
    go(p, link)
    p.fill("#confirm [name=password]", pw)
    p.click("#confirm button")
    p.wait_for_url("**/account/")
    p.fill("[name=email]", addr)
    p.fill("[name=password]", pw)
    p.click("#auth button")
    p.wait_for_url("**/workspace/")
    p.wait_for_selector("#items")
    if check_devices:
        second = browser.new_page(viewport={"width": 390, "height": 844})
        setup(second)
        go(second, "/account/")
        second.fill("[name=email]", addr)
        second.fill("[name=password]", pw)
        second.click("#auth button")
        second.wait_for_url("**/workspace/")
        go(second, "/account/")
        second.click("#revokeOthers")
        second.fill("#revokeConfirm [name=password]", pw)
        second.click("#revokeConfirm button")
        second.wait_for_selector("#message:has-text('Other devices signed out')")
        assert second.locator("[data-revoke]").count() == 0
        assert "This session" in second.inner_text("#app")
        go(p, "/account/")
        p.wait_for_selector("#auth [name=email]")
        p.close()
        go(second, "/workspace/")
        second.wait_for_selector("#items")
        return second
    return p


def export(p, ext):
    p.click("#export")
    with p.expect_download() as d:
        p.click("[data-export=" + ext + "]")
    path = out / ("coursework." + ext)
    d.value.save_as(path)
    return path


def service_status(browser):
    p = browser.new_page(viewport={"width": 360, "height": 780})
    p.set_default_timeout(8000)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.route("**/ready/", lambda route: route.fulfill(status=503, body="internal detail"))
    go(p, "/status/")
    p.wait_for_selector("#checkTitle:has-text('delayed')")
    assert p.inner_text("#siteCheck") == "Available"
    assert p.inner_text("#jobCheck") == "Delayed"
    assert "internal detail" not in p.inner_text("#app")
    assert "download a copy" in p.inner_text("#checkAdvice")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    p.unroute("**/ready/")
    p.route("**/health/", lambda route: route.abort())
    p.click("#checkAgain")
    p.wait_for_selector("#siteCheck:has-text('Unknown')")
    assert "confirm service status" in p.inner_text("#checkTitle")
    p.unroute("**/health/")
    p.click("#checkAgain")
    p.wait_for_selector("#checkTitle:has-text('passed')")
    assert p.inner_text("#jobCheck") == p.inner_text("#siteCheck") == "Available"
    assert p.inner_text("#checkedAt").startswith("Checked at ")
    p.close()
    print("PASS live service status, degraded worker, lost network and recovery")


def draft_profiles(p):
    for name, style in [
        ("IEEE", "ieee"),
        ("APA", "apa"),
        ("MLA", "mla"),
        ("Vancouver", "vancouver"),
        ("Harvard", "harvard1"),
        ("Chicago author-date", "chicago"),
    ]:
        p.click("#layoutBtn")
        p.select_option("[name=profileName]", label=name + " draft")
        assert p.input_value("[name=citationStyle]") == style
        assert p.input_value("[name=size]") == ("10" if style == "ieee" else "12")
        if style == "ieee":
            p.fill("[name=saveName]", "Lab submission")
        p.click("#layout button.primary")
        p.locator("dialog").wait_for(state="hidden")
        p.click("#cite")
        assert p.input_value("[name=style]") == style
        assert "Newton" in p.inner_text("#bib")
        p.keyboard.press("Escape")
        assert "Newton" in p.inner_text(".tiptap [data-academic=bibliography]")
        if style == "ieee":
            assert "[1]" in p.inner_text(".tiptap [data-academic=citation]")
        if style == "apa":
            assert "Newton" in p.inner_text(".tiptap [data-academic=citation]")
    p.click("#layoutBtn")
    p.select_option("[name=profileName]", label="Custom · Lab submission")
    assert p.input_value("[name=citationStyle]") == "ieee"
    p.keyboard.press("Escape")
    print("PASS six draft profiles, linked citations and reusable style")


def share_template(teacher, student):
    go(teacher, "/templates/worksheet/?new=1")
    teacher.click("#templateGuide")
    teacher.fill("[name=entry1]", "Explain the pattern in your own words.")
    teacher.click("#sectionDraft button.primary")
    teacher.click("#copyDoc")
    teacher.select_option("#promptForm [name=kind]", "template")
    teacher.fill("#promptForm [name=title]", "Private reusable worksheet")
    teacher.click("#promptForm button.primary")
    teacher.wait_for_selector("#message:has-text('Saved in your workspace')")
    go(teacher, "/workspace/")
    teacher.locator("#items a").filter(
        has_text="Private reusable worksheet"
    ).first.click()
    teacher.wait_for_selector("#publishTemplate")
    teacher.click("#publishTemplate")
    teacher.wait_for_selector("#templatePreview:has-text('Explain the pattern')")
    teacher.fill("#promptForm [name=title]", "Class worksheet")
    teacher.click("#promptForm button.primary")
    teacher.wait_for_selector("#templateLink")
    link = teacher.input_value("#templateLink").removeprefix(base)
    assert link.startswith("/shared/#")
    go(student, link)
    assert student.locator(".tiptap").get_attribute("contenteditable") == "false"
    assert student.inner_text("#copyDoc") == "Use template"
    student.click("#copyDoc")
    student.fill("#promptForm [name=title]", "My independent answer")
    student.click("#promptForm button.primary")
    student.wait_for_url("**/tools/academic-report-maker/?file=*")
    student.wait_for_selector(".tiptap:has-text('Explain the pattern')")
    private = student.url.removeprefix(base)
    student.locator(".tiptap").press("Control+End")
    student.keyboard.type("A private response")
    student.click("#save")
    student.wait_for_selector("#saved:has-text('Saved')")
    teacher.click("#manageTemplate")
    teacher.wait_for_selector(".tiptap:has-text('Explain the pattern')")
    assert "A private response" not in teacher.inner_text(".tiptap")
    teacher.click("#Share2")
    teacher.select_option("[name=access]", "private")
    teacher.click("#shareForm button")
    teacher.wait_for_selector("#linkResult:has-text('Private')")
    teacher.click("#X")
    go(student, private)
    assert "A private response" in student.inner_text(".tiptap")
    print("PASS classroom template, independent draft and revocation")


def flows(b):
    service_status(b)
    teacher = register(b, "teacher")
    student = register(b, "student")
    print("PASS local email activation, login, workspace")
    go(teacher, "/tools/academic-rubric-calculator/")
    teacher.fill("[name=levels]", "0–3 Developing · 4–7 Sound · 8–10 Strong")
    teacher.fill("[name=concept]", "Projectile motion")
    teacher.check("[name=validateLevels]")
    teacher.fill("[name=points]", "7")
    assert teacher.inner_text(".level")=="Sound"
    teacher.click("#save")
    teacher.wait_for_url("**/?file=*")
    go(teacher, "/classes/")
    teacher.click("#create")
    teacher.fill("[name=name]", "Mechanics • Lab 2")
    teacher.fill("[name=subject]", "Physics")
    teacher.click("#createForm button")
    teacher.click("[data-invite]")
    invite = teacher.input_value("dialog input").removeprefix(base)
    teacher.click("#X")
    go(student, invite)
    student.click("#join")
    student.wait_for_url("**/classes/")
    student.wait_for_selector("#groups h2")
    go(teacher, "/templates/lab-manual/?new=1")
    teacher.fill("#title", "Launch conditions")
    teacher.locator(".tiptap h2").first.locator("xpath=following-sibling::p[1]").click()
    teacher.keyboard.type("Compare time of flight with the measured range.")
    teacher.click("#insert")
    teacher.click('[data-act="0"]')
    teacher.fill("#math textarea","v=d/t")
    teacher.click("#math button")
    teacher.wait_for_selector(".tiptap .katex")
    teacher.click("#prepareAssignment")
    teacher.wait_for_url("**/classes/?material=*")
    teacher.click("[data-task]")
    teacher.wait_for_selector("#classCopy article .katex")
    assert teacher.input_value("[name=title]")=="Launch conditions"
    assert "Compare time of flight" in teacher.inner_text("#classCopy")
    assert not teacher.is_checked("[name=published]")
    teacher.fill("[name=title]", "Range and launch angle")
    teacher.fill(
        "[name=instructions]",
        "Compare predicted ranges. Explain why the maximum occurs near 45 degrees.",
    )
    teacher.fill("[name=due]", f"{date.today() + timedelta(days=30)}T12:00")
    teacher.select_option("[name=simulation]", "/simulations/projectile-motion/")
    teacher.select_option("[name=rubric]", index=1)
    teacher.locator("dialog summary").filter(has_text="Submission requirements").click()
    teacher.fill("[name=headings]", "Method\nResults\nDiscussion")
    teacher.fill("#assignment [name=font]", "Verdana")
    teacher.locator("dialog summary").filter(has_text="Section word limits").click()
    teacher.fill("[name=sectionLimits]", "Method | 0 | 999999")
    teacher.check("[name=published]")
    teacher.click("#assignment button")
    teacher.wait_for_selector("[data-bulk]")
    teacher.click("[data-extend]")
    new_due = f"{date.today() + timedelta(days=35)}T12:30"
    teacher.fill("#extendDeadline [name=due]", new_due)
    teacher.click("#extendDeadline button.primary")
    teacher.wait_for_selector("section:focus [data-extend]")
    teacher.click("[data-extend]")
    assert teacher.input_value("#extendDeadline [name=due]") == new_due
    teacher.keyboard.press("Escape")
    print("PASS rubric, roster, assignment publish and deadline extension")
    teacher.click("[data-link]")
    task_path = teacher.input_value("#taskUrl").removeprefix(base)
    assert task_path.startswith("/classes/#assignment-") and "/join/" not in task_path
    teacher.keyboard.press("Escape")
    go(student, "/classes/#assignment-" + str(uuid.uuid4()))
    student.wait_for_selector(
        "#groups [role=status]:has-text('Assignment unavailable')"
    )
    assert "Assignment unavailable" in student.inner_text("#groups")
    go(student, task_path)
    student.wait_for_selector("section:focus [data-submit]")
    assert student.evaluate("document.activeElement.id") == task_path.split("#")[1]
    student.click("[data-resource]")
    student.wait_for_selector("#readMaterial .katex")
    assert "Compare time of flight" in student.inner_text("#readMaterial")
    student.click("#X")
    student.locator("section[id^=assignment-]").first.focus()
    print("PASS teacher-authored manual, explicit publication and enrolled student equation view")
    student.locator("section:focus a[href='/simulations/projectile-motion/']").click()
    student.wait_for_selector("#plot svg")
    print("PASS enrolled assignment link and unknown assignment fallback")
    go(student, "/simulations/projectile-motion/")
    student.fill("#p0", "20")
    student.fill("#p1", "45")
    assert "40.775" in student.inner_text("#stats")
    student.click("#step")
    student.click("#stage summary")
    student.click("#record")
    student.click("#stage summary")
    student.evaluate("scrollTo(0,0)")
    shot(student, "simulation")
    student.click("#send")
    student.wait_for_selector(".tiptap img")
    assert "40.775" in student.inner_text(".tiptap")
    student.wait_for_selector(".tiptap .katex")
    assert "sin" in student.locator(".tiptap [data-latex]").first.get_attribute("data-latex")
    student.locator(".tiptap h2").first.locator("xpath=following-sibling::p[1]").click()
    student.keyboard.type(
        "Compare horizontal range at fixed initial speed across launch angles."
    )
    student.locator(".tiptap h2").nth(3).locator(
        "xpath=following-sibling::p[1]"
    ).click()
    student.keyboard.type(
        "The calculated range peaks at 45 degrees because sin(2θ) reaches its maximum there."
    )
    student.fill("#title", "Projectile motion • Range and angle")
    student.click("#save")
    student.wait_for_url("**/?file=*")
    student.wait_for_timeout(1450)
    student.evaluate("scrollTo(0,530)")
    shot(student, "editor")
    assert student.evaluate(
        "document.querySelector('.sheet').getBoundingClientRect().bottom <= document.querySelector('.tips').getBoundingClientRect().top"
    )
    student.evaluate("scrollTo(0,0)")
    doc = export(student, "docx")
    with zipfile.ZipFile(doc) as z:
        assert "word/media/image1.png" in z.namelist() and b"40.775" in z.read(
            "word/document.xml"
        )
        from xml.etree import ElementTree as ET
        laboratory = ET.fromstring(z.read("word/document.xml"))
        for tag in ["drawing","tbl","oMath","func","f"]:
            assert laboratory.find(".//{*}"+tag) is not None,tag
        assert "Simulated" in "".join(laboratory.itertext())
    (out / "lab-report.docx").write_bytes(doc.read_bytes())
    student.click("#check")
    student.wait_for_selector("#findings h3")
    assert "0 issues" in student.inner_text("#findings")
    shot(student, "checker")
    student.locator("[data-jump]").first.click()
    assert "Objective" in student.locator("[name=work]").evaluate(
        "el=>el.value.slice(el.selectionStart,el.selectionEnd)"
    )
    student.fill("[name=work]", "## Objective\n## Results\nMeasured a value.")
    student.locator("#rules button").last.click()
    assert "Section text: Objective" in student.inner_text("#findings")
    assert "Heading: Discussion" in student.inner_text("#findings")
    student.select_option("#findings [data-review-filter]", "high")
    missing = student.locator("#findings [data-priority=High]").filter(has_text="Heading: Discussion")
    assert missing.is_visible() and "section title" in missing.locator("[data-action]").inner_text()
    student.fill("[name=work]", "## Objective\nMeasure range.\n## Method\nRun simulation.\n## Results\nMeasured a value.\n## Discussion\nDiscuss uncertainty.\n## Conclusion\nRepeat the measurement.")
    student.click("#rules button.primary")
    assert "0 issues" in student.inner_text("#findings")
    assert not student.locator("#findings [data-priority=High]").count()
    print("PASS simulation to report, DOCX image, requirement checks and corrected student draft")
    go(student, "/workspace/")
    student.locator("#items a").first.click()
    student.wait_for_selector(".tiptap img")
    student.click("#Share2")
    student.select_option("[name=access]", "edit")
    student.click("#shareForm button")
    student.wait_for_selector("#linkResult input")
    shared = student.input_value("#linkResult input").removeprefix(base)
    student.click("#X")
    go(teacher, shared)
    teacher.wait_for_selector(".tiptap img")
    teacher.click("#comments")
    teacher.fill("[name=text]", "Please include units.")
    teacher.click("#comment button")
    teacher.wait_for_selector("dialog .item")
    teacher.click("#X")
    teacher.locator(".tiptap").press("Control+End")
    teacher.keyboard.type(" Range in meters.")
    teacher.click("#save")
    teacher.wait_for_selector("#saved:has-text('Saved ·')")
    student.reload()
    student.wait_for_selector(".tiptap img")
    assert "Range in meters." in student.inner_text(".tiptap")
    student.click("#comments")
    student.click("[data-reply]")
    assert student.input_value("#comment [name=parent]")
    student.fill("#comment [name=text]", "Added metres to the range.")
    student.click("#comment button")
    student.wait_for_selector(".replyEntry:has-text('Added metres')")
    student.click("#X")
    teacher.click("#comments")
    teacher.wait_for_selector(".replyEntry:has-text('Added metres')")
    assert "Please include units." in teacher.inner_text(".replyEntry small")
    teacher.fill("#comment [name=text]", "Describe the release height.")
    teacher.click("#comment button")
    teacher.wait_for_selector(".discussion:nth-of-type(2)")
    assert teacher.locator(".discussion").count() == 2
    teacher.click(".replyEntry [data-reply]")
    teacher.fill("#comment [name=text]", "Units confirmed.")
    teacher.click("#comment button")
    teacher.wait_for_selector(".replyEntry:has-text('Units confirmed.')")
    assert teacher.locator(".discussion").first.locator(".feedbackEntry").count() == 3
    assert teacher.locator(".discussion").last.locator(".feedbackEntry").count() == 1
    teacher.set_viewport_size({"width": 390, "height": 844})
    assert teacher.locator("dialog").evaluate("el=>el.scrollWidth<=el.clientWidth")
    shot(teacher, "feedback-threads")
    teacher.set_viewport_size({"width": 1366, "height": 960})
    teacher.click("#X")
    print("PASS two feedback threads, nested replies and phone layout")
    student.click("#Share2")
    student.select_option("[name=access]", "private")
    student.click("#shareForm button")
    student.wait_for_selector("#linkResult:has-text('Private')")
    student.click("#X")
    print("PASS shared edit, comment and revoke")
    go(student, "/classes/")
    student.click("[data-submit]")
    student.click("#preflight")
    student.wait_for_selector("#findings h3")
    assert "Time remains" in student.locator("#findings .item").filter(has_text="Submission deadline").inner_text()
    assert "MANUAL" in student.locator("#findings .item").filter(has_text="Rubric · Evidence").inner_text()
    assert "PASS" in student.locator("#findings .item").filter(has_text="Section word count: Method").inner_text()
    excerpt = student.locator("#findings .item").filter(has_text="Rubric · Evidence").locator(".evidenceExcerpt")
    excerpt.locator("summary").click()
    assert "projectile motion" in excerpt.locator("mark").inner_text().lower()
    student.click("#submitForm button.primary")
    student.wait_for_selector("[data-read]")
    go(teacher, "/classes/")
    teacher.click("[data-tracker]")
    teacher.wait_for_selector("#trackerRows table")
    assert "Awaiting review" in teacher.inner_text("#trackerRows")
    teacher.select_option("[name=trackerStatus]", "overdue")
    assert "No students match" in teacher.inner_text("#trackerRows")
    teacher.select_option("[name=trackerStatus]", "submitted")
    teacher.fill("#trackerSearch", "Sam")
    with teacher.expect_download() as tracker:
        teacher.click("#trackerCSV")
    assert "Sam" in tracker.value.path().read_text()
    teacher.click("#X")
    teacher.click("[data-bulk]")
    teacher.wait_for_selector("dialog table")
    assert "Manual review" in teacher.inner_text("dialog table")
    assert "Rubric · Evidence" in teacher.inner_text("dialog table")
    assert "Default body font" in teacher.inner_text("#recurring")
    with teacher.expect_download() as patterns:
        teacher.click("#patternCSV")
    counts=patterns.value.path().read_text()
    assert "Formatting" in counts and "Sam" not in counts and "Academic correctness" not in counts
    with teacher.expect_download() as batch:
        teacher.click("#reviewCSV")
    assert "Sam" in batch.value.path().read_text()
    teacher.locator("dialog details summary").click()
    assert teacher.locator("#returnSet [name=selected]").count() == 1
    teacher.click("#X")
    teacher.click("[data-read]")
    teacher.locator("dialog summary").filter(has_text="Requirement checks").click()
    teacher.select_option("#submissionFindings [data-review-filter]", "pass")
    assert teacher.locator("#submissionFindings .item").filter(has_text="Section word count: Method").is_visible()
    with teacher.expect_download() as findings:
        teacher.click("#submissionFindings [data-review-export]")
    assert "Section word count: Method" in findings.value.path().read_text()
    teacher.fill("[name=score0]", "8")
    assert teacher.inner_text("#gradeLevel0")=="Strong"
    teacher.fill("[name=feedback]", "Good model. Add an explanation of drag.")
    teacher.check("[name=revision]")
    teacher.click("#grade button")
    teacher.wait_for_selector("text=Good model. Add an explanation of drag.")
    go(student, "/workspace/")
    student.locator("#items a").first.click()
    student.wait_for_selector(".tiptap img")
    student.locator(".tiptap h2").nth(3).locator(
        "xpath=following-sibling::p[1]"
    ).click()
    student.keyboard.press("End")
    student.keyboard.type(" Drag would reduce horizontal speed throughout flight.")
    student.click("#save")
    student.wait_for_selector("#saved:has-text('Saved ·')")
    go(student, "/classes/")
    student.click("[data-submit]")
    student.click("#submitForm button.primary")
    student.wait_for_selector("text=Attempt 2")
    go(teacher, "/classes/")
    teacher.locator("[data-read]").first.click()
    assert "Drag would reduce" in teacher.inner_text("dialog article")
    teacher.fill("[name=score0]", "9")
    teacher.fill("[name=feedback]", "Accepted, with clearly labeled simulated data.")
    teacher.click("#grade button")
    teacher.wait_for_selector("text=Accepted, with clearly labeled simulated data.")
    teacher.wait_for_selector(".analytics")
    assert "Mean 9.0 / 10" in teacher.inner_text(".analytics")
    with teacher.expect_download() as dl:
        teacher.get_by_text("Progress CSV").click()
    assert "Sam" in dl.value.path().read_text()
    teacher.click(".learnerHistory summary")
    teacher.select_option("[data-learner]",index=1)
    history = teacher.locator("[data-learner-results]")
    assert "9 / 10" in history.inner_text() and "2 attempts" in history.inner_text()
    with teacher.expect_download() as progress_download:
        history.locator("button").click()
    import csv
    with open(progress_download.value.path(),newline="",encoding="utf-8") as report:
        entries=list(csv.DictReader(report))
    assert len(entries)==1 and entries[0]["Student"]=="Sam"
    assert entries[0]["Final mark"]=="9" and entries[0]["Attempts"]=="2"
    assert entries[0]["Latest feedback"].startswith("Accepted")
    teacher.click(".learnerHistory summary")
    print("PASS learner history and individual progress CSV after revision")
    shot(teacher, "teacher")
    teacher.click(".classTrends summary")
    assert "Projectile motion" in teacher.inner_text(".classTrends")
    assert "90.0%" in teacher.inner_text(".classTrends")
    with teacher.expect_download() as trends:
        teacher.click(".classTrends button")
    report=trends.value.path().read_text()
    assert "Projectile motion" in report and "90.0%" in report and "Sam" not in report
    teacher.locator(".classTrends").screenshot(path=out/"class-insights.png")
    print("PASS teacher issue totals, final marks by month and concept CSV")
    for width, height in [(390, 844), (768, 1024), (1366, 960)]:
        teacher.set_viewport_size({"width": width, "height": height})
        for theme in ["dark", "light"]:
            teacher.click("#theme")
            assert teacher.evaluate("document.documentElement.scrollWidth<=innerWidth")
            shot(teacher, f"class-{width}-{theme}")
    go(student, "/classes/")
    student.wait_for_selector("#groups:has-text('Accepted, with clearly labeled simulated data.')")
    assert "Good model. Add an explanation of drag." in student.inner_text("#groups")
    go(student, "/workspace/")
    with student.expect_download() as dl:
        student.click("#calendar")
    assert "BEGIN:VALARM" in dl.value.path().read_text()
    shot(student, "workspace")
    print("PASS submission, bulk check, revision, resubmission and grading")
    teacher.click("[data-invite]")
    teacher.click("[data-drop]")
    teacher.click("#cancelDrop")
    assert teacher.input_value("dialog input").removeprefix(base) == invite
    teacher.click("[data-drop]")
    teacher.click("#confirmDrop")
    teacher.wait_for_selector("text=Student removed.")
    teacher.click("[data-invite]")
    assert teacher.input_value("dialog input").removeprefix(base) != invite
    assert not teacher.locator("[data-drop]").count()
    teacher.click("#X")
    go(student, "/classes/")
    assert not student.locator("[data-submit]").count()
    print("PASS removal confirmation, invite replacement and roster access")
    share_template(teacher, student)
    go(student, "/tools/assignment-formatter/")
    student.fill("[name=margin]", "25")
    student.click("#layout button")
    student.click("#import")
    student.set_input_files("[name=file]", doc)
    student.select_option("[name=mode]", "Replace")
    student.click("#promptForm button")
    student.wait_for_selector(".tiptap h2")
    assert "40.775" in student.inner_text(".tiptap")
    assert export(student, "docx").stat().st_size > 1000
    print("PASS DOCX import, format and re-export")
    go(student, "/tools/academic-presentation/")
    student.locator(".tiptap h1").click()
    student.keyboard.press("Control+a")
    student.keyboard.type("Projectile motion")
    student.keyboard.press("Enter")
    student.keyboard.type("At 20 m/s and 45 degrees, the ideal range is 40.775 m.")
    student.click("#addSlide")
    student.locator(".tiptap h2").click()
    student.keyboard.press("Control+a")
    student.keyboard.type("Model limitations")
    student.keyboard.press("Enter")
    student.keyboard.type(
        "Air resistance is neglected. Launch and landing heights are equal."
    )
    student.fill("#notes", "Compare these assumptions to real observations.")
    path = export(student, "pptx")
    with zipfile.ZipFile(path) as z:
        assert b"Model limitations" in z.read(
            "ppt/slides/slide2.xml"
        ) and b"Compare these" in z.read("ppt/notesSlides/notesSlide2.xml")
    with zipfile.ZipFile(path) as z:
        assert b"Untitled" not in z.read("ppt/slides/slide2.xml")
    print("PASS editable presentation with notes")
    go(student, "/account/")
    student.select_option("[name=role]", "researcher")
    student.click("#profile button")
    student.wait_for_url("**/workspace/")
    go(student, "/templates/research-paper/")
    student.locator(".tiptap h2").nth(1).locator(
        "xpath=following-sibling::p[1]"
    ).click()
    student.keyboard.type("Historical source for the discussion of motion. ")
    student.click("#cite")
    student.fill("[name=family]", "Newton")
    student.fill("[name=given]", "Isaac")
    student.fill("[name=year]", "1687")
    student.fill("[name=title]", "Philosophiæ Naturalis Principia Mathematica")
    student.click("#manual button")
    student.wait_for_selector("#use")
    for style in ["apa", "ieee", "mla", "vancouver", "harvard1", "chicago"]:
        student.select_option("[name=style]", style)
        assert "Newton" in student.inner_text("#bib")
    student.click("[data-cite]")
    student.click("#cite")
    student.click("#use")
    assert "Newton" in student.inner_text(".tiptap")
    assert student.locator(".tiptap h2:text-is('References')").count() == 1
    draft_profiles(student)
    student.click("#import")
    student.set_input_files(
        "[name=file]",
        {
            "name": "values.csv",
            "mimeType": "text/csv",
            "buffer": b"Time,Temp\n0,20\n1,23",
        },
    )
    student.click("#promptForm button")
    student.wait_for_selector(".tiptap table")
    student.locator(".tiptap h2").nth(2).locator(
        "xpath=following-sibling::p[1]"
    ).click()
    student.click("#insert")
    student.click('[data-act="0"]')
    student.click("#math button")
    student.wait_for_selector(".tiptap .katex")
    student.click("#insert")
    student.click('[data-act="0"]')
    student.select_option("#equationExample", label="Matrix")
    assert student.input_value("#math textarea") == r"\begin{pmatrix}1&2\\3&4\end{pmatrix}"
    student.wait_for_selector("#preview .katex")
    student.click("#math button")
    student.wait_for_selector('.tiptap [data-latex*="pmatrix"]')
    exported = export(student, "docx")
    assert exported.stat().st_size > 1000
    with zipfile.ZipFile(exported) as package:
        from xml.etree.ElementTree import fromstring
        math_ns = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
        matrix = next(fromstring(package.read("word/document.xml")).iter(math_ns + "m"))
        assert len(matrix.findall(math_ns + "mr")) == 2
    print("PASS researcher role, six bibliography styles, citation, table and equation")
    student.click("#check")
    student.wait_for_selector("#findings h3")
    assert "Abstract" in student.input_value("[name=headings]")
    assert "Objective" not in student.input_value("[name=headings]")
    assert "Heading: Methods" in student.inner_text("#findings")
    go(student, "/tools/chemical-equation-balancer/")
    student.wait_for_selector("#result h2")
    assert "4Fe" in student.inner_text("#result")
    go(student, "/tools/molar-mass-calculator/")
    student.wait_for_selector("#result h2")
    assert "74." in student.inner_text("#result")
    print("PASS chemistry")
    from chem_study import exercise as chemistry_study
    chemistry_study(b, setup, go)
    go(student, "/tools/citation-generator/")
    records = "@book{newton1687, title={Principia},author={Newton, Isaac},year={1687}}"
    for ext in ("ris", "bibtex", None):
        student.get_by_text("Import BibTeX or RIS", exact=True).click()
        student.fill("[name=records]", records)
        student.click("#importRefs button")
        student.wait_for_selector("[data-remove]")
        assert "Newton" in student.inner_text("#bib") and "1687" in student.inner_text(
            "#bib"
        )
        if ext:
            with student.expect_download() as dl:
                student.click("#" + ext)
            records = dl.value.path().read_text()
            assert "Principia" in records
            student.click("[data-remove]")
    student.click("#store")
    student.wait_for_selector("#message:has-text('saved')")
    go(student, "/workspace/")
    student.locator("#items a").filter(has_text="Principia").first.click()
    student.wait_for_selector("[data-remove]")
    assert "Newton" in student.inner_text("#bib")
    print("PASS BibTeX to RIS to BibTeX, account storage and reopen")
    original_collection = student.url
    for name, value in dict(family="Example", title="Synthetic source", year="2020").items():
        student.fill("#manual [name="+name+"]", value)
    student.click("#manual button")
    student.select_option("[name=style]", "ieee")
    student.click('[data-earlier="1"]')
    student.click("#store")
    student.wait_for_selector("#message:has-text('saved')")
    assert original_collection == student.url
    go(student, original_collection.removeprefix(base))
    assert student.input_value("[name=style]") == "ieee"
    assert "Synthetic source" in student.locator("[data-source-index]").first.inner_text()
    assert student.locator("[data-remove]").count() == 2
    print("PASS reference order and style saved to the existing collection")
    import subprocess, sys

    subprocess.run([sys.executable, "tests/quota_window.py", "9"], check=True)
    register(b, "student", check_devices=True)
    print("PASS mobile device revocation and previous browser signed out")
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as w:
        b = w.chromium.launch(
            executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
        )
        try:
            flows(b)
        except:
            for i, context in enumerate(b.contexts):
                for p in context.pages:
                    print(
                        p.url.split("#")[0],
                        p.inner_text("#message"),
                        p.inner_text("dialog")[:250],
                    )
                    shot(p, "debug" + str(i))
            print(errors)
            raise
