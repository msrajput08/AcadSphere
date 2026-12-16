"""Exercise navigation, typography, layout and real edits in secondary engines."""

from browser import *

routes = [
    "/",
    "/tools/",
    "/templates/research-paper/",
    "/tools/academic-report-maker/?new=1",
    "/tools/academic-presentation/",
    "/tools/assignment-requirement-checker/",
    "/simulations/projectile-motion/",
    "/tools/citation-generator/",
    "/pricing/",
    "/account/",
    "/simulations/atomic-structure/",
    "/simulations/chemical-bonding/",
]
with sync_playwright() as w:
    for name in os.getenv("ENGINES", "firefox,webkit").split(","):
        browser = getattr(w, name).launch()
        page = browser.new_page()
        setup(page)
        page.set_default_timeout(15000)
        for width, height in ((390, 844), (768, 1024), (1366, 900)):
            page.set_viewport_size({"width": width, "height": height})
            for i, path in enumerate(routes):
                go(page, path)
                if "academic-report-maker" in path:
                    page.locator(".tiptap").click()
                    page.keyboard.type("Data and methods")
                    assert "Data and methods" in page.inner_text(".tiptap")
                for theme in ["light", "dark"]:
                    if page.evaluate("document.documentElement.dataset.theme") != theme:
                        page.click("#theme")
                    page.wait_for_function(
                        "theme=>document.documentElement.dataset.theme===theme",
                        arg=theme,
                    )
                    overflow = page.evaluate(
                        "document.documentElement.scrollWidth - innerWidth"
                    )
                    assert overflow <= 1, (name, width, path, theme, overflow)
                    page.screenshot(path=out / f"view-{name}-{width}-{i}-{theme}.png")
                page.click("#theme")
            print("PASS", name, width, "light/dark", len(routes), "routes")
        assert not errors, errors
        browser.close()
