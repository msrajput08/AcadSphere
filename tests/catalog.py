"""Exercise every sitemap route in real Chromium. No service credentials needed."""

from browser import *
from urllib.request import build_opener, ProxyHandler
from xml.etree import ElementTree

urls = ElementTree.fromstring(
    build_opener(ProxyHandler({})).open(base + "/sitemap.xml").read()
)
paths = [x.text.removeprefix(base) for x in urls.iter() if x.tag.endswith("loc")]
with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = b.new_page(viewport=dict(width=1280, height=850))
    setup(p)
    seen = set()
    for path in paths:
        go(p, path)
        assert (
            p.locator("link[rel=canonical]").get_attribute("href") == base + path
        ), path
        assert p.title() not in seen, path
        seen.add(p.title())
        assert (
            not p.locator("#app").count() or p.locator("#app").inner_text().strip()
        ), path
        if path == "/":
            p.wait_for_selector("#plot svg")
            assert "58.394" in p.inner_text("#stats")
            assert p.inner_text("#stats").strip()
        if path.startswith("/simulations/") and path != "/simulations/":
            p.wait_for_selector("#plot svg")
            assert "Try the default inputs" in p.inner_text(".tips")
            p.click("#step")
            p.click("#reset")
            assert p.input_value("#progress") == "0"
            p.click("#stage summary")
            p.click("#record")
            assert p.locator("#recorded tr").count() > 1, path
        if path.startswith("/templates/") and path != "/templates/":
            assert p.locator(".tiptap h2").count() >= 4, path
            p.click("#templateGuide")
            assert (
                p.locator("dialog li").all_text_contents()
                == p.locator(".tiptap h2").all_text_contents()
            )
            p.keyboard.press("Escape")
        if path == "/tools/equation-editor/":
            p.wait_for_selector("#preview .katex")
            p.keyboard.press("Escape")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), path
        assert not errors, errors
    print("Passed", len(paths), "public pages, lab controls and outlines")
