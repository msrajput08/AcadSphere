"""Exercise every published candidate against a disposable local database."""

import sys
from browser import *
from xml.etree import ElementTree as ET
from pathlib import Path
from PIL import Image
import csv, io

routes = [
    x["slug"]
    for x in csv.DictReader(Path("docs/page-map.csv").read_text().splitlines())
    if x["slug"].startswith("/simulations/") and x["slug"] != "/simulations/"
]
assert len(routes) == 87
with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = b.new_page(viewport={"width": 1366, "height": 900})
    setup(p)
    p.context.grant_permissions(["clipboard-read", "clipboard-write"], origin=base)
    rows = []
    for i, path in enumerate(routes):
        go(p, path)
        p.wait_for_selector("#plot svg")
        p.locator("#config").evaluate("el=>el.click()")
        href = p.locator("#saved a").get_attribute("href")
        assert href.startswith(path + "?v=")
        p.locator("#link").evaluate("el=>el.click()")
        p.wait_for_function(
            "async u=>await navigator.clipboard.readText()===u", arg=base + href
        )
        first = p.locator("#frame").inner_text()
        go(p, href)
        assert p.locator("#frame").inner_text() == first
        p.click("#Maximize")
        p.wait_for_selector("#Maximize[aria-pressed=true]")
        p.click("#Maximize")
        p.wait_for_selector("#Maximize[aria-pressed=false]")
        p.locator("#step").evaluate("el=>el.click()")
        files = {}
        for fmt in ("svg", "png", "csv"):
            with p.expect_download() as dl:
                p.locator("#" + fmt).evaluate("el=>el.click()")
            files[fmt] = dl.value.path().read_bytes()
        svg = ET.fromstring(files["svg"])
        assert svg.tag.endswith("svg") and svg.attrib["aria-label"].strip(), path
        assert "NaN" not in files["svg"].decode(), path
        png = Image.open(io.BytesIO(files["png"]))
        assert (
            png.format == "PNG"
            and png.width >= 320
            and png.convert("L").getextrema()[0] < 200
        ), path
        table = list(csv.reader(io.StringIO(files["csv"].decode())))
        assert (
            len(table) > 2
            and table[0][0].startswith("Simulated")
            and all(len(r) == len(table[1]) for r in table[2:])
        ), (path, len(table))
        p.evaluate(
            "localStorage.removeItem('draft-guest/tools/academic-report-maker/')"
        )
        p.locator("#send").evaluate("el=>el.click()")
        p.wait_for_selector(".tiptap img")
        title = p.inner_text(".tiptap h1")
        assert title == table[0][0], (title, table[0][0])
        assert p.locator(".tiptap img").get_attribute("alt") == title
        assert p.locator(".tiptap img").evaluate(
            "el=>el.decode().then(()=>el.naturalWidth>=320)"
        )
        assert p.locator(".tiptap h2").all_text_contents() == [
            "Objective",
            "Method",
            "Results",
            "Discussion",
            "Conclusion",
        ]
        assert p.locator(".tiptap tr").count() >= 2
        assert not errors, errors
        rows.append([path, title, len(table) - 2, len(files["svg"]), len(files["png"])])
        print(i + 1, path, rows[-1][2:], flush=True)
    (out / "simulation-exports.json").write_text(json.dumps(rows))
    print(
        "PASS",
        len(rows),
        "simulations to CSV, SVG, PNG and report",
        sum(z[2] for z in rows),
        "data rows",
    )
