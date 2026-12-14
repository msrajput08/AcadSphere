"""Review revisions, reuse saved styles and review a raster submission."""

from browser import *
from PIL import Image, ImageDraw, ImageFont
from io import BytesIO

with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = b.new_page(viewport={"width": 1366, "height": 900})
    setup(p)
    go(p, "/tools/academic-report-maker/?new=1")
    p.click("#layoutBtn")
    p.fill("[name=saveName]", "Department thesis")
    p.fill("[name=margin]", "31")
    p.click("#layout button")
    p.click("#layoutBtn")
    p.fill("[name=margin]", "10")
    p.select_option("[name=profileName]", label="Custom · Department thesis")
    assert p.input_value("[name=margin]") == "31"
    p.click("#layout button")

    def add(i):
        p.click("#insert")
        p.click(f"[data-act='{i}']")

    for decision, expect in [("reject", "Short"), ("accept", "Long")]:
        p.locator(".tiptap").evaluate(
            """el=>el.editor.chain().setContent('<p>Short abstract</p>').setTextSelection({from:1,to:6}).run()"""
        )
        add(23)
        p.fill("[name=suggestion]", "Long")
        p.click("#promptForm button")
        p.wait_for_selector(".tiptap [data-academic=revision]")
        if decision == "reject":
            with zipfile.ZipFile(export(p, "docx")) as z:
                xml = z.read("word/document.xml")
                assert b"<w:ins " in xml and b"<w:del " in xml
        add(24)
        p.click(f"[data-{decision}]")
        assert p.locator(".tiptap").inner_text().strip() == expect + " abstract"
        p.keyboard.press("Escape")
    print("PASS reusable styles, accept/reject and Word revisions")
    go(p, "/tools/assignment-requirement-checker/")
    scan = Image.new("RGB", (1200, 800), "white")
    ImageDraw.Draw(scan).text(
        (56, 78),
        "Academic report 735",
        font=ImageFont.truetype("DejaVuSans.ttf", 65),
        fill="black",
    )
    pdf = BytesIO()
    scan.save(pdf, format="PDF", resolution=150)
    p.set_input_files(
        "[name=file]",
        dict(name="coursework.pdf", mimeType="application/pdf", buffer=pdf.getvalue()),
    )
    p.wait_for_selector("#findings:has-text('OCR review required')", timeout=20000)
    assert "Academic report 735" in p.input_value("[name=work]")
    shot(p, "scan-review")
    p.fill("[name=work]", "Revised submission")
    assert "Recheck" in p.inner_text("#findings")
    assert not errors, errors
    print("PASS scanned submission, uncertainty and invalidated evidence")
    b.close()
