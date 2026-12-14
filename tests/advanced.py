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
    p.keyboard.press("Control+k")
    assert p.locator("#layout").is_visible(), "Do not replace an active dialog"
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
    p.click("#layoutBtn")
    p.select_option("[name=paper]", "Letter")
    p.fill("[name=header]", "Part {section}")
    p.fill("[name=footer]", "Page {page} of {pages}")
    p.click("#layout button")
    p.locator(".tiptap").evaluate(
        """el=>el.editor.commands.setContent('<p><b>'+('study '.repeat(1200))+'</b><i>last</i></p><p>Before<span data-academic="section">Section break</span>After</p>')"""
    )
    p.click("#previewPages")
    p.wait_for_selector("#pageTotal:has-text('Letter')")
    count = p.locator(".printPage.usLetter").count()
    assert count >= 3 and p.locator(".printPage strong").count() > 1
    assert (
        p.locator(".printPage .reading")
        .evaluate_all("els=>els.map(x=>x.textContent).join('')")
        .count("study")
        == 1200
    )
    assert "Before" in p.locator(".printPage").nth(count - 2).inner_text()
    assert "After" in p.locator(".printPage").last.inner_text()
    assert p.locator(".running").last.inner_text() == "Part 2"
    assert p.locator(".folio").first.inner_text() == f"Page 1 of {count}"
    assert p.locator(".folio").last.inner_text() == f"Page {count} of {count}"
    p.keyboard.press("Escape")
    print("PASS marked paragraphs, mixed section content, Letter and page fields")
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
    p.set_viewport_size({"width": 390, "height": 844})
    p.keyboard.press("Control+k")
    search = p.locator("dialog input")
    assert search.evaluate("(el)=>document.activeElement===el")
    p.click("#results button:has-text('Show more results')")
    assert p.locator("#results > a").count() > 16
    search.fill("zzzz-nothing-matches")
    assert p.inner_text("#findCount") == "No matches"
    before = p.evaluate("document.documentElement.dataset.theme")
    search.fill("switch theme")
    p.keyboard.press("Enter")
    assert p.evaluate("document.documentElement.dataset.theme") != before
    p.keyboard.press("Control+k")
    search.fill("physics lens diagram")
    assert p.inner_text("#findCount") == "1 result"
    p.keyboard.press("ArrowDown")
    assert (
        p.locator("#results a:focus").get_attribute("href")
        == "/simulations/thin-lens-ray-diagram/"
    )
    assert p.locator("dialog").evaluate("el=>el.scrollWidth<=el.clientWidth")
    shot(p, "palette")
    p.keyboard.press("ArrowUp")
    assert search.evaluate("(el)=>document.activeElement===el")
    p.keyboard.press("Enter")
    p.wait_for_url("**/simulations/thin-lens-ray-diagram/")
    assert not errors, errors
    print(
        "PASS phone keyboard commands, focus, active form preservation and subject search"
    )
    b.close()
