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
    setbody("<p>Methods</p><p>Figure 4. Data</p>")
    p.click("#correctStyle")
    p.check("[name=c0]")
    p.check("[name=c1]")
    p.click("#correct button.primary")
    assert p.inner_text(".tiptap h2") == "Methods"
    assert "Figure 1." in p.inner_text(".tiptap")
    assert not errors, errors
    print("PASS question paper marks, selective heading and caption correction")
