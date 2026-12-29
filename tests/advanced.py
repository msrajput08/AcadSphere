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

    # Continuous text suggestions, a composed grapheme and an unsafe selection.
    p.click("#trackText")
    assert p.get_attribute("#trackText", "aria-pressed") == "true"

    def select_run(content, start, end):
        p.locator(".tiptap").evaluate(
            """(el,[html,start,end])=>{el.editor.chain().setContent(html).setTextSelection({from:start,to:end}).run();el.editor.view.focus()}""",
            [content, start, end],
        )

    select_run("<p>Short abstract</p>", 1, 6)
    p.keyboard.type("Longer")
    p.keyboard.press("Backspace")
    p.keyboard.press("Backspace")
    suggestions = p.locator(".tiptap [data-academic=revision]")
    assert suggestions.count() == 1, p.inner_html(".tiptap")
    assert suggestions.get_attribute("data-note") == "Long", p.inner_html(".tiptap")
    assert suggestions.get_attribute("data-target") == "Short"
    shot(p, "text-suggestions")
    p.click("#reviewText")
    p.click("[data-accept]")
    assert p.inner_text(".tiptap").strip() == "Long abstract"
    select_run("<p>Results</p>", 8, 8)
    p.keyboard.type(" here")
    assert suggestions.count() == 1, (p.inner_html(".tiptap"), errors)
    assert suggestions.get_attribute("data-note") == " here"
    p.click("#reviewText")
    p.click("[data-reject]")
    assert p.inner_text(".tiptap").strip() == "Results"
    select_run("<p>é</p>", 3, 3)
    p.keyboard.press("Backspace")
    assert suggestions.get_attribute("data-target") == "é", p.inner_html(".tiptap")
    p.click("#reviewText")
    p.click("[data-reject]")
    assert p.inner_text(".tiptap").strip() == "é"
    select_run("<p>Methods</p><p>Data</p>", 1, 12)
    p.keyboard.type("x")
    assert not suggestions.count() and "Methods" in p.inner_text(".tiptap")
    p.click("#trackText")
    assert p.get_attribute("#trackText", "aria-pressed") == "false"
    print(
        "PASS continuous typing, coalescing, replacement, deletion, rejection and paragraph boundary"
    )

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
    p.fill("#title", "Thermal study")
    p.click("#layoutBtn")
    p.fill("[name=header]", "{title} · {sectionPages}")
    p.click("#layout button")
    p.click("#previewPages")
    p.wait_for_selector("#pageTotal:has-text('Letter')")
    assert p.locator(".running").first.inner_text() == f"Thermal study · {count-1}"
    assert p.locator(".running").last.inner_text() == "Thermal study · 1"
    p.keyboard.press("Escape")
    print("PASS marked paragraphs, mixed section content, Letter and page fields")
    # Native page sizes in the generated PDF must agree with each editor section.
    p.click("#layoutBtn")
    p.click("#sectionDetails > summary")
    p.locator("#sectionDetails details summary").nth(1).click()
    p.select_option("[name=section1_paper]", "A4")
    p.fill("[name=section1_header]", "Appendix {section} of {title}")
    p.fill("[name=section1_right]", "17.5")
    p.fill("[name=section1_left]", "31")
    p.click("#layout button")
    p.click("#previewPages")
    p.wait_for_selector("#pageTotal:has-text('A4')")
    assert p.locator(".running").last.inner_text() == "Appendix 2 of Thermal study"
    assert p.locator(".printPage.usLetter").count() == count - 1
    assert p.locator(".printPage").last.evaluate(
        "el=>el.style.paddingLeft==='31mm'&&el.style.paddingRight==='17.5mm'"
    )
    p.locator(".printPage").last.scroll_into_view_if_needed()
    shot(p, "mixed-page-boundary")
    p.pdf(path=out / "sections.pdf", prefer_css_page_size=True, print_background=True)
    import sys, subprocess

    subprocess.run(
        [
            os.environ.get("DJANGO_PYTHON", sys.executable),
            "-c",
            """
import sys
from pypdf import PdfReader
pages=PdfReader(sys.argv[1]).pages
sizes=[(round(float(page.mediabox.width)),round(float(page.mediabox.height))) for page in pages]
assert len(sizes)==int(sys.argv[2]),sizes
assert all(abs(w-612)<2 and abs(h-792)<2 for w,h in sizes[:-1]),sizes
assert abs(sizes[-1][0]-595)<2 and abs(sizes[-1][1]-842)<2,sizes
assert "After" in pages[-1].extract_text()
""",
            str(out / "sections.pdf"),
            str(count),
        ],
        check=True,
    )
    p.keyboard.press("Escape")
    p.click("#layoutBtn")
    p.click("#sectionDetails > summary")
    p.locator("#sectionDetails details summary").nth(1).click()
    assert p.input_value("[name=section1_right]") == "17.5"
    p.fill("[name=section1_right]", "")
    p.fill("[name=section1_left]", "")
    p.fill("[name=section1_header]", "")
    p.select_option("[name=section1_paper]", "")
    p.click("#layout button")
    print(
        "PASS section overrides, mixed native A4 and Letter PDF media boxes, running text and margin reset"
    )

    p.click("#layoutBtn")
    p.fill("[name=margin]", "24")
    p.click("#sectionDetails > summary")
    p.locator("#sectionDetails details summary").nth(1).click()
    p.fill("[name=section1_left]", "31")
    p.fill("[name=section1_bottom]", "20")
    p.fill("[name=section1_header]", "Appendix")
    p.select_option("[name=section1_paper]", "A4")
    p.check("[name=unifyMargins]")
    assert "remove 2 custom margins in section 2" in p.inner_text("#marginReport")
    assert p.locator("[name=section1_left]").is_disabled()
    p.uncheck("[name=unifyMargins]")
    assert p.input_value("[name=section1_left]") == "31"
    p.check("[name=unifyMargins]")
    p.click("#layout button.primary")
    p.click("#previewPages")
    p.wait_for_selector("#pageTotal:has-text('A4')")
    assert p.locator(".printPage").evaluate_all(
        "pages=>pages.length>1 && pages.every(el=>['Left','Right','Top','Bottom'].every(k=>el.style['padding'+k]==='24mm'))"
    )
    assert p.locator(".running").last.inner_text() == "Appendix"
    p.keyboard.press("Escape")
    p.click("#layoutBtn")
    assert p.input_value("[name=section1_left]") == ""
    assert p.input_value("[name=section1_bottom]") == ""
    assert p.input_value("[name=section1_paper]") == "A4"
    p.click("#sectionDetails > summary")
    p.locator("#sectionDetails details summary").nth(1).click()
    p.fill("[name=section1_header]", "")
    p.select_option("[name=section1_paper]", "")
    p.click("#layout button.primary")
    print("PASS one-step margin correction across mixed page sizes")

    p.locator(".tiptap").evaluate(
        """el=>el.editor.chain().setContent('<p>Calibration </p>').focus('end').run()"""
    )
    add(17)
    p.fill("[name=note]", "Instrument check")
    p.click("#subnote")
    p.keyboard.insert_text("Second reading")
    p.click("#subnote")
    p.keyboard.insert_text("Uncertainty <0.3 mm")
    p.click("#promptForm .primary")
    detail = "#bottomNotes .subnotes .subnotes li"
    assert p.inner_text(detail) == "Uncertainty <0.3 mm"
    edit = p.get_by_role("button", name="Edit footnote 1")
    edit.click()
    assert (
        p.input_value("[name=note]")
        == "Instrument check\n  Second reading\n    Uncertainty <0.3 mm"
    )
    p.fill("[name=note]", "Rechecked\n  Correction applied")
    p.click("#promptForm .primary")
    assert "Correction applied" in p.inner_text("#bottomNotes")
    edit.click()
    p.click("#deleteNote")
    assert p.locator("#bottomNotes li").count() == 0
    p.click("#Undo2")
    edit.wait_for()
    assert "Correction applied" in p.inner_text("#bottomNotes")
    p.click("#Redo2")
    assert not p.locator("#bottomNotes li").count()
    p.click("#Undo2")
    assert "Correction applied" in p.inner_text("#bottomNotes")
    p.locator(".tiptap").evaluate(
        "el=>el.editor.commands.setTextSelection({from:1,to:12})"
    )
    p.keyboard.press("Control+b")
    assert "Calibration" in p.inner_text(".tiptap strong")
    p.keyboard.press("Control+z")
    assert not p.locator(".tiptap strong").count()
    assert "Correction applied" in p.inner_text("#bottomNotes")
    p.keyboard.press("Control+Shift+z")
    assert "Calibration" in p.inner_text(".tiptap strong")
    print(
        "PASS nested note authoring, correction, removal, toolbar and keyboard undo and redo"
    )

    rows = "".join(
        f'<tr><td rowspan="2"><p>Sample {i}</p></td><td><p>Top {i}</p></td></tr><tr><td><p>Bottom {i}<span data-academic="footnote" data-note="Group {i}&#10;  Check {i}">{i+2}</span></p></td></tr>'
        for i in range(24)
    )
    rich = (
        "<p><strong>"
        + "reading " * 710
        + '</strong><span data-academic="footnote" data-note="Tolerance">1</span><em>'
        + "measurement " * 645
        + "</em></p><table><tr><th>Sample</th><th>Value</th></tr>"
        + rows
        + "</table>"
    )
    p.locator(".tiptap").evaluate(
        "(el,html)=>el.editor.commands.setContent(html)", rich
    )
    p.click("#previewPages")
    p.wait_for_selector("#pageTotal:has-text('Letter')")
    assert not p.locator(".oversize").count()
    sheets = p.locator(".printPage").evaluate_all("""pages=>pages.map(page=>({
          text:page.querySelector('.reading').textContent,
          markers:[...page.querySelectorAll('.reading [data-academic=footnote]')].map(x=>x.dataset.note.split('\\n')[0]),
          notes:[...page.querySelectorAll('.pageNotes>li')].map(li=>li.firstChild.textContent),
          rows:[...page.querySelectorAll('td[rowspan]')].map(cell=>[cell.textContent,cell.parentElement.nextElementSibling?.textContent]),
          header:page.querySelector("th")?.textContent
    }))""")
    assert len(sheets) >= 4
    content = "".join(sheet["text"] for sheet in sheets)
    assert content.count("reading") == 710 and content.count("measurement") == 645
    assert sum(len(sheet["notes"]) for sheet in sheets) == 25
    for sheet in sheets:
        assert sheet["notes"] == sheet["markers"], sheet
        if sheet["rows"]:
            assert sheet["header"] == "Sample"
            for title, other in sheet["rows"]:
                assert other and other.startswith("Bottom " + title.split()[1]), sheet
    assert sum(len(sheet["rows"]) for sheet in sheets) == 24
    assert p.locator(".printPage .subnotes").count() == 24
    p.keyboard.press("Escape")
    print(
        "PASS annotated paragraph and merged table pagination",
        len(sheets),
        "pages with 25 matching notes",
    )
    # No Playwright round trip between click and inspection. A wait until
    # the following frame would hide a lost first keystroke.
    focus = p.evaluate(
        """() => ["Undo2","Redo2","Bold","Italic","Underline"].map(id => {
        const control=document.getElementById(id)
        control.focus()
        if(document.activeElement!==control) throw Error("Unfocusable button "+id)
        control.click()
        return [id, document.activeElement.matches(".tiptap")]
    })"""
    )
    assert all(focused for _, focused in focus), focus
    print("PASS all five toolbar controls return focus in the same event")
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
    from presentation_export import check as check_slides

    check_slides(b)
    from editor_resilience import check as check_editor

    check_editor(b)
    b.close()
