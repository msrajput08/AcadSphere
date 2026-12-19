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
    a.wait_for_function(
        "()=>document.querySelector('#saved').textContent.startsWith('Saved · v')"
    )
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
    c.wait_for_selector("#rescue")
    # A second interruption before the first recovery is resolved used to
    # overwrite the only held copy. Both must remain private and recoverable.
    c.context.set_offline(True)
    c.locator(".tiptap").evaluate(
        "el=>el.editor.commands.insertContentAt(1,'Second interrupted edit ')"
    )
    c.wait_for_function("()=>Object.keys(sessionStorage).filter(k=>k.startsWith('recover:')).length===2")
    c.evaluate(
        "()=>{const before=window.fetch;window.fetch=(...args)=>String(args[0]).includes('/api/sync')?new Promise(()=>{}):before(...args)}"
    )
    c.context.set_offline(False)
    c.reload()
    c.wait_for_selector("#rescue")
    held = c.evaluate("""()=>Object.keys(sessionStorage).filter(k=>k.startsWith("recover:")).map(k=>JSON.parse(sessionStorage.getItem(k)).body.html)""")
    assert len(held) == 2 and any("Second interrupted edit" in x for x in held) and any("Recovered text" in x for x in held)
    for remaining in [1, 0]:
        with c.expect_response(lambda res: res.url.endswith("/api/files") and res.request.post_data_json.get("action") == "create") as saved:
            c.click("#rescue")
        assert saved.value.ok
        c.wait_for_function("n=>Object.keys(sessionStorage).filter(k=>k.startsWith('recover:')).length===n",arg=remaining)
    c.wait_for_selector("#rescue", state="detached")
    assert "Second interrupted edit" not in a.inner_text(".tiptap")
    assert "Recovered text" not in a.inner_text(".tiptap")
    print("PASS disconnected edit rebase and private recovery after reload")
    # A response lost after commit must neither duplicate text nor reject
    # the author's later title as a competing rename from a different editor.
    c.wait_for_selector("#livePeers")
    c.evaluate("""()=>{
        const original=window.fetch;
        let drop=true;
        window.hold=new Promise(resolve=>window.release=resolve);
        window.fetch=async (...args)=>{
            if(!String(args[0]).includes("/api/sync"))return original(...args);
            if(!drop)await window.hold;
            const response=await original(...args);
            if(drop && JSON.parse(args[1].body).title==="Draft A" &&
               (await response.clone().json()).accepted){
                drop=false;
                window.lostAck=true;
                throw new TypeError("Synthetic lost confirmation");
            }
            return response;
        };
    }""")
    c.locator(".tiptap").evaluate("""el=>{
        const title = document.querySelector('#title');
        title.value="Draft A";
        title.dispatchEvent(new Event("input"));
        el.editor.commands.insertContentAt(1,"Measurement ");
    }""")
    c.wait_for_function("()=>window.lostAck===true")
    c.fill("#title", "Draft B")
    c.evaluate("window.release()")
    for page in (c, a):
        page.wait_for_function("()=>document.querySelector('#title').value==='Draft B'")
        page.wait_for_selector(".tiptap:has-text('Measurement')")
        assert page.inner_text(".tiptap").count("Measurement") == 1
    wait_storage(False)
    print("PASS committed edit with a lost confirmation and a second rename")

    # The remote deletion would consume the unconfirmed insertion. Never
    # dispatch the rebased transaction until we know that draft will survive.
    a.locator(".tiptap").evaluate(
        "el=>el.editor.commands.insertContentAt(1,'Lens setup: ')"
    )
    c.wait_for_selector(".tiptap:has-text('Lens setup: ')")
    c.context.set_offline(True)
    c.locator(".tiptap").evaluate(
        "el=>el.editor.commands.insertContentAt(5,' calibration')"
    )
    wait_storage(True)
    a.locator(".tiptap").evaluate("el=>el.editor.commands.deleteRange({from:1,to:13})")
    a.wait_for_function(
        "()=>document.querySelector('#saved').textContent.startsWith('Saved · v')"
    )
    c.context.set_offline(False)
    c.wait_for_selector(".tiptap[contenteditable=false]", timeout=15000)
    assert "calibration" in c.inner_text(".tiptap"), "Unsent edit disappeared"
    assert "calibration" not in a.inner_text(".tiptap")
    assert not c.locator(".peerCaret").count()
    assert not c.locator(".toolbar").is_visible()
    assert not c.locator("#save").is_visible()
    shot(c, "protected-draft")
    c.click("#keepLocal")
    c.wait_for_selector("#openPrivateDraft")
    wait_storage(False)
    with c.expect_popup() as opened:
        c.click("#openPrivateDraft")
    private = opened.value
    setup(private)
    private.wait_for_selector(".tiptap:has-text('calibration')")
    assert not private.locator("#livePeers").count()
    private.close()
    c.reload()
    c.wait_for_selector("#livePeers")
    assert "calibration" not in c.inner_text(".tiptap")
    print("PASS overlapping deletion preserves the local draft and private recovery")

    # Reverse the publication order. An unpublished deletion cannot grow
    # to erase new text that arrived from another writer.
    c.context.set_offline(True)
    c.locator(".tiptap").evaluate("el=>el.editor.commands.deleteRange({from:1,to:13})")
    wait_storage(True)
    a.locator(".tiptap").evaluate(
        "el=>el.editor.commands.insertContentAt(12,' uncertainty')"
    )
    a.wait_for_function(
        "()=>document.querySelector('#saved').textContent.startsWith('Saved · v')"
    )
    c.context.set_offline(False)
    c.wait_for_selector("#keepLocal", timeout=15000)
    c.click("#keepLocal")
    c.wait_for_selector("#openPrivateDraft")
    c.reload()
    c.wait_for_selector(".tiptap:has-text('uncertainty')")
    assert "uncertainty" in a.inner_text(".tiptap")
    print("PASS stale deletion cannot consume a concurrent insertion")

    c.wait_for_selector("#livePeers:has-text('Editing with')")
    c.context.set_offline(True)
    c.fill("#title", "Analysis with estimates")
    wait_storage(True)
    a.fill("#title", "Reviewed measurements")
    a.wait_for_function(
        "()=>document.querySelector('#saved').textContent.startsWith('Saved · v')"
    )
    c.context.set_offline(False)
    c.wait_for_selector("#keepLocal", timeout=15000)
    assert c.input_value("#title") == "Analysis with estimates"
    assert a.input_value("#title") == "Reviewed measurements"
    c.click("#keepLocal")
    c.wait_for_selector("#openPrivateDraft")
    c.reload()
    c.wait_for_function(
        "()=>document.querySelector('#title')?.value==='Reviewed measurements'"
    )
    c.wait_for_selector("#livePeers")
    print("PASS simultaneous title conflict kept both versions separate")

    a.click("#Share2")
    a.select_option("[name=access]", "private")
    a.click("#shareForm button")
    a.wait_for_selector("#linkResult:has-text('Private')")
    c.wait_for_selector(".tiptap[contenteditable=false]")
    assert not c.locator(".peerCaret, #livePeers").count()
    assert not c.locator("#save").is_visible()
    assert not a.locator(".peerCaret, #livePeers").count()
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

    from decks import exercise

    exercise(b, a, c)

    from checkpoint import exercise as catch_up

    catch_up(a, c)
