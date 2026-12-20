"""Exercise every published candidate against a disposable local database."""

import sys
from browser import *
from pathlib import Path
from subprocess import run
import csv

routes = [
    x["slug"]
    for x in csv.DictReader(Path("docs/page-map.csv").read_text().splitlines())
    if x["slug"].startswith("/templates/") and x["slug"] != "/templates/"
]
assert len(routes) == 19
report = []
with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = b.new_page(viewport={"width": 1366, "height": 900})
    setup(p)
    for index, route in enumerate(routes):
        go(p, route + "?new=1")
        outline = p.locator(".tiptap h2").all_text_contents()
        assert len(outline) >= 4
        p.click("#templateGuide")
        p.wait_for_selector("#sectionDraft textarea")
        p.locator("#sectionDraft textarea").evaluate_all(
            "els=>els.forEach((e,i)=>e.value='Section record '+i)"
        )
        p.click("#sectionDraft button.primary")
        text = (
            f"Control {index+1}. At 20 °C the mean of 1.41 mm and 1.43 mm is 1.42 mm."
        )
        html = p.locator(".tiptap").evaluate(
            """(el,s)=>{el.editor.chain().focus("end").insertContent("<p><strong>"+s+"</strong></p>").run();return el.editor.getHTML()}""",
            text,
        )
        data = dict(title=p.locator("#title").input_value(), html=html, format="docx")
        code = """from academy.convert_service import local
import json, base64, sys, io, zipfile
source=sys.stdin.buffer.read()
blob=local('export',source)
assert zipfile.ZipFile(io.BytesIO(blob)).testzip() is None
decoded=json.loads(local('import',json.dumps(dict(ext="docx",data=base64.b64encode(blob).decode())).encode()))
print(json.dumps([len(blob),decoded["html"]]))
"""
        result = run(
            [os.getenv("DJANGO_PYTHON", sys.executable), "-c", code],
            input=json.dumps(data).encode(),
            capture_output=True,
            check=True,
            timeout=26,
        )
        size, copy = json.loads(result.stdout)
        p.locator(".tiptap").evaluate("(el,s)=>el.editor.commands.setContent(s)", copy)
        assert p.locator(".tiptap h2").all_text_contents() == outline, route
        assert text in p.inner_text(".tiptap"), route
        assert p.locator(".tiptap h2").evaluate_all(
            "els=>els.map(e=>e.nextElementSibling.textContent)"
        ) == [f"Section record {i}" for i in range(len(outline))], (route, html[:750], copy[:800])
        assert p.locator(".tiptap strong").filter(has_text=text).count() == 1
        report.append([route, len(outline), size])
        print(route, len(outline), size, flush=True)
    assert not errors, errors
    print("Template copies passed", len(report), sum(x[1] for x in report), "headings")
    (out / "template-exports.json").write_text(json.dumps(report))
