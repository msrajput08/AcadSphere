"""Test the instructors' diagram exports and their numerical alternatives."""

from browser import *
from xml.etree import ElementTree as ET

with sync_playwright() as w:
    browser = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = browser.new_page(viewport={"width": 1366, "height": 900})
    setup(p)
    for name in [
        "thin-lens-ray-diagram",
        "dc-circuit-builder",
        "molecular-geometry",
        "hr-diagram",
        "light-reflection",
        "cell-structure",
        "ionic-bond",
        "binary-tree",
        "binary-search-tree",
        "binary-heap",
        "linked-list",
        "queue",
        "stack",
        "newtons-laws",
        "binary-star-orbit",
        "spherical-mirror",
        "complex-plane",
    ]:
        go(p, "/simulations/" + name + "/")
        expect = p.locator("#plot svg")
        expect.wait_for()
        if name == "molecular-geometry":
            p.select_option("#p0", "3")
            assert "Octahedral" in p.inner_text("#stats")
            p.select_option("#p0", "2")
        if name == "dc-circuit-builder":
            p.fill("#p1", "80+20,200,100+100")
            assert "240 mA" in p.inner_text("#stats")
        before = expect.get_attribute("aria-label")
        p.click("#step")
        assert before != expect.get_attribute("aria-label")
        with p.expect_download() as dl:
            p.click("#svg")
        svg = ET.fromstring(dl.value.path().read_bytes())
        assert svg.attrib["aria-label"] == expect.get_attribute("aria-label")
        with p.expect_download() as dl:
            p.click("#png")
        assert dl.value.path().read_bytes().startswith(b"\x89PNG")
        p.evaluate("scrollTo(0,0)")
        shot(p, name)
        p.set_viewport_size(dict(width=390, height=844))
        p.click("#theme")
        shot(p, name + "-mobile")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.click("#stage summary")
        p.click("#record")
        assert p.locator("#recorded tr").count() >= 2
        p.click("#theme")
        p.set_viewport_size(dict(width=1366, height=900))
        print("PASS", name)
    p.click("#send")
    p.wait_for_selector(".tiptap img")
    assert "Complex Number" in p.inner_text(".tiptap")
    assert not errors, errors
