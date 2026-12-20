"""Exercises local demo creation and scoped sample files against an isolated DB."""

from browser import *
from subprocess import check_output
import sys

with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    accounts = check_output(
        [os.getenv("DJANGO_PYTHON", sys.executable), "manage.py", "sample_class"],
        text=True,
    ).splitlines()
    assert len(accounts) == 3
    for entry in accounts:
        role, address, password = entry.split()
        p = b.new_page(viewport={"width": 390, "height": 844})
        setup(p)
        go(p, "/account/")
        p.fill("[name=email]", address)
        p.fill("[name=password]", password)
        p.click("#auth button")
        p.wait_for_url("**/workspace/")
        p.wait_for_selector("#items a")
        assert "(sample)" in p.inner_text("main")
        assert p.locator("#items a").count() == 1

        def scan():
            p.evaluate("document.fonts.ready")
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
            p.evaluate(
                Path("node_modules/axe-core/axe.min.js").read_text() + "\n;void 0;"
            )
            findings = p.evaluate(
                """async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>[v.id,v.impact,v.nodes.slice(0,3).map(n=>n.target)])"""
            )
            if findings:
                errors.append([role, p.url.split("?")[0], findings])

        def check():
            for width, height in [(390, 844), (1366, 900)]:
                p.set_viewport_size(dict(width=width, height=height))
                for _ in range(2):
                    scan()
                    p.click("#theme")
                    p.wait_for_timeout(120)
            p.set_viewport_size(dict(width=390, height=844))

        check()
        p.locator("#items a").first.click()
        p.wait_for_selector(
            {
                "student": ".tiptap h2",
                "teacher": "#criteria fieldset",
                "researcher": "#bib [data-remove]",
            }[role]
        )
        assert {
            "student": "40.775",
            "teacher": "Interpretation",
            "researcher": "Newton",
        }[role] in (
            p.input_value("[name=criterion] >> nth=1")
            if role == "teacher"
            else p.inner_text("main")
        )
        check()
        if role != "researcher":
            go(p, "/classes/")
            p.wait_for_selector("#groups h2")
            assert "Test the range" in p.inner_text("#groups")
            check()
        if role == "teacher":
            go(p, "/teams/")
            p.fill("#newTeam [name=name]", "Sample • Science")
            p.fill("#newTeam [name=mark]", "SCI")
            p.click("#newTeam button")
            p.click("#attach button")
            p.click("summary:has-text('By assignment')")
            p.wait_for_selector(
                ".compactTotals h4:has-text('Test the range prediction')"
            )
            assert p.locator(".byTask td").first.inner_text() == p.inner_text(
                ".compactTotals h4"
            )
            assert p.locator(".compactTotals dd").first.inner_text() == "1"
            with p.expect_download() as total:
                p.click("#classTotals")
            exported = total.value.path().read_text()
            assert "Test the range prediction" in exported and "Outstanding" in exported
            assert address not in exported
            check()
            p.screenshot(path=out / "teaching-analytics.png", full_page=True)
            p.click("#addDepartment")
            p.fill("#newDepartment [name=name]", "Applied science")
            p.click("#newDepartment button")
            p.wait_for_selector(
                "#departments .compactTotals h4:has-text('Applied science')"
            )
            for control in ("#departmentClasses", "#departmentRoster"):
                p.click(control)
                p.check("#assignDepartment [name=item]")
                p.click("#assignDepartment button")
                p.wait_for_selector("#assignDepartment", state="hidden")
            from playwright.sync_api import expect

            expect(p.locator("#departments td")).to_have_text(
                ["Applied science", "1", "1", "1", "1", "0"]
            )
            p.click("#departmentEdit")
            p.click("[data-dept]")
            assert not p.locator("#deleteDepartment").count()
            p.fill("#renameDepartment [name=name]", "Physics")
            p.click("#renameDepartment button")
            p.wait_for_selector("#departments .compactTotals h4:has-text('Physics')")
            with p.expect_download() as table_export:
                p.click("#departmentExport")
            report = table_export.value.path().read_text()
            assert (
                "Physics" in report and "Expected" in report and address not in report
            )
            check()
            p.locator("#departments").scroll_into_view_if_needed()
            expect(p.locator("#departments .compactTotals dd")).to_have_text(
                ["1", "1", "1", "1", "0"]
            )
            assert not p.locator("#departments table").is_visible()
            shot(p, "department-mobile")
            p.set_viewport_size(dict(width=1366, height=920))
            assert p.locator("#departments table").is_visible()
            p.screenshot(path=out / "departments.png", full_page=True)
            for control in ("#departmentClasses", "#departmentRoster"):
                p.click(control)
                p.check("#assignDepartment [name=item]")
                p.select_option("#assignDepartment [name=department]", "")
                p.click("#assignDepartment button")
                p.wait_for_selector("#assignDepartment", state="hidden")
            expect(p.locator("#departments td")).to_have_text(
                ["Physics", "0", "0", "0", "0", "0"]
            )
            p.click("#departmentEdit")
            p.click("[data-dept]")
            p.click("dialog summary")
            p.click("#deleteDepartment")
            expect(p.locator("#departmentEdit")).to_have_count(0)
            assert p.locator("[data-detach]").count() == 1
            print(
                "PASS department membership, class analytics, accessible layouts, rename, CSV and empty-only deletion"
            )
        if role == "researcher":
            from research import research_flow

            research_flow(p)
        p.close()
        print("PASS signed in sample", role)
    assert not errors, errors
