"""Opt-in image repairs and failures of device storage in real browser contexts."""

from browser import go, setup, errors
from playwright.sync_api import expect


def check(browser):
    p = browser.new_page(viewport={"width": 390, "height": 844})
    setup(p)
    go(p, "/tools/academic-report-maker/?new=1")
    p.locator(".tiptap").evaluate("""el=>{
      const src=document.createElement('canvas').toDataURL();
      el.editor.commands.setContent('<p><a href="https://example.org">Click here</a></p>'+
        '<img alt="chart.png" data-plot="example" src="'+src+'"><p>Figure 1. Distance</p>');
    }""")

    def open_list():
        p.click("#insert")
        p.get_by_role("button", name="Image descriptions", exact=True).click()
        p.wait_for_selector("#descriptions textarea")

    open_list()
    expect(p.locator("#descriptions")).to_contain_text("Generic label")
    assert p.locator("dialog").evaluate("el=>el.scrollWidth<=el.clientWidth")
    desc = "Distance rises from 0 to 4 m over 2 s."
    p.fill("#descriptions textarea", desc)
    p.click("#descriptions button.primary")
    expect(p.locator(".tiptap img")).to_have_attribute("alt", desc)
    expect(p.locator(".tiptap img")).to_have_attribute("data-plot", "example")
    p.locator(".tiptap").press("Control+z")
    expect(p.locator(".tiptap img")).to_have_attribute("alt", "chart.png")
    open_list()
    p.fill("#descriptions textarea", "A newer label")
    p.locator(".tiptap").evaluate(
        "el=>el.editor.commands.insertContentAt(0,'<p>Changed</p>')"
    )
    p.click("#descriptions button.primary")
    expect(p.locator("#error")).to_contain_text("document changed")
    p.keyboard.press("Escape")
    p.click("#check")
    p.wait_for_url("**/tools/assignment-requirement-checker/")
    expect(p.locator("#findings")).to_contain_text("Image description quality")
    expect(p.locator("#findings")).to_contain_text("Link purpose")
    p.close()

    p = browser.new_page()
    setup(p)
    p.add_init_script("""
        for (const key of ["localStorage","sessionStorage"])
          Object.defineProperty(window,key,{get(){throw new DOMException("Storage disabled","SecurityError")}});
    """)
    go(p, "/tools/academic-report-maker/?new=1")
    p.click("#theme")
    assert p.evaluate("document.documentElement.dataset.theme") == "dark"
    p.locator(".tiptap").fill("Keep this draft")
    p.click("#save")
    expect(p.locator("#saved")).to_contain_text("Unsaved")
    expect(p.locator("#message")).to_contain_text("Cannot save")
    p.click("#export")
    with p.expect_download() as event:
        p.click("[data-export=txt]")
    assert "Keep this draft" in event.value.path().read_text()
    p.close()
    assert not errors, errors
    print(
        "PASS mobile descriptions, undo, concurrent change, manual link checks and blocked storage recovery"
    )
