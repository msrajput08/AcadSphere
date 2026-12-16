"""Download the classroom edition and exercise it with the network disabled."""

from browser import *
from playwright.sync_api import expect

with sync_playwright() as w, tempfile.TemporaryDirectory() as scratch:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = b.new_page(viewport=dict(width=390, height=844))
    setup(p)
    go(p, "/simulations/")
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    with p.expect_download() as download:
        p.get_by_text("Download offline labs").click()
    file = Path(scratch) / download.value.suggested_filename
    download.value.save_as(file)
    assert file.read_bytes() == Path("classroom.html").read_bytes()
    print("PASS classroom download", file.stat().st_size, "bytes")
    c = b.new_context(offline=True, viewport=dict(width=390, height=844))
    p = c.new_page()
    setup(p)
    requests = []
    p.on("request", lambda req: requests.append(req.url))
    p.goto(file.as_uri())
    p.wait_for_selector("#plot svg")
    assert "58.394" in p.inner_text("#stats")
    assert p.evaluate("!localStorage.length&&!sessionStorage.length")
    p.click("#keep")
    p.fill("#p1", "30")
    p.click("#keep")
    assert "58.394" in p.inner_text(
        "#records li:first-child"
    ) and "58.394" not in p.inner_text("#records li:last-child")
    p.click("#undo")
    assert p.locator("li").count() == 1
    p.fill("#p1", "100")
    assert p.is_disabled("#keep") and p.locator("svg").count() == 0
    p.click("#reset")
    p.click("#play")
    expect(p.locator("#progress")).not_to_have_value("0")
    p.click("#play")
    p.click("#reset")
    names = p.locator("#model option").evaluate_all("options=>options.map(o=>o.value)")
    original = Path(__file__).with_name("original-labs.txt").read_text().splitlines()
    assert len(original) == 82 and set(original) <= set(names)
    additions = {"atomic-structure", "chemical-bonding"}
    assert len(names) == len(set(names)) == 87
    assert len(set(names) - additions) == 85
    assert set(names) - set(original) == {
        "binomial-distribution",
        "thin-lens-ray-diagram",
        "gravitational-field",
        *additions,
    }
    for name in names:
        p.select_option("#model", name)
        assert p.locator("#plot svg").count() == 1, (name, p.inner_text("#readout"))
        p.locator("#step").evaluate("el=>el.click()")
        assert (
            p.inner_text("#readout").strip() and p.locator("#series tbody tr").count()
        )
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), name
    assert not errors, errors
    assert requests == [file.as_uri()], requests
    assert not c.cookies()
    p.reload()
    assert not p.locator("#records li").count()
    p.select_option(
        "#model", "ohms-law" if "ohms-law" in names else "projectile-motion"
    )
    for width, height, theme in [
        (390, 844, "dark"),
        (768, 1024, "light"),
        (1366, 900, "light"),
    ]:
        p.set_viewport_size(dict(width=width, height=height))
        p.emulate_media(color_scheme=theme)
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
        p.click("#keep")
        p.evaluate("window.scrollTo(0,0)")
        p.screenshot(path=out / f"classroom-{width}.png", full_page=True)
        p.click("#undo")
    p.emulate_media(media="print")
    assert p.is_hidden("#step") and p.is_hidden("#model")
    assert p.evaluate(
        "getComputedStyle(document.querySelector('#inputs label'),'::after').content.includes('12')"
    )
    p.pdf(path=out / "classroom.pdf", format="A4")
    assert requests == [file.as_uri()] * 2, requests
    print(
        "PASS offline labs, 87 steps, local observations, reset, undo, print and zero subrequests"
    )
