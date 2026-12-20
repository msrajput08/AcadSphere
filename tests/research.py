"""A single saved paper from worksheet and source import through review and export."""

from io import BytesIO
from xml.etree import ElementTree as ET
import json, re, zipfile

from openpyxl import Workbook
from playwright.sync_api import expect
from browser import go, base, out, shot


def research_flow(p):
    p.set_default_timeout(16000)
    p.set_viewport_size(dict(width=390, height=844))
    go(p, "/tools/scientific-graph-maker/")
    csv_file = dict(
        name="motion.csv",
        mimeType="text/csv",
        buffer=b"Trial,Distance (m),Time (s)\nA,0,0\nB,5,1\nC,10,2\nD,15,3\nE,20,4",
    )
    p.set_input_files("[name=data]", csv_file)
    p.wait_for_selector("#applyData")
    assert p.is_checked("[name=hasHeader]")
    assert p.is_disabled("#csv") and p.is_disabled("#send")
    p.select_option("[name=horizontal]", "2")
    assert p.is_disabled("#applyData")
    p.select_option("[name=vertical]", "1")
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    p.click("#applyData")
    assert p.input_value("[name=x]") == "Time (s)"
    assert p.input_value("[name=y]") == "Distance (m)"
    assert p.input_value("[name=pairs]") == "0,0\n1,5\n2,10\n3,15\n4,20"
    assert (
        "Distance (m)" in p.text_content("#result")
        and p.locator("#result tr").count() == 6
    )
    p.fill("[name=pairs]", "0,0\n1,")
    assert all(p.is_disabled("#" + key) for key in ("send", "png", "svg", "csv"))
    p.click("#run")
    expect(p.locator("#result")).to_contain_text("Row 2, column 2")
    stream = BytesIO()
    book = Workbook()
    for row in [
        ["Time (s)", "Distance (m)"],
        [0, 0],
        [1, 5],
        [2, 10],
        [3, 15],
        [4, 20],
    ]:
        book.active.append(row)
    book.save(stream)
    xlsx = dict(
        name="measurements.xlsx",
        mimeType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer=stream.getvalue(),
    )
    p.set_input_files("[name=data]", xlsx)
    p.click("#applyData")
    with p.expect_download() as pic:
        p.click("#png")
    png = pic.value.path().read_bytes()
    assert png.startswith(b"\x89PNG")
    with p.expect_download() as data:
        p.click("#csv")
    assert '"4","20"' in data.value.path().read_text()
    print("PASS mapped CSV and XLSX, stale export prevention, PNG and CSV")
    p.set_viewport_size(dict(width=1366, height=960))
    go(p, "/templates/research-paper/")
    p.fill("#title", "Constant velocity measurements")

    def para(n):
        p.locator(".tiptap h2").nth(n).locator("xpath=following-sibling::p[1]").click()

    def add(n):
        p.click("#insert")
        p.click(f'[data-act="{n}"]')

    para(0)
    p.keyboard.type("An illustrative dataset covers twenty metres in four seconds.")
    para(1)
    p.keyboard.type("Our comparison uses a historical account of motion. ")
    p.click("#cite")
    p.get_by_text("Import BibTeX or RIS", exact=True).click()
    p.fill(
        "[name=records]",
        "@book{newton1687, title={Principia},author={Newton, Isaac},year={1687}}",
    )
    p.click("#importRefs button")
    p.click("[data-cite]")
    p.click("#cite")
    identity = p.locator(".tiptap [data-academic=citation]").get_attribute(
        "data-target"
    )
    p.click("#use")
    p.click("#cite")
    p.fill("#sourceSearch", "unknown")
    assert p.locator("[data-source-index]:visible").count() == 0
    p.fill("#sourceSearch", "newton 1687")
    p.click("[data-edit-source]")
    p.fill("#editSource [name=title]", "Philosophiae Naturalis Principia Mathematica")
    p.click("#editSource button.primary")
    expect(p.locator("#referenceNotice")).to_contain_text("updated")
    p.keyboard.press("Escape")
    assert (
        identity
        and p.locator(".tiptap [data-academic=citation]").get_attribute("data-target")
        == identity
    )
    assert "Mathematica" in p.inner_text(".tiptap [data-academic=bibliography]")
    assert "Newton" in p.inner_text(".tiptap")
    para(2)
    p.keyboard.type("Sample distance at one-second intervals. ")
    add(0)
    p.fill("#math textarea", "d=v t")
    p.click("#math button")
    p.wait_for_selector(".tiptap .katex")
    para(3)
    add(1)
    p.set_input_files(
        "[name=image]", dict(name="graph.png", mimeType="image/png", buffer=png)
    )
    p.fill("[name=alt]", "Distance rises by five metres every second.")
    p.fill("[name=caption]", "Constant speed over four seconds")
    p.click("#promptForm button")
    image = p.locator(".tiptap img[alt^=Distance]")
    expect(image).to_be_visible()
    assert (
        image.evaluate("img=>img.nextElementSibling.textContent")
        == "Figure 1. Constant speed over four seconds"
    )
    p.keyboard.press("Control+z")
    expect(image).to_have_count(0)
    assert "Constant speed" not in p.inner_text(".tiptap")
    p.keyboard.press("Control+Shift+z")
    expect(image).to_be_visible()
    para(4)
    add(2)
    p.fill("[name=caption]", "Comparison")
    p.click("#promptForm button")
    table = p.locator(".tiptap table")
    expect(table).to_have_count(1)
    assert table.locator("th").count() == 3
    assert (
        table.evaluate(
            "el=>(el.closest('.tableWrapper')||el).nextElementSibling.textContent"
        )
        == "Table 1. Comparison"
    )
    table.locator("th").first.click()
    p.keyboard.type("Velocity")
    para(5)
    add(26)
    p.set_input_files("#plotForm [name=data]", xlsx)
    p.click("#applyData")
    p.fill("#plotForm [name=alt]", "Measured displacement")
    p.fill("#plotForm [name=caption]", "Editable measurements")
    p.click("#plotForm button.primary")
    plot = p.locator(".tiptap img[data-plot]")
    expect(plot).to_be_visible()
    assert json.loads(plot.get_attribute("data-plot"))["rows"][-1] == [4, 20]
    p.click("#import")
    p.set_input_files("[name=file]", csv_file)
    p.click("#promptForm button")
    expect(p.locator(".tiptap table")).to_have_count(2)
    p.click("#correctStyle")
    p.select_option("#correct [name=alignment]", "justify")
    expect(p.locator("#correctionPreview")).to_contain_text("illustrative dataset")
    p.click("#correct button.primary")
    p.click("#layoutBtn")
    p.select_option("#layout [name=font]", "Georgia")
    p.fill("#layout [name=spacing]", "2")
    p.fill("[name=margin]", "28")
    p.click("#layout button.primary")
    p.wait_for_timeout(1800)
    p.click("#save")
    p.wait_for_url("**/?file=*")
    url = p.url
    p.wait_for_timeout(1500)
    p.click("#check")
    p.wait_for_selector("#findings h3")
    for item in [
        "Heading: Methods",
        "Linked citation",
        "Principia",
        "Image descriptions",
    ]:
        assert item in p.inner_text("#findings"), item
    p.click("#diagramRules summary")
    p.fill(
        "[name=diagramLabels]",
        "Constant speed\nMeasured displacement\nFree body diagram",
    )
    p.fill("[name=figures]", "2")
    p.fill("[name=tables]", "2")
    p.check("[name=numberCaptions]")
    p.click("#rules button.primary")
    for label, status in [
        ("Diagram label · Constant speed", "pass"),
        ("Diagram label · Measured displacement", "pass"),
        ("Diagram label · Free body diagram", "issue"),
        ("Table 1 caption", "pass"),
        ("Table 2 caption", "issue"),
        ("Figure 2 caption", "pass"),
        ("Minimum 2 images", "pass"),
        ("Minimum 2 nonempty tables", "pass"),
        ("Linked bibliography", "pass"),
        ("Linked citation", "pass"),
    ]:
        item = p.locator("#findings [data-review-status]").filter(has_text=label)
        expect(item).to_have_attribute("data-review-status", status)
    p.locator("#findings [data-review-status]").filter(
        has_text="Diagram label · Constant speed"
    ).locator("[data-jump]").click()
    assert "Constant speed" in p.locator("[name=work]").evaluate(
        "el=>el.value.slice(el.selectionStart,el.selectionEnd)"
    )
    p.fill("[name=work]", "Figure 1. Constant speed")
    p.click("#rules button.primary")
    expect(
        p.locator("#findings [data-review-status]").filter(
            has_text="Diagram label · Constant speed"
        )
    ).to_have_attribute("data-review-status", "manual")
    go(p, url.removeprefix(base))
    expect(image).to_be_visible()
    assert "Newton" in p.inner_text(".tiptap [data-academic=citation]")
    assert "Principia Mathematica" in p.inner_text(
        ".tiptap [data-academic=bibliography]"
    )
    p.click("#layoutBtn")
    assert p.input_value("[name=margin]") == "28"
    assert p.input_value("#layout [name=font]") == "Georgia"
    assert p.input_value("#layout [name=spacing]") == "2"
    p.keyboard.press("Escape")
    previous = plot.get_attribute("src")
    plot.click()
    add(26)
    assert p.input_value("#plotForm [name=pairs]").endswith("4,20")
    p.fill("#plotForm [name=pairs]", "0,0\n2,10\n4,20")
    p.click("#plotForm button.primary")
    expect(p.locator("#plotForm")).to_be_hidden()
    assert plot.get_attribute("src") != previous
    assert json.loads(plot.get_attribute("data-plot"))["rows"] == [
        [0, 0],
        [2, 10],
        [4, 20],
    ]
    assert p.inner_text(".tiptap").count("Figure 2. Editable measurements") == 1
    p.click("#previewPages")
    p.wait_for_selector("#pageTotal")
    expect(p.locator(".printPage img")).to_have_count(2)
    p.wait_for_function(
        "() => Array.from(document.querySelectorAll('.printPage img')).every(img=>img.complete && img.naturalWidth)"
    )
    shot(p, "research-paper")
    p.emulate_media(media="print")
    rendered = p.pdf(print_background=True, prefer_css_page_size=True)
    p.emulate_media(media="screen")
    from pypdf import PdfReader

    pages = PdfReader(BytesIO(rendered)).pages
    printed = " ".join(" ".join(page.extract_text() for page in pages).split())
    for expected in [
        "Constant speed",
        "Editable measurements",
        "Principia",
        "Newton",
        "Velocity",
    ]:
        assert expected in printed, printed[:700]
    assert "Back to editor" not in printed
    p.click("#returnToText")
    p.click("#export")
    with p.expect_download() as word:
        p.click("[data-export=docx]")
    docx = out / "research-paper.docx"
    word.value.save_as(docx)
    with zipfile.ZipFile(docx) as z:
        root = ET.fromstring(z.read("word/document.xml"))
        text = "".join(root.itertext())
        for word in [
            "Principia",
            "Newton",
            "Constant speed",
            "Comparison",
            "Velocity",
            "Distance (m)",
            "Editable measurements",
        ]:
            assert word in text, word
        for kind, count in (("tbl", 2), ("oMath", 1), ("drawing", 2)):
            assert len(root.findall(".//{*}" + kind)) == count, kind
        assert any(
            z.read(n) == png for n in z.namelist() if n.startswith("word/media/image")
        )
        assert any(
            n.get("descr", "").startswith("Distance rises")
            for n in root.findall(".//{*}docPr")
        )
        from docx import Document

        paper = Document(docx)
        assert paper.styles["Normal"].font.name == "Georgia"
        assert paper.styles["Normal"].paragraph_format.line_spacing == 2
        from docx.enum.text import WD_ALIGN_PARAGRAPH

        assert (
            next(
                par for par in paper.paragraphs if "illustrative dataset" in par.text
            ).alignment
            == WD_ALIGN_PARAGRAPH.JUSTIFY
        )
        margin = root.find(".//{*}pgMar")
        assert (
            abs(
                int(margin.get("{" + margin.tag[1:].split("}")[0] + "}left"))
                - 28 * 1440 / 25.4
            )
            < 2
        )
    print(
        "PASS research template, linked bibliography, figure undo, graph edit, table, equation, review, saved layout and Word contents"
    )
