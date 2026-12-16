"""Exercise owner-only nested paths, calendar navigation, alarms and status changes."""

from browser import go, shot, errors, Path


def exercise(p):
    go(p, "/workspace/")
    p.click("#newProject")
    p.fill("[name=path]", "Thermal physics")
    p.fill("[name=goal]", "Compare cooling rates for two containers.")
    due = p.evaluate(
        """()=>{const t=new Date(Date.now()+2*3600000);return new Date(+t-t.getTimezoneOffset()*60000).toISOString().slice(0,16)}"""
    )
    p.fill("[name=due]", due)
    p.select_option("[name=lead]", "6")
    p.click("#folderForm button")
    p.wait_for_selector("#folderDetails:has-text('Compare cooling')")
    p.click("#newFolder")
    p.fill("[name=path]", "Thermal physics / Trials")
    p.click("#folderForm button")
    p.wait_for_selector("#folderDetails h3:has-text('Trials')")
    p.click("#filesRoot")
    p.locator("[data-edit]").first.click()
    p.fill("[name=folder]", "Thermal physics/Trials")
    p.fill("[name=tags]", "cooling, lab")
    p.check("[name=favorite]")
    p.click("#organize button")
    p.wait_for_selector("#items:has-text('cooling, lab')")
    p.wait_for_selector("[data-parent]")
    p.click("[data-parent]")
    p.wait_for_selector("#folderDetails:has-text('Compare cooling')")
    assert "cooling, lab" in p.inner_text("#items")
    p.click("#editFolder")
    p.fill("[name=path]", "Physics / Cooling")
    p.click("#folderForm button")
    p.wait_for_selector("#items:has-text('Physics / Cooling / Trials')")
    p.reload()
    p.wait_for_selector("[data-jump]")
    p.select_option("#filterFiles", "Favorites")
    p.fill("#term", "COOLING, Lab")
    assert p.locator("#items a").count() == 1
    assert "★" in p.inner_text("#items")
    p.fill("#term", "absent term")
    assert p.locator("#items a").count() == 0
    p.click("[data-jump]")
    p.wait_for_selector("#folderDetails:has-text('Compare cooling')")
    p.set_viewport_size({"width": 1366, "height": 930})
    p.evaluate("window.scrollTo(0,0)")
    shot(p, "project-folder")
    p.set_viewport_size({"width": 390, "height": 844})
    p.click("#openAlerts")
    assert "Due soon" in p.inner_text("dialog")
    p.click("#markRead")
    p.click("#X")
    p.reload()
    p.click("#openAlerts")
    assert "Read · Due soon" in p.inner_text("dialog")
    p.click("dialog [data-project]")
    assert p.input_value("#filterFiles") == "Folder / Physics / Cooling"
    p.click("#openAgenda")
    p.click("#nextMonth")
    p.click("#prevMonth")
    if not p.locator(f'[data-day="{due[:10]}"]').count():
        p.click("#nextMonth")
    p.click(f'[data-day="{due[:10]}"]')
    assert "Physics / Cooling" in p.inner_text("#agendaList")
    assert p.evaluate(
        "document.documentElement.scrollWidth<=innerWidth && document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1"
    )
    p.evaluate(Path("node_modules/axe-core/axe.min.js").read_text() + "\n;void 0;")
    for theme in ("light", "dark"):
        p.evaluate("theme=>document.documentElement.dataset.theme=theme", theme)
        p.wait_for_timeout(300)
        issues = p.evaluate(
            """async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])"""
        )
        shot(p, "project-calendar-" + theme)
        assert not issues, issues
    with p.expect_download() as dl:
        p.click("#downloadAgenda")
    data = dl.value.path().read_text()
    assert "TRIGGER:-PT6H" in data and "Physics / Cooling" in data
    p.keyboard.press("Escape")
    p.click("#editFolder")
    p.check("[name=complete]")
    p.click("#folderForm button")
    p.wait_for_selector("#folderDetails:has-text('Completed')")
    assert p.locator("[data-jump]").count() == 0
    p.click("#openAlerts")
    assert not p.locator("dialog [data-project]").count()
    p.click("#X")
    go(p, "/teams/")
    p.fill("#newTeam [name=name]", "Physics group")
    p.fill("#newTeam [name=mark]", "LAB")
    p.click("#newTeam button")
    p.wait_for_selector("#allTeams")
    go(p, "/workspace/")
    p.select_option("#filterFiles", "Folder / Physics / Cooling")
    p.click("#shareFolder")
    p.click("#shareFiles button")
    p.wait_for_selector("#error:has-text('Choose one')")
    p.locator("#shareFiles input").first.check()
    p.click("#shareFiles button")
    p.wait_for_selector("#message:has-text('available in Teams')")
    go(p, "/teams/")
    p.locator("[data-team]").first.click()
    p.wait_for_selector("[data-withdraw]")
    assert "Compare cooling rates" not in p.inner_text("#app")
    go(p, "/workspace/")
    p.select_option("#filterFiles", "Favorites")
    p.locator("[data-edit]").first.click()
    p.click("#trash")
    p.wait_for_selector("#items:has-text('cooling, lab')", state="detached")
    p.select_option("#filterFiles", "Trash")
    p.wait_for_selector("#items:has-text('cooling, lab')")
    p.locator("[data-restore]").first.click()
    p.wait_for_selector("#items [data-edit]")
    p.select_option("#filterFiles", "Favorites")
    assert "Physics / Cooling / Trials" in p.inner_text("#items")
    go(p, "/teams/")
    p.locator("[data-team]").first.click()
    p.wait_for_selector("#allTeams")
    assert not p.locator("[data-withdraw]").count()
    print(
        "PASS tag search, favorite persistence, trash restore and removal of team publication"
    )
    assert not errors, errors
    print(
        "PASS explicit file selection, empty selection rejection and team visibility without project details"
    )
    print(
        "PASS project and nested file move, phone calendar, both themes, six-hour alarm, read status and completion"
    )
