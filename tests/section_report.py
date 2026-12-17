"""Real browser exports of a mixed-size report with simulated academic data."""

from browser import *

study = """
<h1>Cooling a water sample</h1>
<p><strong>Thermal physics · Simulated observations</strong></p>
<h2>Question</h2><p>How does the temperature difference between a water sample and the room change over time?</p>
<h2>Model</h2><p>The initial water temperature is 80 °C. Room temperature stays at 20 °C. Every four minutes the temperature difference falls by half. The model assumes an evenly mixed sample and ignores evaporation.</p>
<h2>Results</h2>
<table><tr><th>Time (min)</th><th>Water (°C)</th><th>Difference (°C)</th></tr>
<tr><td>0</td><td>80.0</td><td>60.0</td></tr><tr><td>4</td><td>50.0</td><td>30.0</td></tr>
<tr><td>8</td><td>35.0</td><td>15.0</td></tr><tr><td>12</td><td>27.5</td><td>7.5</td></tr></table>
<h2>Interpretation</h2><p>Cooling slows as the sample approaches room temperature. The first interval loses 30 °C and the third loses only 7.5 °C.</p>
<p><span data-academic="section">Section break</span></p>
<h2>Appendix · Checking the model</h2>
<p><strong>Worked example</strong></p>
<p>At 12 minutes three half-lives have elapsed. The remaining difference is 60 ÷ 8 = 7.5 °C. Adding the ambient 20 °C gives 27.5 °C.</p>
<h3>Predictions for a follow-up experiment</h3>
<table><tr><th>Elapsed time</th><th>Difference</th><th>Prediction</th></tr>
<tr><td>16 minutes</td><td>3.75 °C</td><td>23.75 °C</td></tr>
<tr><td>20 minutes</td><td>1.875 °C</td><td>21.875 °C</td></tr></table>
<h3>What could change the result?</h3>
<p>Air flow, container shape and evaporation can change the cooling rate. Check the initial and ambient temperatures independently before comparing the model with recorded measurements.</p>
<p>All temperatures in this example are simulated. Decimal places show the calculation and do not represent instrument precision.</p>
"""
with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = b.new_page(viewport=dict(width=1366, height=1240))
    setup(p)
    go(p, "/tools/academic-report-maker/?new=1")
    p.fill("#title", "Cooling a water sample")
    p.locator(".tiptap").evaluate(
        "(el,html)=>el.editor.commands.setContent(html)", study
    )
    p.click("#layoutBtn")
    p.select_option("[name=paper]", "A4")
    p.fill("[name=margin]", "21")
    p.fill("[name=spacing]", "1.15")
    p.fill("[name=header]", "THERMAL PHYSICS   /   SIMULATION")
    p.fill("[name=footer]", "Study notes     ·     {page} / {pages}")
    p.click("#sectionDetails > summary")
    p.locator("#sectionDetails details summary").nth(1).click()
    p.select_option("[name=section1_paper]", "Letter")
    p.fill("[name=section1_header]", "APPENDIX   /   {title}")
    p.fill("[name=section1_left]", "30")
    p.click("#layout button")
    p.click("#export")
    with p.expect_download() as doc:
        p.click("[data-export=docx]")
    doc.value.save_as(out / "cooling.docx")
    p.click("#previewPages")
    p.wait_for_selector("#pageTotal:has-text('Letter')")
    assert p.locator(".printPage").count() == 2
    page = p.locator(".printPage").last
    assert "21.875" in page.inner_text() and "APPENDIX" in page.inner_text()
    page.scroll_into_view_if_needed()
    p.wait_for_timeout(500)
    p.screenshot(path=out / "section-geometry.png")
    p.pdf(path=out / "cooling.pdf", prefer_css_page_size=True, print_background=True)
    # Change only the second section, then independently examine both actual
    # file formats. A portrait page must not inherit the second orientation.
    p.click("#returnToText")
    p.click("#layoutBtn")
    p.click("#sectionDetails > summary")
    p.locator("#sectionDetails details summary").nth(1).click()
    p.select_option("[name=section1_paper]", "Letter Landscape")
    p.click("#layout button")
    p.click("#export")
    with p.expect_download() as doc:
        p.click("[data-export=docx]")
    doc.value.save_as(out / "cooling-landscape.docx")
    from docx import Document
    from docx.enum.section import WD_ORIENT
    from pypdf import PdfReader

    word = Document(out / "cooling-landscape.docx")
    assert word.sections[0].orientation == WD_ORIENT.PORTRAIT
    assert word.sections[1].orientation == WD_ORIENT.LANDSCAPE
    p.click("#previewPages")
    p.wait_for_selector("#pageTotal:has-text('Letter Landscape')")
    assert p.locator(".printPage").count() == 2
    assert p.locator(".printPage.landscape").count() == 1
    p.pdf(path=out / "cooling-landscape.pdf", prefer_css_page_size=True, print_background=True)
    boxes = [page.mediabox for page in PdfReader(out / "cooling-landscape.pdf").pages]
    assert len(boxes) == 2
    assert abs(float(boxes[0].width) - 595) < 2 and abs(float(boxes[0].height) - 842) < 2
    assert abs(float(boxes[1].width) - 792) < 2 and abs(float(boxes[1].height) - 612) < 2
    assert not errors, errors
    b.close()
    print(
        "PASS two section cooling study, table and appendix with native Word and PDF output"
    )
