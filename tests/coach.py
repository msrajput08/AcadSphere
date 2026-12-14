"""Exercise the on-device boundary with browser doubles. No language models required."""

from browser import *

with sync_playwright() as w:
    browser = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = browser.new_page()
    setup(p)
    go(p, "/tools/academic-report-maker/?new=1")
    p.locator(".tiptap").fill("Private paragraph outside the excerpt")
    p.evaluate("""()=>{
      window.inspectCoach={created:0,queries:[],closed:0,mode:"downloadable",usage:50};
      const log=window.inspectCoach;
      Object.defineProperty(window,"LanguageModel",{value:{
        availability:async()=>log.mode,
        create:async()=>{log.created++;return {
          measureInputUsage:async()=>log.usage,
          prompt:async s=>{log.queries.push(s);if(log.reject)throw Error();return '<img src=x>example'},
          destroy:()=>log.closed++
        }}
      }})
    }""")
    p.click("#coach")
    p.wait_for_selector("#coachForm")
    assert p.locator("#coachForm option").count() == 8
    p.fill("[name=excerpt]", "A short excerpt")
    p.click("#coachForm button")
    assert not p.evaluate("inspectCoach.created")

    def ask(msg):
        p.check("[name=agree]")
        p.click("#coachForm button")
        p.wait_for_selector("#suggestion:has-text('" + msg + "')")

    ask("unavailable")
    assert not p.evaluate("inspectCoach.created")
    p.evaluate("inspectCoach.mode='available'")
    ask("AI suggestion")
    assert p.locator("#suggestion img").count() == 0
    assert "Private paragraph" not in p.evaluate("inspectCoach.queries[0]")
    assert "A short excerpt" in p.evaluate("inspectCoach.queries[0]")
    p.evaluate("inspectCoach.usage=1050")
    ask("Shorten")
    p.evaluate("inspectCoach.usage=10;inspectCoach.reject=true")
    ask("unavailable")
    ask("unavailable")
    ask("Wait a minute")
    assert p.evaluate("inspectCoach.closed") == 4
    p.keyboard.press("Escape")
    p.wait_for_selector("#coachForm", state="detached")
    assert p.inner_text(".tiptap").strip() == "Private paragraph outside the excerpt"
    assert not errors, errors
    print(
        "PASS opt-in, excerpt boundary, local-only fallback, text rendering, caps and cleanup"
    )
