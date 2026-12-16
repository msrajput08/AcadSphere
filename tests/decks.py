"""Two authenticated contexts, a guest viewer, and synthetic teaching material."""

from browser import base, errors, go, os, register, setup, shot, sync_playwright


def exercise(browser, a, c):
    def content(p, text):
        p.locator(".tiptap").evaluate(
            "(el,s) => el.editor.commands.setContent('<h2>'+s+'</h2>')", text
        )

    def share(access):
        a.click("#Share2")
        a.select_option("[name=access]", access)
        a.click("#shareForm button")
        if access == "private":
            a.wait_for_selector("#linkResult:has-text('Private')")
            result = None
        else:
            a.wait_for_selector("#linkResult input")
            result = a.input_value("#linkResult input").removeprefix(base)
        a.click("#X")
        return result

    def note(p, value):
        p.wait_for_function(
            "s => document.querySelector('#notes').value === s", arg=value
        )

    def saved_after(page, revision):
        page.wait_for_function(
            """v => {
          const text = document.querySelector('#saved').textContent;
          return text.includes('Saved') && Number(text.split('· v')[1]) > v;
        }""",
            arg=revision,
        )
        return int(page.inner_text("#saved").split("· v")[1])

    go(a, "/tools/academic-presentation/?new=1")
    a.fill("#title", "The cooling curve")
    content(a, "Temperature and time")
    a.fill("#notes", "Ask for a prediction")
    a.click("#addSlide")
    content(a, "Observation table")
    a.click("#save")
    a.wait_for_selector("#saved:has-text('v1')")
    link = share("edit")
    go(c, link)
    a.wait_for_selector("#livePeers:has-text('Alex')")
    c.wait_for_selector("#livePeers:has-text('Sam')")
    c.wait_for_selector("#livePeers:has-text('slide 2')")
    note(c, "Ask for a prediction")
    c.context.set_offline(True)
    content(c, "Ambient temperature")
    a.fill("#notes", "Explain the units")
    content(a, "Measurements in kelvin")
    revision = saved_after(a, 1)
    c.context.set_offline(False)
    revision = saved_after(c, revision)
    a.click("[data-slide='0']")
    a.wait_for_selector(".tiptap:has-text('Ambient temperature')")
    a.click("[data-slide='1']")
    note(a, "Explain the units")
    shot(a, "deck-live")
    c.reload()
    c.wait_for_selector(".tiptap:has-text('Ambient temperature')")
    c.click("[data-slide='1']")
    c.wait_for_selector(".tiptap:has-text('Measurements in kelvin')")
    note(c, "Explain the units")
    print(
        "PASS presentation convergence across slides, speaker notes, reconnect and reload"
    )
    c.context.set_offline(True)
    c.fill("#notes", "Compare slopes")
    a.click("#up")
    revision = saved_after(a, revision)
    c.context.set_offline(False)
    revision = saved_after(c, revision)
    note(a, "Compare slopes")
    assert "Measurements in kelvin" in c.inner_text(".tiptap")
    assert c.locator("[data-slide='0'].active").count()

    # Establish independent regions on the same slide. Force the second
    # participant to miss a complete polling cycle before either reconnects.
    def regions(page, heading, body):
        page.locator(".tiptap").evaluate(
            "(el,t) => el.editor.commands.setContent('<h2>'+t[0]+'</h2><p>'+t[1]+'</p>')",
            [heading, body],
        )

    # A remote deck just became the owner’s confirmed ancestor. Hold the
    # next idle response while a keystroke changes the installed slide.
    a.evaluate("""()=>{
        const original=window.fetch;
        const hold=new Promise(resolve=>window.releaseIdle=resolve);
        window.fetch=async (...args)=>{
          const response=await original(...args);
          if(!window.idleHeld && String(args[0]).includes('/api/sync') &&
             !JSON.parse(args[1].body).body){
              window.idleHeld=true;
              await hold;
          }
          return response;
        }
    }""")
    a.wait_for_function("()=>window.idleHeld===true")
    regions(a, "Measurements in kelvin", "Period")
    a.evaluate("window.releaseIdle()")
    revision = saved_after(a, revision)
    c.wait_for_selector(".tiptap p:has-text('Period')")
    c.evaluate("""()=>{
        const original=window.fetch;
        window.offlineWrites=0;
        window.fetch=(...args)=>{
            if(!navigator.onLine && String(args[0]).includes('/api/sync') && JSON.parse(args[1].body).body)window.offlineWrites++;
            return original(...args)
        }
    }""")
    c.context.set_offline(True)
    regions(c, "Measurements in kelvin", "Time and position")
    c.wait_for_selector("#saved:has-text('Reconnect to sync edits')")
    assert c.evaluate("!navigator.onLine && window.offlineWrites===0")
    regions(a, "Measurements in seconds", "Period")
    revision = saved_after(a, revision)
    c.context.set_offline(False)
    revision = saved_after(c, revision)
    for peer in (a, c):
        peer.wait_for_selector(".tiptap h2:has-text('Measurements in seconds')")
        peer.wait_for_selector(".tiptap p:has-text('Time and position')")
    assert c.evaluate("window.offlineWrites===0")
    print("PASS offline write suppression and two independent edits on one slide")
    # Both replace the same title while disconnected. Neither may be discarded.
    c.context.set_offline(True)
    content(c, "My independent observation")
    c.wait_for_selector("#saved:has-text('Reconnect to sync edits')")
    assert c.evaluate("!navigator.onLine && window.offlineWrites===0")
    content(a, "Agreed group observation")
    revision = saved_after(a, revision)
    c.context.set_offline(False)
    c.click("#keepLocal")
    c.wait_for_selector("#openPrivateDraft")
    path = c.get_attribute("#openPrivateDraft", "href")
    assert path.startswith("/tools/academic-presentation/")
    go(c, path)
    c.wait_for_selector(".tiptap:has-text('My independent observation')")
    note(c, "Compare slopes")
    c.click("[data-slide='1']")
    c.wait_for_selector(".tiptap:has-text('Ambient temperature')")
    go(c, link)
    c.wait_for_selector(".tiptap:has-text('Agreed group observation')")
    print(
        "PASS reorder preserves slide identity, conflicting titles recover as private decks"
    )
    c.context.set_offline(True)
    c.fill("#notes", "Pending after access change")
    # Simulate the owner's response arriving later than a whole poll interval.
    # A collaborator sees the revocation while the owner must keep control.
    a.evaluate("""()=>{
      const original=window.fetch;
      window.afterRotation=0;
      window.fetch=async(...args)=>{
        const route=String(args[0]);
        if(window.rotating && route.includes('/api/sync')) window.afterRotation++;
        const result=await original(...args);
        if(route.includes('/api/files') && JSON.parse(args[1].body).action==='share'){
          window.rotating=true;
          await new Promise(resolve=>setTimeout(resolve,1450));
          window.rotating=false;
        }
        return result;
      };
    }""")
    share("private")
    assert a.evaluate("window.afterRotation===0")
    assert a.is_visible("#Share2") and a.locator(".stage .tiptap").is_editable()
    c.context.set_offline(False)
    c.wait_for_selector("#keepLocal")
    assert c.locator("#notes").evaluate("n=>n.readOnly")
    assert not c.is_visible("#addSlide")
    viewer = browser.new_page(viewport={"width": 390, "height": 844})
    setup(viewer)
    go(viewer, share("view"))
    note(viewer, "Compare slopes")
    assert not viewer.is_visible("#remove") and not viewer.is_visible("#save")
    assert not viewer.locator(".tiptap").evaluate("el=>el.isContentEditable")
    assert not viewer.locator(".tiptap").is_editable()
    assert viewer.locator("#notes").evaluate("n=>n.readOnly")
    assert viewer.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    shot(viewer, "deck-guest")
    viewer.click("#present")
    screen = viewer.locator(".audience .screen")
    screen.wait_for()
    assert "Agreed group observation" in screen.inner_text()
    assert "Compare slopes" not in viewer.locator(".audience").inner_text()
    assert (
        viewer.locator(".audience .tiptap").get_attribute("contenteditable") == "false"
    )
    viewer.keyboard.press("ArrowRight")
    assert "Ambient temperature" in screen.inner_text()
    assert viewer.locator("[data-next]").is_disabled()
    viewer.click("[data-prev]")
    assert "Agreed group observation" in screen.inner_text()
    shot(viewer, "deck-present")
    viewer.click("[data-end]")
    screen.wait_for(state="detached")
    viewer.wait_for_function("()=>document.activeElement.id==='present'")
    print("PASS keyboard presentation, touch navigation, hidden notes and return focus")
    viewer.close()
    assert not errors, errors
    print("PASS presentation revocation and mobile read-only guest view")


if __name__ == "__main__":
    with sync_playwright() as w:
        b = w.chromium.launch(
            executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
        )
        exercise(b, register(b, "student"), register(b, "teacher"))
