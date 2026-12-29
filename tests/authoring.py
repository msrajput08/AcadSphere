from browser import *

with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = b.new_page(viewport={"width": 1366, "height": 960})
    setup(p)
    go(p, "/tools/academic-report-maker/?new=1")

    def setbody(html):
        p.locator(".tiptap").evaluate(
            "(el,html)=>{el.editor.commands.setContent(html);el.editor.commands.focus('end')}",
            html,
        )

    setbody("<h2>Methods</h2><p>See section </p>")

    def add(index):
        p.click("#insert")
        p.click("[data-act='" + str(index) + "']")

    add(18)
    p.click("#promptForm button")
    p.wait_for_selector(".tiptap [data-academic=reference]")
    p.locator(".tiptap").evaluate(
        "el=>{el.editor.commands.insertContentAt(8,' revised');el.editor.commands.focus('end')}"
    )
    p.wait_for_selector(".tiptap [data-academic=reference]:has-text('revised')")
    add(10)
    p.wait_for_selector(".tiptap [data-academic=contents]:has-text('revised')")
    p.locator(".tiptap").evaluate(
        "el=>el.editor.commands.insertContentAt(1,'Updated ')"
    )
    p.wait_for_selector(".tiptap [data-academic=contents]:has-text('Updated Methods')")
    p.locator(".tiptap").evaluate("el=>el.editor.commands.focus('end')")
    add(13)
    p.fill("[name=note]", "Review the <footnote> & method")
    p.click("#promptForm button")
    p.wait_for_selector("#endNotes:has-text('method')")
    add(17)
    p.fill("[name=note]", "Instrument tolerance ±0.2 mm")
    p.click("#promptForm button")
    p.wait_for_selector("#bottomNotes:has-text('tolerance')")
    p.locator(".tiptap").evaluate(
        "el=>el.editor.chain().focus('end').setHorizontalRule().insertContent('<p><strong>Second page</strong></p>').run()"
    )
    p.click("#previewPages")
    p.wait_for_selector(".printPage:nth-of-type(2)")
    assert "Instrument tolerance" in p.locator(".printPage").first.inner_text()
    shot(p, "pagination")
    p.keyboard.press("Escape")
    for fmt in ("md", "txt", "html"):
        content = export(p, fmt).read_text()
        assert (
            "Instrument tolerance" in content
            and "method" in content
            and "Endnotes" in content
        ), fmt
    path = export(p, "docx")
    (out / "annotations.docx").write_bytes(path.read_bytes())
    with zipfile.ZipFile(path) as z:
        assert b"Instrument tolerance" in z.read("word/footnotes.xml")
        assert b"&lt;footnote&gt; &amp; method" in z.read("word/endnotes.xml")
        assert b"endnoteReference" in z.read("word/document.xml")
        assert b"footnoteReference" in z.read("word/document.xml")
        assert b'w:anchor="SQ_1"' in z.read("word/document.xml")
        assert b'w:name="SQ_1"' in z.read("word/document.xml")
    p.click("#import")
    p.set_input_files("[name=file]", path)
    p.select_option("[name=mode]", "Replace")
    p.click("#promptForm button")
    p.wait_for_selector(".tiptap strong:has-text('Second page')")
    assert "tolerance" in p.inner_text("#bottomNotes")
    p.wait_for_selector(".tiptap [data-academic=reference][data-target=SQ_1]")
    p.locator(".tiptap").evaluate(
        "el=>el.editor.commands.insertContentAt(1,'Follow-up ')"
    )
    p.wait_for_selector(".tiptap [data-academic=reference]:has-text('Follow-up')")
    assert "Review the <footnote> & method" in p.inner_text("#endNotes")
    print(
        "PASS linked heading, page break, footnote preview and native DOCX round trip"
    )
    setbody("<p>See </p>")
    p.click("#cite")
    for k, v in dict(
        family="Newton", given="Isaac", title="Principia", year="1687"
    ).items():
        p.fill("#manual [name=" + k + "]", v)
    p.click("#manual button")
    p.click("[data-cite]")
    p.click("#cite")
    p.click("#use")
    p.click("#cite")
    p.select_option("[name=style]", "ieee")
    p.click("#use")
    assert p.locator(".tiptap [data-academic=bibliography]").count() == 1
    assert "[1]" in p.inner_text(".tiptap [data-academic=citation]")
    p.click("#Columns2")
    assert not p.locator(".desk aside").is_visible()
    p.click("#Columns2")
    p.click("#sourceShelf summary")
    assert "Principia" in p.inner_text("#sources")
    p.locator(".tiptap").evaluate("el=>el.editor.commands.focus('end')")
    p.click("[data-insert-ref]")
    p.locator(".tiptap [data-academic=citation]").nth(1).wait_for()
    assert p.locator(".tiptap [data-academic=citation]").count() == 2
    shot(p, "source-panel")
    p.click("#manageSources")
    p.click("[data-remove]")
    p.keyboard.press("Escape")
    assert "Missing citation" in p.inner_text(".tiptap")
    assert not errors, errors
    print("PASS synchronized styles, bibliography refresh and missing citation flag")
    p.click("#cite")
    for name, doi in [
        ("Rao", "https://doi.org/10.1234/SYNTHETIC"),
        ("Shah", "10.1234/other"),
        ("Rao", "doi: 10.1234/synthetic"),
    ]:
        for k, v in dict(family=name, title="Synthetic study", year="2020", doi=doi).items():
            p.fill("#manual [name=" + k + "]", v)
        p.click("#manual button")
    assert p.locator("[data-remove]").count() == 2
    assert p.locator("#referenceNotice").inner_text() == "0 references added. 1 repeated DOI record skipped."
    assert "Same title and year" in p.inner_text("#bib")
    assert "Rao" in p.inner_text("#bib") and "Shah" in p.inner_text("#bib")
    p.keyboard.press("Escape")
    print("PASS normalized DOI duplicate skip; ambiguous same-title sources retained")
    go(p, "/tools/assignment-requirement-checker/")
    p.click("#rules summary")
    p.set_input_files(
        "[name=brief]",
        {
            "name": "brief.txt",
            "mimeType": "text/plain",
            "buffer": b"Required headings: Methods and Results. Answer 2 questions. Minimum 10 words. Submit as PDF.",
        },
    )
    p.wait_for_selector("[data-proposal]")
    assert p.input_value("[name=min]") == "0"
    for button in p.locator("[data-proposal]").all():
        button.click()
    assert p.input_value("[name=min]") == "10"
    assert p.input_value("[name=format]") == "pdf"
    p.fill(
        "[name=work]",
        "# Methods\nQ1. Trial one\n# Results\n2 mm above threshold\nWe used teh scale.",
    )
    p.click(
        "#rules button[type=submit]"
        if p.locator("#rules button[type=submit]").count()
        else "#rules button.primary"
    )
    assert "No response label found for Q2" in p.inner_text("#findings")
    p.locator("#findings .item").filter(has_text="Check spelling").locator(
        "button"
    ).click()
    assert (
        p.locator("[name=work]").evaluate(
            "el=>el.value.slice(el.selectionStart,el.selectionEnd)"
        )
        == "teh"
    )
    assert not errors, errors
    shot(p, "requirement-review")
    p.set_input_files("[name=file]", path)
    from playwright.sync_api import expect

    expect(p.locator("[name=work]")).to_have_value(re.compile("Second page"))
    p.fill("#rules [name=size]", "24")
    p.fill("#rules [name=spacing]", "1.5")
    p.click("#rules button.primary")
    assert "Default value 12" in p.inner_text("#findings")
    assert "Default value 1.5" in p.inner_text("#findings")
    assert "Numeric references" not in p.inner_text("#findings")
    print("PASS default font metrics and endnotes excluded from citation check")
    print(
        "PASS opt-in brief proposals, false question avoidance and exact evidence navigation"
    )
    go(p, "/templates/question-paper/?new=1")
    p.click("#buildSection")
    p.fill("[name=data0]", "Explain why velocity changes at a turning point.")
    p.fill("[name=data1]", "5")
    p.click("#another")
    p.locator("[name=data0]").last.fill("Plot distance against time.")
    p.locator("[name=data1]").last.fill("7")
    p.click("#buildRows button.primary")
    p.wait_for_selector(".tiptap:has-text('Total marks · 12')")
    assert p.locator(".tiptap tr").count() == 3
    setbody("<table><tr><td><p>Quantity</p></td><td><p>Unit</p></td></tr><tr><td><p>10</p></td><td><p>m</p></td></tr></table>")
    p.locator(".tiptap td").first.click()
    add(25)
    assert p.locator(".tiptap tr").first.locator("th").count() == 2
    p.locator(".tiptap th").first.click()
    add(25)
    assert p.locator(".tiptap tr").first.locator("td").count() == 2
    assert p.locator(".tiptap").inner_text().count("Quantity") == 1
    print("PASS editor can explicitly add and remove first-row header semantics")
    setbody("<p>Methods</p><p>Figure 4. Data</p>")
    p.click("#correctStyle")
    p.check("[name=c0]")
    p.check("[name=c1]")
    p.click("#correct button.primary")
    assert p.inner_text(".tiptap h2") == "Methods"
    assert "Figure 1." in p.inner_text(".tiptap")
    assert not errors, errors
    print("PASS question paper marks, selective heading and caption correction")
    setbody('<p>1.2 Literature review</p><p>Results</p><p style="text-align:center"><span style="font-family:Arial;font-size:20pt"><strong>Body</strong></span></p><p>Figure <em>12</em>. Graph</p><p>Figure 12 shows the result.</p>')
    p.click("#correctStyle")
    # Format loads lazily. The previous dialog remains mounted while closed.
    expect(p.locator("dialog[open] #correct input[type=checkbox]")).to_have_count(4)
    p.check("[name=c0]")
    p.check("[name=c2]")
    p.check("[name=reset]")
    p.select_option("#correct [name=alignment]", "justify")
    assert "Arial" in p.inner_text("#correctionPreview")
    p.click("#correct button.primary")
    assert p.inner_text(".tiptap h3")=="1.2 Literature review"
    assert p.locator(".tiptap p").filter(has_text="Results").count()==1
    assert p.inner_text(".tiptap em")=="1"
    assert "Figure 12 shows the result." in p.inner_text(".tiptap")
    assert p.inner_text(".tiptap strong")=="Body"
    assert not p.locator(".tiptap [style*=Arial]").count()
    assert p.locator(".tiptap strong").evaluate("el=>el.closest('p').style.textAlign")=="justify"
    p.click("#Undo2")
    expect(p.locator(".tiptap em")).to_have_text("12")
    expect(p.locator(".tiptap [style*=Arial]")).to_have_count(1)
    expect(p.locator(".tiptap h3")).to_have_count(0)
    expect(p.locator(".tiptap strong")).to_have_text("Body")
    print("PASS opt-in heading depth, marked captions, font reset, body alignment and undo")

    # Check the rendered findings, not just the extraction functions.
    go(p, "/tools/assignment-requirement-checker/")
    p.locator("#rules summary").last.click()
    p.fill("[name=reviewCriteria]", "Temperature\nDiscussion")
    paper = "🧪 Measurements\nThe temperature changed [1, 3–4].\n## References\n[1] Lee\n[2] Park\n[3] Miller"
    p.fill("[name=work]", paper)
    p.click("#rules button.primary")
    expect(p.locator("#findings")).to_contain_text("or predict a grade")
    for rule, status in [
        ("Word count (including headings)", "PASS"),
        ("Numeric references", "ISSUE"),
        ("Academic correctness and rubric judgment", "MANUAL"),
    ]:
        card = p.locator("#findings .item").filter(has_text=rule)
        expect(card.locator("strong")).to_have_text(status)
    for label, evidence in [
        ("Numeric references", "[1, 3–4]"),
        ("Reference without a numeric citation", "[2] Park"),
        ("Rubric · Temperature", "temperature"),
    ]:
        card = p.locator("#findings .item").filter(has_text=label)
        card.locator("button").click()
        assert (
            p.locator("[name=work]").evaluate(
                "el=>el.value.slice(el.selectionStart,el.selectionEnd)"
            )
            == evidence
        )
    assert (
        "MANUAL"
        in p.locator("#findings .item")
        .filter(has_text="Rubric · Discussion")
        .inner_text()
    )
    p.select_option("[data-review-filter]", "issue")
    assert p.locator("#findings [data-review-status=pass]").first.is_hidden()
    assert p.locator("#findings [data-review-status=issue]").first.is_visible()
    with p.expect_download() as review_file:
        p.click("[data-review-export]")
    import csv as review_csv
    with open(review_file.value.path(), newline="", encoding="utf-8") as exported:
        exported_rows = list(review_csv.DictReader(exported))
    assert {r["Status"] for r in exported_rows} == {"pass", "issue", "manual"}
    for row in exported_rows:
        if row["Status"]=="pass":
            assert row["Severity"]=="None" and not row["Next action"]
        else:
            assert row["Severity"] in ("Standard","High","Review") and row["Next action"]
    p.select_option("[data-review-filter]", "all")
    p.locator("#rules summary").filter(has_text="Section word limits").click()
    p.fill("[name=sectionLimits]", "References | 1 | 2")
    p.click("#rules button.primary")
    expect(p.locator("#findings .item").filter(has_text="Section word count: References")).to_contain_text("ISSUE")
    p.fill("[name=max]", "5")
    assert "Requirements changed" in p.inner_text("#findings")
    print(
        "PASS review links select exact citations, unmatched references and criterion evidence"
    )

    import subprocess, sys, csv, io

    def python_check(code, data=b""):
        return subprocess.run(
            [os.environ.get("DJANGO_PYTHON", sys.executable), "-c", code],
            input=data,
            check=True,
            capture_output=True,
            timeout=25,
        ).stdout

    fixture = python_check("""from docx import Document
from docx.shared import Mm
import sys
d=Document()
d.add_paragraph("Calibrated reading")
a=d.sections[0]
a.top_margin=a.left_margin=a.right_margin=a.bottom_margin=Mm(25)
b=d.add_section()
b.right_margin=Mm(13)
d.add_paragraph("Second observation")
d.save(sys.stdout.buffer)
""")
    p.locator("#rules summary").first.click()
    p.set_input_files(
        "[name=brief]",
        {
            "name": "brief.txt",
            "mimeType": "text/plain",
            "buffer": b"All margins: 2.5 cm.",
        },
    )
    p.locator("[data-proposal]").filter(has_text="all margins").click()
    for key in ["margin", "rightMargin", "topMargin", "bottomMargin"]:
        assert p.input_value(f"[name={key}]") == "25"
    p.set_input_files(
        "[name=file]",
        {
            "name": "measurement.docx",
            "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "buffer": fixture,
        },
    )
    problem = p.locator("#findings .item").filter(has_text="Section 2 right margin")
    expect(problem).to_contain_text("13 mm")
    assert "ISSUE" in problem.inner_text()
    assert (
        p.locator("#findings .item").filter(has_text=re.compile("PASS.*margin")).count()
        == 7
    )
    print("PASS eight DOCX section edges checked, isolated wrong second right margin")

    # Native, explicitly marked Word table rows are not inferred from position.
    go(p, "/tools/assignment-requirement-checker/")
    fixture = python_check("""from docx import Document
from docx.oxml import OxmlElement
import sys
d=Document()
for marked in (False, True):
    t=d.add_table(rows=2,cols=2)
    t.cell(0,0).text="Quantity"
    t.cell(0,1).text="Unit"
    t.cell(1,0).text="10"
    t.cell(1,1).text="m"
    if marked:
        t.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
d.save(sys.stdout.buffer)
""")
    p.set_input_files("[name=file]", {"name":"headers.docx","mimeType":"application/vnd.openxmlformats-officedocument.wordprocessingml.document","buffer":fixture})
    for label, status in [("Table 1 header markup", "MANUAL"), ("Table 2 header markup", "PASS")]:
        expect(p.locator("#findings .item").filter(has_text=label).locator("strong")).to_have_text(status)
    print("PASS distinct marked and unmarked Word table accessibility findings")

    go(p, "/tools/academic-rubric-calculator/")
    p.fill("[name=name]", "Applied optics")
    p.fill("[name=criterion]", "Evidence from the calibration record")
    text = "The explanation connects the observed focal shift to the measured change in distance and explicitly addresses uncertainty in the final observation."
    p.fill("[name=levels]", text)
    p.fill("[name=points]", "7")
    p.fill("[name=concept]", "Image formation")
    p.click("#add")
    p.locator("[name=criterion]").last.fill("=InvalidFormula")
    p.locator("[name=levels]").last.fill("Graph of the focal length")
    p.locator("[name=points]").last.fill("9")
    with p.expect_download() as received:
        p.click("#csv")
    data = list(csv.reader(io.StringIO(received.value.path().read_text())))
    assert data[1] == [
        "Evidence from the calibration record",
        text,
        "10",
        "7",
        "Image formation",
    ]
    assert data[2][0] == "'=InvalidFormula"
    p.evaluate("()=>{window.print=()=>{window.printCalls=(window.printCalls||0)+1}}")
    p.click("#print")
    assert p.evaluate("window.printCalls") == 1
    p.emulate_media(media="print")
    assert not p.locator("#criteria").is_visible()
    assert p.locator(".rubricPaper section").count() == 2
    pdf = p.pdf(format="A4", path=out / "rubric.pdf")
    printed = python_check(
        """from pypdf import PdfReader
import sys,io
print(" ".join(" ".join(p.extract_text() for p in PdfReader(io.BytesIO(sys.stdin.buffer.read())).pages).split()))""",
        pdf,
    ).decode()
    assert "Study coach" not in printed and "Add criterion" not in printed
    for expected in [
        "Applied optics",
        "16.00 / 20",
        "Image formation",
        "in the final observation.",
        "Graph of the focal length",
    ]:
        assert expected in printed, printed[:750]
    p.emulate_media(media="screen")
    p.locator("[name=points]").first.fill("99")
    p.click("#print")
    assert p.evaluate("window.printCalls") == 1
    assert not errors, errors
    print(
        "PASS rubric CSV, spreadsheet-safe text, complete A4 PDF and invalid score rejection"
    )
    go(p, "/tools/academic-rubric-calculator/")
    p.click("#rubricImport summary")
    p.fill("[name=rubricSource]", "Rubric:\nEvidence 60%\nReasoning 50%")
    p.click("#previewRubric")
    expect(p.locator("#rubricImportStatus")).to_contain_text("declared total")
    assert p.locator("#applyRubric").is_disabled()
    assert p.input_value("[name=criterion]") == "Evidence"
    p.set_input_files(
        "[name=rubricSourceFile]",
        {"name": "assessment.txt", "mimeType": "text/plain",
         "buffer": b"Criteria | Marks\nEvidence | 12\nReasoning | 18\nTotal | 30"},
    )
    expect(p.locator("#rubricImportStatus")).to_contain_text("Source ready")
    p.click("#previewRubric")
    expect(p.locator("#rubricImportPreview")).to_contain_text("Total 30 marks")
    assert p.locator("#criteria fieldset").count() == 1
    p.click("#applyRubric")
    assert p.locator("#criteria fieldset").count() == 2
    assert p.locator("[name=weight]").evaluate_all("els=>els.map(el=>el.value)") == ["12", "18"]
    assert p.locator("[name=levels]").evaluate_all("els=>els.map(el=>el.value)") == ["", ""]
    assert p.locator("[name=points]").evaluate_all("els=>els.map(el=>el.value)") == ["0", "0"]
    p.locator("[name=levels]").first.fill("Evidence quality")
    p.locator("[name=levels]").last.fill("Reasoning quality")
    p.locator("[name=points]").first.fill("6")
    p.locator("[name=points]").last.fill("12")
    expect(p.locator("#total")).to_contain_text("18.00 / 30")
    print("PASS reviewed weighted rubric import, preserved old rows before approval and manual scores")
    go(p, "/tools/assignment-requirement-checker/")
    p.locator("#rules summary").first.click()
    p.select_option("[name=briefLanguage]", "hin")
    documents = [
        {
            "name": "rubric.txt",
            "mimeType": "text/plain",
            "buffer": b"At least 900 words. Submit as DOCX. Include 2 figures.",
        },
        {
            "name": "policy.txt",
            "mimeType": "text/plain",
            "buffer": b"Maximum 700 words. Submit as PDF. Include 2 figures.",
        },
    ]
    p.set_input_files("[name=brief]", documents)
    expect(p.locator("#briefStatus")).to_contain_text("Conflicting instructions")
    assert p.locator("[data-proposal]").count() == 1
    assert all(d["name"] in p.inner_text("#candidates") for d in documents)
    p.click("[data-proposal]")
    assert p.input_value("[name=figures]") == "2" and p.input_value("[name=min]") == "0"
    p.set_input_files("[name=brief]", {"name": "limits.txt", "mimeType": "text/plain", "buffer": b"Abstract: 100 to 250 words. Methods: maximum 500 words."})
    expect(p.locator("[data-section-proposal]")).to_have_count(2)
    assert p.input_value("[name=sectionLimits]") == ""
    p.locator("[data-section-proposal]").first.click()
    assert p.input_value("[name=sectionLimits]") == "Abstract | 100 | 250"
    assert p.input_value("[name=min]") == "0"
    shot(p, "multiple-guidelines")
    p.set_input_files("[name=brief]", documents * 3)
    expect(p.locator("#briefStatus")).to_contain_text("at most five")
    assert not p.locator("[data-proposal]").count()
    assert not errors, errors
    print(
        "PASS two-source conflicts, provenance, opt-in controls and five-document boundary"
    )
    p.set_input_files(
        "[name=brief]",
        {
            "name": "experimental-methods.txt",
            "mimeType": "text/plain",
            "buffer": b"Answer all questions.\nQ1. Compare the means.\nQ2. Interpret the residual.\nRequired headings:\n- Methods\n- Results\nAssessment rubric:\nCalibration: 35%\nResidual error: 65%",
        },
    )
    expect(p.locator("[data-proposal]")).to_have_count(3)
    assert p.input_value("[name=reviewCriteria]") == ""
    for btn in p.locator("[data-proposal]").all():
        btn.click()
    assert p.input_value("[name=reviewCriteria]") == "Calibration\nResidual error"
    assert p.input_value("[name=questions]") == "2"
    assert p.input_value("[name=headings]") == "Methods\nResults"
    p.fill(
        "[name=work]",
        "# Methods\nQ1. Calibration followed Roy (2022).\n# Results\nQ2. Mean residual error 0.2 (Liu, 2021).\nReferences\nRoy, J. (2022). Study.",
    )
    p.click("#rules button.primary")
    findings = p.locator("#findings .item")
    expect(findings.filter(has_text="Author–date key")).to_contain_text("PASS")
    expect(findings.filter(has_text="Rubric · Residual error")).to_contain_text(
        "MANUAL"
    )
    missing = findings.filter(has_text="Author–date reference")
    expect(missing).to_contain_text("MANUAL")
    missing.locator("button").click()
    assert (
        p.locator("[name=work]").evaluate(
            "el=>el.value.slice(el.selectionStart,el.selectionEnd)"
        )
        == "Liu, 2021"
    )
    shot(p, "author-date-review")
    assert not errors, errors
    print(
        "PASS multi-line headings, question paper and rubric proposals with author–date evidence navigation"
    )
    go(p, "/tools/assignment-requirement-checker/")
    p.locator("#rules summary").first.click()
    p.fill("[name=work]", "# Methods\nThese results shows a increase. We recieved samples.")
    p.set_input_files("[name=brief]", {
        "name":"zoned.txt","mimeType":"text/plain",
        "buffer":b"Deadline: 5 Mar 2090 at 5:00 PM +05:30. Methods: maximum 100 words. Minimum 10 words.",
    })
    deadline = p.locator("[data-proposal]").filter(has_text="deadline")
    expect(deadline).to_have_count(1)
    assert p.input_value("[name=deadline]") == ""
    deadline.click()
    assert p.input_value("[name=deadline]") == "2090-03-05T11:30:00.000Z"
    p.locator("[data-section-proposal]").click()
    assert "Methods" in p.input_value("[name=sectionLimits]")
    expect(p.locator("#findings")).to_contain_text("Time remains")
    with p.expect_download() as event:
        p.click("[data-deadline-export]")
    calendar = event.value.path().read_text()
    assert "DTSTART:20900305T113000Z" in calendar
    assert "samples" not in calendar and "zoned.txt" not in calendar
    for label,sample in [("Check subject and verb","results shows"),("Check article","a increase"),("Check spelling","recieved")]:
        p.locator("#findings .item").filter(has_text=label).locator("[data-jump]").click()
        assert p.locator("[name=work]").evaluate("el=>el.value.slice(el.selectionStart,el.selectionEnd)") == sample
    p.fill("[name=deadline]","2020-03-05 11:30 UTC")
    p.click("#rules button.primary")
    expect(p.locator("#findings")).to_contain_text("Deadline reached")
    assert not p.locator("[data-deadline-export]").count()
    p.fill("[name=deadline]", "2027-03-05 17:00")
    p.click("#rules button.primary")
    expect(p.locator("#findings")).to_contain_text("Confirm the date")
    assert not p.locator("[data-deadline-export]").count()
    assert not errors, errors
    print("PASS mixed deadlines and sections, calendar download and precise writing suggestions")

    # Use the actual exported PDF. Count the pages independently from the UI.
    count = int(python_check(
        "import sys, io; from pypdf import PdfReader; print(len(PdfReader(io.BytesIO(sys.stdin.buffer.read())).pages))",
        pdf,
    ))
    go(p, "/tools/assignment-requirement-checker/")
    p.locator("#rules summary").first.click()
    p.set_input_files("[name=brief]", {
        "name":"instructions.txt","mimeType":"text/plain",
        "buffer":f"Submit as PDF. Exactly {count} pages.".encode(),
    })
    for label in ["format", "minimum PDF pages", "maximum PDF pages"]:
        p.locator("[data-proposal]").filter(has_text="Apply "+label).click()
    status = lambda name: p.locator("#findings .item").filter(has_text=name).locator("strong")
    expect(status("File format")).to_have_text("MANUAL")
    p.set_input_files("[name=file]", {"name":"REPORT.PDF","mimeType":"application/pdf","buffer":pdf})
    expect(status("File format")).to_have_text("PASS", timeout=15000)
    expect(status("Exactly ")).to_have_text("PASS")
    p.select_option("[name=format]", "docx")
    p.fill("[name=minPages]", str(count+1))
    p.fill("[name=pages]", "")
    p.click("#rules button.primary")
    expect(status("File format")).to_have_text("ISSUE")
    expect(status("below the minimum")).to_have_text("ISSUE")
    p.fill("[name=work]","An edited copy")
    p.click("#rules button.primary")
    expect(status("File format")).to_have_text("MANUAL")
    expect(status("Import the final PDF")).to_have_text("MANUAL")
    assert not errors, errors
    print(
        "PASS PDF page and file checks on a rendered file, mismatch and edit invalidation"
    )
    go(p, "/tools/assignment-requirement-checker/")
    p.locator("#rules summary").first.click()
    p.set_input_files(
        "[name=brief]",
        dict(
            name="motion.txt",
            mimeType="text/plain",
            buffer=b"Answer all questions.\nQ1(a). Define speed.\nQ1(b). Calculate acceleration.\nAnswer any two of the following questions.\nQ2. Draw.\nQ3. Compute.\nQ4. Explain.",
        ),
    )
    proposal = p.get_by_role("button", name=re.compile("Apply question plan"))
    expect(proposal).to_have_count(1)
    assert not p.input_value("[name=questionPlan]")
    p.fill("[name=questions]", "2")
    proposal.click()
    expect(p.locator("#message")).to_contain_text("Clear the existing question count")
    assert p.input_value("[name=questionPlan]") == ""
    p.fill("[name=questions]", "0")
    proposal.click()
    assert (
        p.input_value("[name=questionPlan]") == "All: Q1(a), Q1(b)\nAny 2: Q2, Q3, Q4"
    )
    text = "📕 Motion\nA1(a). Distance per unit time.\nA2: Thirty degrees."
    p.fill("[name=work]", text)
    p.click("#rules button.primary")
    findings = p.locator("#findings .item")
    expect(findings.filter(has_text="Question 1(b)")).to_contain_text("ISSUE")
    expect(findings.filter(has_text="Question choice")).to_contain_text("ISSUE")
    p.fill("[name=work]", text + "\nA1(b). 3 m/s²\nA4. At rest.")
    p.click("#rules button.primary")
    expect(findings.filter(has_text="Question choice")).to_contain_text("PASS")
    expect(findings.filter(has_text="No response label")).to_have_count(0)
    findings.filter(has_text="Question 1(b)").locator("[data-jump]").click()
    assert (
        p.locator("[name=work]").evaluate(
            "el=>el.value.slice(el.selectionStart,el.selectionEnd)"
        )
        == "A1(b). 3 m/s²"
    )
    p.fill("[name=questionPlan]", "Any 1: Q1(a)+Q1(b), Q2(a)+Q2(b)")
    p.fill("[name=work]", "A1(a) 3 m/s\nA2(b) 4 m/s")
    p.click("#rules button.primary")
    expect(findings.filter(has_text="Question choice")).to_contain_text("ISSUE")
    expect(findings.filter(has_text="Question 1(b)")).to_contain_text("ISSUE")
    p.fill("[name=work]", "A1(a) 3 m/s\nA1(b) 4 m/s")
    p.click("#rules button.primary")
    expect(findings.filter(has_text="Question choice")).to_contain_text("PASS")
    expect(findings.filter(has_text="Question 2(a)")).to_have_count(0)
    p.fill("[name=questionPlan]", "Any 3: Q1, Q2")
    p.click("#rules button.primary")
    expect(findings.filter(has_text="Question plan")).to_contain_text("MANUAL")
    expect(findings.filter(has_text="Question choice")).to_have_count(0)
    assert not errors, errors
    print(
        "PASS opt-in multipart paper, choices, invalid plan and exact response navigation"
    )
