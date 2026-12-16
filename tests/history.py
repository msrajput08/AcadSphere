"""Recover a private copy or restore an earlier save, with real server autosave."""

from browser import *
import sys
from subprocess import check_output

with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = b.new_page(viewport={"width": 390, "height": 844})
    setup(p)
    account = check_output(
        [os.getenv("DJANGO_PYTHON", sys.executable), "manage.py", "sample_class"],
        text=True,
    ).splitlines()[1]
    _, address, password = account.split()
    go(p, "/account/")
    p.fill("[name=email]", address)
    p.fill("[name=password]", password)
    p.click("#auth button")
    p.wait_for_url("**/workspace/")
    p.click("#items a")
    p.wait_for_selector(".tiptap:has-text('40.775')")
    p.fill("#title", "Range experiment")
    p.locator(".tiptap").click()
    p.keyboard.press("Control+End")
    p.keyboard.type(" Revised result.")
    p.wait_for_selector("#saved:has-text('Saved · v2')")
    p.reload()
    p.wait_for_selector(".tiptap:has-text('Revised result.')")
    p.click("#History")
    p.click("[data-version='1']")
    p.wait_for_selector("#copyVersion")
    assert p.locator(".versionCompare section").count() == 2
    assert "Revised result" in p.locator(".versionCompare section").first.inner_text()
    assert (
        "Revised result" not in p.locator(".versionCompare section").last.inner_text()
    )
    assert p.locator("dialog").evaluate("el=>el.scrollWidth<=el.clientWidth")
    assert "Revised result" in p.inner_text(".versionCompare mark")
    shot(p, "review-version")
    p.click("#copyVersion")
    p.wait_for_selector("#openRecovered")
    copy = p.get_attribute("#openRecovered", "href")
    assert copy.startswith("/tools/academic-report-maker/?file=")
    p.keyboard.press("Escape")
    assert "Revised result" in p.inner_text(".tiptap")
    p.click("#History")
    p.click("[data-version='1']")
    p.click("#applyVersion")
    p.wait_for_selector("#saved:has-text('Restored · v3')")
    assert "Revised result" not in p.inner_text(".tiptap")
    p.reload()
    p.wait_for_selector(".tiptap:has-text('40.775')")
    assert "Revised result" not in p.inner_text(".tiptap")
    p.click("#History")
    p.click("[data-version='2']")
    p.click("#applyVersion")
    p.wait_for_selector("#saved:has-text('Restored · v4')")
    assert "Revised result" in p.inner_text(".tiptap")
    go(p, copy)
    p.wait_for_selector(".tiptap:has-text('40.775')")
    assert "recovered v1" in p.input_value("#title")
    assert "Revised result" not in p.inner_text(".tiptap")
    assert not errors, errors
    print(
        "PASS autosave, preview, private copy, revision restore, reload and undo restore"
    )
    from projects import exercise

    exercise(p)
    b.close()
