"""Reopen PowerPoint and inspect a widescreen browser PDF, including notes isolation."""

from browser import *
from subprocess import check_call
import sys


def check(b):
    p = b.new_page(viewport={"width": 1366, "height": 900})
    setup(p)
    go(p, "/tools/academic-presentation/?new=1")
    p.fill("#title", "Signal propagation")

    def content(value):
        p.locator(".stage .tiptap").evaluate(
            "(el,html)=>el.editor.commands.setContent(html)", value
        )

    content(
        "<h2>Signals in a medium</h2><p>How do frequency and wavelength relate?</p>"
    )
    p.fill("#notes", "Private speaking prompt")
    p.click("#layoutBtn")
    p.select_option("[name=master]", "Seminar")
    p.select_option("[name=slideMaster]", "Section")
    p.select_option("[name=deckTheme]", "Indigo")
    p.fill("[name=footer]", "Waves · {page} of {pages}")
    p.click("#layout button")
    p.click("#addSlide")
    content(
        r'<h2>Phase speed</h2><p>In a uniform medium the wave speed is</p><div data-type="block-math" data-latex="v=\frac{\omega}{k}"></div><p>Use angular frequency and angular wavenumber in consistent units.</p>'
    )
    p.wait_for_selector(".sheet[data-palette=Indigo][data-master=Seminar] .katex")
    assert "Waves · 2 of 2" in p.inner_text("#foot")
    shot(p, "waves")
    p.click("#export")
    with p.expect_download() as d:
        p.click("[data-export=pptx]")
    deck = out / "wave-equations.pptx"
    d.value.save_as(deck)
    with zipfile.ZipFile(deck) as z:
        assert b"AcademicDeck/Indigo/Section" in z.read("ppt/slides/slide1.xml")
        second = z.read("ppt/slides/slide2.xml")
        assert b"AcademicDeck/Indigo/Seminar" in second and b"233D77" in second
        assert b'type="slidenum"' in second
        assert b"oMath" in second and b"AlternateContent" in second
        assert b"Private speaking prompt" in z.read("ppt/notesSlides/notesSlide1.xml")
    p.evaluate("()=>{window.printCount=0;window.print=()=>window.printCount++}")
    p.click("#export")
    p.click("[data-export=pdf]")
    p.wait_for_function("window.printCount===1")
    assert p.locator("#print .katex").count() == 1
    assert p.locator("[data-slide='1'].active").count()
    pdf = out / "wave-equations.pdf"
    p.pdf(path=pdf, prefer_css_page_size=True, print_background=True)
    check_call(
        [
            os.getenv("DJANGO_PYTHON", sys.executable),
            "-c",
            """
from pypdf import PdfReader
import sys
pages=PdfReader(sys.argv[1]).pages
assert len(pages)==2,len(pages)
for n,(item,phrase) in enumerate(zip(pages,['Signals in a medium','Phase speed']),1):
    text=item.extract_text()
    assert phrase in text and 'Private speaking prompt' not in text and f'{n} of 2' in text,text
    assert abs(float(item.mediabox.width)/float(item.mediabox.height)-16/9)<0.01,item.mediabox
""",
            str(pdf),
        ]
    )
    p.evaluate("window.dispatchEvent(new Event('afterprint'))")
    p.click("#import")
    p.set_input_files("[name=file]", deck)
    p.select_option("[name=mode]", "Replace")
    p.click("#promptForm button")
    p.wait_for_selector(
        ".sheet[data-master=Section] h2:has-text('Signals in a medium')"
    )
    assert p.input_value("#notes") == "Private speaking prompt"
    p.click("[data-slide='1']")
    p.wait_for_selector(".sheet[data-master=Seminar] .katex")
    assert p.locator(".stage .katex").count() == 1
    assert "Waves · 2 of 2" in p.inner_text("#foot")
    assert "Waves ·" not in p.inner_text(".stage .tiptap")
    assert "Phase speed" in p.inner_text(".stage .tiptap")
    content("<h2>Overlong slide</h2>" + "<p>Observations</p>" * 45)
    p.click("#export")
    p.click("[data-export=pdf]")
    p.get_by_text("Split long content", exact=False).first.wait_for()
    assert p.evaluate("window.printCount") == 1
    assert not errors, errors
    p.close()
    print(
        "PASS two widescreen PDF pages, hidden notes, overflow guard and native PowerPoint math, themes and slide layouts"
    )


if __name__ == "__main__":
    with sync_playwright() as w:
        browser = w.chromium.launch(
            executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
        )
        check(browser)
