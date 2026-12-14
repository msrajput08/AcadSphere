"""Check all six scenes in the stand-alone offline walkthrough."""

from browser import *

with sync_playwright() as w:
    browser = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = browser.new_page()
    setup(p)
    p.goto(Path("docs/pitch.html").resolve().as_uri())
    assert p.locator("nav button").count() == 6
    for width in [1366, 768, 390]:
        p.set_viewport_size({"width": width, "height": 900})
        for i, btn in enumerate(p.locator("nav button").all()):
            btn.focus()
            p.keyboard.press("Enter")
            assert p.locator("article:visible").count() == 1
            assert btn.get_attribute("aria-pressed") == "true"
            assert p.locator("article:visible img").evaluate(
                "img=>img.naturalWidth>0 && img.alt.length>0"
            )
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
            if i == 0:
                p.screenshot(path=out / f"tour-{width}.png")
    p.emulate_media(media="print")
    assert p.locator("article:visible").count() == 6
    assert not errors, errors
    print("PASS offline demonstration at three widths, keyboard selection and print")
