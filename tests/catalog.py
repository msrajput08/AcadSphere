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
        if path == "/simulations/insertion-sort/":
            p.fill("#p0", "4,3,2,1")
            p.click("#step")
            assert "Comparisons 1" in p.inner_text("#frame")
            assert "Time O(n²)" in p.inner_text("#algorithmCost")
            p.click("#algorithmCost summary")
            p.wait_for_selector("#sortRows tbody tr")
            assert p.locator("#sortRows tbody tr").count() == 5
            row = p.locator("#sortRows tbody tr").filter(has_text="Insertion")
            assert row.locator("td").all_text_contents()[1:3] == ["6", "12"]
            with p.expect_download() as event:
                p.click("#algorithmCost button")
            report = event.value.path().read_text()
            assert "4,3,2,1" in report and "Merge Sort" in report
            p.fill("#p0", "invalid")
            assert not p.inner_text("#algorithmCost")
            p.click("#reset")
        if path.startswith("/templates/") and path != "/templates/":
            assert p.locator(".tiptap h2").count() >= 4, path
            p.click("#templateGuide")
            p.wait_for_selector("#sectionDraft textarea")
            assert (
                p.locator("dialog li").all_text_contents()
                == p.locator(".tiptap h2").all_text_contents()
            )
            assert "Drafting aid only" in p.inner_text("dialog")
            notes = p.locator("#sectionDraft textarea")
            assert notes.count() == p.locator(".tiptap h2").count()
            prompts = notes.evaluate_all(
                "els=>els.map(e=>e.parentElement.textContent.trim())"
            )
            assert min(map(len, prompts)) > 20 and len(set(prompts)) == len(
                prompts
            ), path
            p.keyboard.press("Escape")
            p.click("#templateGuide")
            p.wait_for_selector("#sectionDraft textarea")
            notes.evaluate_all("els=>els.forEach((e,i)=>e.value='Trial <b>'+i+'</b>')")
            p.click("#sectionDraft button.primary")
            readings = p.locator(".tiptap h2").evaluate_all(
                "hs=>hs.map(h=>h.nextElementSibling.textContent)"
            )
            assert readings == [f"Trial <b>{i}</b>" for i in range(len(prompts))], (
                path,
                readings,
            )
            p.click("#templateGuide")
            p.wait_for_selector("#sectionDraft textarea")
            assert f"{len(prompts)} of {len(prompts)}" in p.inner_text("dialog"), (
                path,
                p.inner_text("dialog")[:420],
            )
            notes.first.fill("An additional line")
            p.click("#sectionDraft button.primary")
            assert "Trial <b>0</b>" in p.inner_text(".tiptap")
            assert "An additional line" in p.inner_text(".tiptap")
            p.locator(".tiptap").press("Control+z")
            assert "An additional line" not in p.inner_text(".tiptap")
            assert "Trial <b>0</b>" in p.inner_text(".tiptap")
            p.click("#buildSection")
            target = p.input_value("#buildRows [name=destination]")
            fields = p.locator("#entries input")
            headers = fields.evaluate_all(
                "els=>els.map(e=>e.parentElement.textContent.trim())"
            )
            fields.evaluate_all(
                "els=>els.forEach((e,i)=>e.value=e.type==='number'?String(i+1):'Data '+i)"
            )
            p.click("#buildRows button.primary")
            p.wait_for_selector(".tiptap table")
            assert p.locator(".tiptap table th").all_text_contents() == headers, path
            assert p.locator(".tiptap table td").first.inner_text() == "Data 0", path
            assert (
                p.locator(".tiptap table").evaluate(
                    "el=>el.closest('.tableWrapper')?.previousElementSibling?.textContent || el.previousElementSibling?.textContent"
                )
                == target
            ), (path, p.inner_html(".tiptap")[:800])
            assert "Trial <b>0</b>" in p.inner_text(".tiptap")
        if path == "/tools/equation-editor/":
            p.wait_for_selector("#preview .katex")
            p.keyboard.press("Escape")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), path
        assert not errors, errors
    print("Passed", len(paths), "public pages, lab controls and outlines")
