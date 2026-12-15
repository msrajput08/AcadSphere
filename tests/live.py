from browser import *

with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    a = register(b, "student")
    c = register(b, "teacher")
    go(a, "/tools/academic-report-maker/?new=1")
    a.locator(".tiptap").click()
    a.keyboard.type("Findings")
    a.click("#save")
    a.wait_for_selector("#saved:has-text('v1')")
    a.click("#Share2")
    a.select_option("[name=access]", "edit")
    a.click("#shareForm button")
    a.wait_for_selector("#linkResult input")
    link = a.input_value("#linkResult input").removeprefix(base)
    a.click("#X")
    go(c, link)
    for page, peer in [(a, "Alex"), (c, "Sam")]:
        page.wait_for_selector("#livePeers:has-text('" + peer + "')")
        page.locator(".peerCaret").first.wait_for(state="attached")
        page.locator(".tiptap").click()
    a.locator(".tiptap").evaluate("el=>el.editor.commands.setTextSelection(5)")
    c.wait_for_function(
        """()=> [...document.querySelectorAll(".peerCaret")].some(el=>el.previousSibling?.textContent==="Find")"""
    )
    assert c.inner_text(".tiptap").strip() == "Findings"
    assert c.locator(".peerCaret").first.evaluate(
        "el=>getComputedStyle(el,'::after').content.includes('Sam')"
    )
    print("PASS remote caret within a word preserves visible text and displays author")
    # Prevent either client sending until both have unacknowledged changes.
    for page in [a, c]:
        page.evaluate(
            """()=>{window.originalFetch=window.fetch;window.gate=new Promise(resolve=>window.resume=resolve);window.fetch=async(...args)=>{if(String(args[0]).includes('/api/sync'))await window.gate;return window.originalFetch(...args)}}"""
        )
    for pl, offset, text in [(a, 1, "First "), (c, 9, " revised")]:
        pl.locator(".tiptap").evaluate(
            """(el,edit)=>{let ed=el.editor; if(!ed)throw Error(el.innerHTML); ed.commands.insertContentAt(edit.offset,edit.text)}""",
            dict(offset=offset, text=text),
        )
    for page in [a, c]:
        page.evaluate("window.resume()")
    for page in [a, c]:
        page.wait_for_selector(
            ".tiptap:has-text('First Findings revised')", timeout=14000
        )
        assert (
            page.locator(".tiptap").evaluate("el=>el.editor.getText().trim()")
            == "First Findings revised"
        )
    print("PASS two unconfirmed insertions merged and remote carets visible")
    shot(a, "collaborative-writing")

    def wait_storage(pending):
        for _ in range(50):
            if (
                c.evaluate(
                    "Object.keys(sessionStorage).some(k=>k.startsWith('recover:'))"
                )
                == pending
            ):
                return
            c.wait_for_timeout(200)
        raise AssertionError("recovery storage state")

    c.context.set_offline(True)
    c.locator(".tiptap").evaluate(
        "el=>el.editor.commands.insertContentAt(1,'Offline ')"
    )
    wait_storage(True)
    a.locator(".tiptap").evaluate("el=>el.editor.commands.insertContentAt(1,'Online ')")
    a.wait_for_selector("#saved:has-text('Saved')")
    c.context.set_offline(False)
    for page in (a, c):
        page.wait_for_selector(
            ".tiptap:has-text('Offline '):has-text('Online ')", timeout=15000
        )
    wait_storage(False)
    # Abrupt reload during a second outage must not overwrite a server revision.
    c.context.set_offline(True)
    c.locator(".tiptap").evaluate(
        "el=>el.editor.commands.insertContentAt(1,'Recovered text ')"
    )
    wait_storage(True)
    c.evaluate(
        "()=>{const before=window.fetch;window.fetch=(...args)=>String(args[0]).includes('/api/sync')?new Promise(()=>{}):before(...args)}"
    )
    c.context.set_offline(False)
    c.reload()
    c.click("#rescue")
    c.wait_for_selector("#rescue", state="detached")
    assert "Recovered text" not in a.inner_text(".tiptap")
    print("PASS disconnected edit rebase and private recovery after reload")
    a.click("#Share2")
    a.select_option("[name=access]", "private")
    a.click("#shareForm button")
    a.wait_for_selector("#linkResult:has-text('Private')")
    c.wait_for_selector(".tiptap[contenteditable=false]")
    a.reload()
    a.wait_for_selector(".tiptap:has-text('First Findings revised')")
    assert not errors, errors
    print("PASS revocation stops synchronization and durable version survives reload")
    go(a, "/teams/")
    a.fill("#newTeam [name=name]", "Mechanics study group")
    a.fill("#newTeam [name=mark]", "PHY")
    a.click("#newTeam button")
    a.click("#publish button")
    a.wait_for_selector("[data-withdraw]")
    a.select_option("#invite [name=role]", "student")
    a.click("#invite button")
    code = a.input_value("dialog [name=inviteCode]")
    a.click("#X")
    go(c, "/teams/")
    c.fill("#joinTeam [name=code]", code)
    c.click("#joinTeam button")
    c.click("[data-copy]")
    c.get_by_text("Copy added to your workspace").first.wait_for()
    assert not c.locator("[data-seat],#invite,#publish").count()
    a.reload()
    a.click("[data-team]")
    a.wait_for_selector("[data-seat]")
    shot(a, "institution")
    a.click("[data-seat]")
    a.click(
        "#popup summary" if a.locator("#popup summary").count() else "dialog summary"
    )
    a.click("#confirmRemove")
    a.wait_for_selector("[data-seat]", state="detached")
    assert not errors, errors
    print("PASS team membership, shared copy and removal")
