import io, base64, json, zipfile
from django.test import SimpleTestCase
from .convert_service import local
from PIL import Image, ImageDraw, ImageFont


def load(ext, data):
    return json.loads(
        local(
            "import",
            json.dumps(dict(ext=ext, data=base64.b64encode(data).decode())).encode(),
        )
    )


def write(ext, html, **kwargs):
    return local(
        "export",
        json.dumps(
            dict(title="Engineering report", html=html, format=ext, **kwargs)
        ).encode(),
    )


class DocumentTests(SimpleTestCase):
    def test_pdf_ocr_and_active_content(self):
        from pypdf import PdfWriter

        im = Image.new("RGB", (1050, 600), "white")
        ImageDraw.Draw(im).text(
            (42, 45),
            "Academic report 735\n\nFindings and discussion",
            fill="black",
            font=ImageFont.truetype("DejaVuSans.ttf", 52),
        )
        data = io.BytesIO()
        im.save(data, "PDF", resolution=130)
        copy = load("pdf", data.getvalue())
        self.assertIn("Academic report 735", copy["html"])
        self.assertEqual((copy["parsedFormat"], copy["pages"]), ("pdf", 1))
        self.assertTrue(copy["ocr"][0]["recognized"])
        self.assertEqual(copy["ocr"][0]["page"], 1)
        for action in ("attachment", "excess", "empty", "encrypted"):
            writer = PdfWriter()
            for i in range(9 if action == "excess" else 1):
                writer.add_blank_page(500, 600)
            if action == "attachment":
                writer.add_attachment("evidence.txt", b"example")
            if action == "encrypted":
                writer.encrypt("fixture")
            output = io.BytesIO()
            writer.write(output)
            with self.assertRaises(ValueError):
                load("pdf", output.getvalue())

    def test_format_follows_parser_and_rejects_renamed_files(self):
        from docx import Document

        source = io.BytesIO()
        d = Document()
        d.add_paragraph("Methods")
        d.save(source)
        word = source.getvalue()
        self.assertEqual(load("docx", word)["parsedFormat"], "docx")
        for ext in ("md", "txt", "html"):
            self.assertEqual(load(ext, "Δ 5".encode("utf-8-sig"))["parsedFormat"], ext)
        for ext, data in [
            ("md", b"%PDF-1.6\ntext"), ("txt", b"binary\x00file"),
            ("pdf", b"Notes"), ("pdf", b"%PDF-1.7\ninvalid"),
            ("docx", b"PK\x03\x04corrupt"), ("docx", b"plain text"),
            ("txt", word), ("pdf", word), ("txt", b"{\\rtf1 example}"),
        ]:
            with self.subTest(ext=ext), self.assertRaises(ValueError):
                load(ext, data)

    def test_passive_packages(self):
        from docx import Document

        for path in (
            "word/embeddings/object.dat",
            "../outside.txt",
            "word/activeX/a.xml",
            "word/payload.exe",
            "word/vbaProject.bin",
        ):
            b = io.BytesIO()
            doc = Document()
            doc.add_paragraph("Lab")
            doc.save(b)
            with zipfile.ZipFile(b, "a") as z:
                z.writestr(path, b"<sample/>")
            with self.assertRaises(ValueError):
                load("docx", b.getvalue())

    def test_merged_tables(self):
        table = '<table><tr><th colspan="2">Observation</th><th>Unit</th></tr><tr><td rowspan="2">Time</td><td>7</td><td>s</td></tr><tr><td>8</td><td>s</td></tr></table>'
        for ext in ("docx", "pptx"):
            body = "<h2>Results</h2>" + table
            copy = load(
                ext,
                write(
                    ext,
                    body,
                    slides=[dict(html=body, notes="Values")],
                    layout=dict(master="Seminar"),
                ),
            )
            self.assertIn('colspan="2"', copy["html"])
            self.assertIn('rowspan="2"', copy["html"])
            self.assertEqual(copy["html"].count("Observation"), 1)
            self.assertEqual(copy["html"].count("Time"), 1)
        with self.assertRaises(ValueError):
            write("docx", table.replace('rowspan="2"', 'rowspan="800"'))

    def test_word_table_header_semantics(self):
        from bs4 import BeautifulSoup
        from docx import Document
        from docx.oxml import OxmlElement
        from docx.oxml.ns import qn

        raw = Document()
        for marked in (False, True):
            table = raw.add_table(rows=3, cols=1)
            for i, row in enumerate(table.rows):
                row.cells[0].text = "Row " + str(i)
                prop = OxmlElement("w:tblHeader")
                prop.set(qn("w:val"), "1" if marked and i < 2 else "0")
                row._tr.get_or_add_trPr().append(prop)
        binary = io.BytesIO()
        raw.save(binary)
        html = load("docx", binary.getvalue())["html"]
        for _ in range(2):
            tables = BeautifulSoup(html, "html.parser").find_all("table")
            self.assertEqual([r.find(["td", "th"]).name for r in tables[0].find_all("tr")], ["td", "td", "td"])
            self.assertEqual([r.find(["td", "th"]).name for r in tables[1].find_all("tr")], ["th", "th", "td"])
            result = write("docx", html)
            doc = Document(io.BytesIO(result))
            for table, expected in zip(doc.tables, ([False]*3, [True, True, False])):
                self.assertEqual([r._tr.find("w:trPr/w:tblHeader", r._tr.nsmap) is not None for r in table.rows], expected)
            html = load("docx", result)["html"]

    def test_native_nested_word_tables_and_research_bundle(self):
        from bs4 import BeautifulSoup
        from docx import Document

        html = (
            '<table><thead><tr><th colspan="2"><p>Outer header</p></th></tr></thead>'
            '<tbody><tr><td><p>Before inner <strong>bold</strong></p>'
            '<table><tr><th colspan="2"><p>Inner header</p></th></tr>'
            '<tr><td rowspan="2"><p>Inner label</p></td>'
            '<td><p>Value <span data-latex="x^2"></span></p></td></tr>'
            '<tr><td><p>Second value</p></td></tr></table>'
            '<p>After inner</p></td><td><p>Outer value</p></td></tr></tbody></table>'
        )
        for _ in range(2):
            binary = write("docx", html)
            doc = Document(io.BytesIO(binary))
            self.assertEqual(len(doc.tables), 1)
            cell = doc.tables[0].cell(1, 0)
            self.assertEqual(
                [p.text for p in cell.paragraphs], ["Before inner bold", "After inner"]
            )
            self.assertEqual(len(cell.tables), 1)
            self.assertEqual(cell.tables[0].cell(1, 0).text, "Inner label")
            self.assertEqual(cell.tables[0].cell(2, 0).text, "Inner label")
            with zipfile.ZipFile(io.BytesIO(binary)) as archive:
                self.assertIn(b"<m:sSup>", archive.read("word/document.xml"))
            html = load("docx", binary)["html"]
            parsed = BeautifulSoup(html, "html.parser")
            self.assertEqual(len(parsed.find_all("table")), 2)
            outer_cell = parsed.find("table").find_all("tr", recursive=False)[1].td
            self.assertEqual([x.name for x in outer_cell.find_all(recursive=False)],
                             ["p", "table", "p"])
            self.assertEqual(outer_cell.find("strong").get_text(), "bold")
            self.assertEqual(html.count("Inner label"), 1)
            self.assertEqual(len(parsed.select('[data-latex="x^{2}"]')), 1)

        with zipfile.ZipFile(io.BytesIO(write("zip", html))) as archive:
            tables = json.loads(archive.read("tables.json"))
            self.assertEqual(len(tables), 2)
            self.assertEqual(tables[1]["parent_table"], 0)
            self.assertEqual(tables[1]["parent_cell"], [1, 0])
            self.assertNotIn("Inner label", tables[0]["rows"][1][0])
            self.assertIn("Inner label", tables[1]["rows"][1][0])

        # A third-party Word file also imports natively. The conversion cap
        # applies both to imported DOCX and to app-generated DOCX.
        doc = Document()
        outer = doc.add_table(rows=1, cols=1)
        inner = outer.cell(0, 0).add_table(rows=1, cols=1)
        inner.cell(0, 0).text = "Imported grid"
        output = io.BytesIO()
        doc.save(output)
        self.assertEqual(load("docx", output.getvalue())["html"].count("<table>"), 2)
        nested = "<p>Deep</p>"
        for _ in range(5):
            nested = "<table><tr><td>" + nested + "</td></tr></table>"
        with self.assertRaises(ValueError):
            write("docx", nested)
        for _ in range(3):
            inner = inner.cell(0, 0).add_table(rows=1, cols=1)
        output = io.BytesIO()
        doc.save(output)
        with self.assertRaises(ValueError):
            load("docx", output.getvalue())

    def test_revision_equation_and_section_round_trip(self):
        html = r"""<h1 data-anchor="m">Methods</h1><p>See <span data-target="m" data-academic="reference">Methods</span></p>
        <p><span data-academic="revision" data-target="prior" data-note="corrected">prior → corrected</span></p>
        <div data-type="block-math" data-latex="\frac{x^{2}}{\sqrt{2}}"></div>
        <p><span data-academic="section">Section break</span></p>
        <p><a href="https://example.org/study">Report</a></p><div data-latex="\unknown{A}"></div>"""
        output = write(
            "docx", html, layout={"header": "Annual study", "footer": "Draft"}
        )
        xml = zipfile.ZipFile(io.BytesIO(output)).read("word/document.xml")
        for marker in [
            b"<m:f>",
            b"<m:rad>",
            b"<m:sSup>",
            b" REF SQ_1 ",
            b"<w:ins ",
            b"<w:del ",
            b"w:anchor",
            b"w:hyperlink",
        ]:
            self.assertIn(marker, xml)
        converted = load("docx", output)
        self.assertEqual(converted["layout"]["header"], "Annual study")
        self.assertEqual(len(converted["margins"]), 2)
        for marker in [
            "prior",
            "corrected",
            r"\frac{x^{2}}{\sqrt{2}}",
            r"\unknown{A}",
            "https://example.org/study",
            'data-academic="section"',
        ]:
            self.assertIn(marker, converted["html"])

    def test_running_fields_and_letter_survive(self):
        layout = {
            "paper": "Letter",
            "header": "Research · {section}",
            "footer": "Page {page} of {pages}",
        }
        blob = write("docx", "<p>Coursework</p>", layout=layout)
        with zipfile.ZipFile(io.BytesIO(blob)) as archive:
            self.assertIn(b'w:instr="SECTION"', archive.read("word/header1.xml"))
            self.assertIn(b'w:instr="NUMPAGES"', archive.read("word/footer1.xml"))
            self.assertIn(b'w:instr="PAGE"', archive.read("word/footer1.xml"))
        copy = load("docx", blob)["layout"]
        for name, value in layout.items():
            self.assertEqual(copy[name], value)

    def test_section_numbering_and_continuation(self):
        from docx import Document
        from docx.oxml.ns import qn

        html = '<p><span data-academic="section">Section break</span></p>'.join(
            f"<p>Part {i}</p>" for i in range(4)
        )
        sections = [
            {"pageStart": 0, "pageFormat": "lowerRoman"},
            {"pageStart": 1},
            {},
            {"pageStart": 17, "pageFormat": "upperRoman"},
        ]
        body = {"layout": {"sections": sections}, "html": html}
        for _ in range(2):
            data = write("docx", body["html"], layout=body["layout"])
            parts = Document(io.BytesIO(data)).sections
            self.assertEqual(len(parts), 4)
            counters = [s._sectPr.find(qn("w:pgNumType")) for s in parts]
            self.assertEqual([n.get(qn("w:start")) for n in counters], ["0", "1", None, "17"])
            body = load("docx", data)
            for i, section in enumerate(body["layout"]["sections"]):
                for key in ("pageStart", "pageFormat"):
                    self.assertEqual(section.get(key), sections[i].get(key))
        for invalid in [{"pageStart": v} for v in (-1, True, 1.5, 32768, "1")] + [{"pageFormat": "unknown"}]:
            with self.assertRaises(ValueError):
                write("docx", "<p>Draft</p>", layout={"sections": [invalid]})

    def test_first_and_even_running_parts_round_trip(self):
        from docx import Document
        from docx.oxml.ns import qn

        source = (
            "<p>Cover</p><hr><p>Even page</p><hr><p>Odd page</p>"
            '<p><span data-academic="section">Section break</span>Appendix</p>'
            "<hr><p>Appendix odd</p><hr><p>Appendix even</p>"
        )
        layout = dict(
            header="Regular {section}", footer="Regular page {page}",
            evenPages=True,
            sections=[
                dict(firstPage=True, firstHeader="Cover only", firstFooter="",
                     evenHeader="Even header", evenFooter="Even page {page}"),
                dict(firstPage=True, firstHeader="Appendix first {section}",
                     firstFooter="Appendix start {page}", evenHeader="Appendix even"),
            ],
        )
        for _ in range(2):
            binary = write("docx", source, layout=layout)
            word = Document(io.BytesIO(binary))
            self.assertTrue(word.settings.odd_and_even_pages_header_footer)
            self.assertEqual(len(word.sections), 2)
            first, second = word.sections
            self.assertTrue(first.different_first_page_header_footer)
            self.assertTrue(second.different_first_page_header_footer)
            self.assertEqual(first.first_page_header.paragraphs[0].text, "Cover only")
            self.assertEqual(first.first_page_footer.paragraphs[0].text, "")
            self.assertFalse(list(first.first_page_footer._element.iter(qn("w:fldSimple"))))
            self.assertEqual(second.even_page_header.paragraphs[0].text, "Appendix even")
            self.assertTrue(list(second.first_page_footer._element.iter(qn("w:fldSimple"))))
            copy = load("docx", binary)
            self.assertTrue(copy["layout"]["evenPages"])
            variants = copy["layout"]["sections"]
            self.assertEqual(variants[0]["firstFooter"], "")
            self.assertEqual(variants[0]["evenFooter"], "Even page {page}")
            self.assertEqual(variants[1]["firstHeader"], "Appendix first {section}")
            self.assertEqual(variants[1]["evenFooter"], "Regular page {page}")
            layout = dict(copy["layout"], margin=copy["margin"])
            source = copy["html"]

        for invalid in (
            {"evenPages": "true"},
            {"sections": [{"firstPage": "yes"}]},
            {"sections": [{"firstPage": True, "firstHeader": "x" * 501}]},
        ):
            with self.assertRaises(ValueError):
                write("docx", "<p>Review</p>", layout=invalid)

    def test_annotations_in_heading_cells_and_split_sections(self):
        from bs4 import BeautifulSoup
        from docx import Document

        study = """<h2 data-anchor="c">Calibration<span data-academic="endnote" data-note="Meter standard
  Annual check
    &lt;error&gt; ±0.1">[1]</span></h2>
<p>BEFORE<span data-academic="section">Section break</span>AFTER</p>
<table><tr><th>Reading</th><th>SI unit</th></tr>
<tr><td rowspan="2"><p><strong>Baseline</strong><span data-academic="footnote" data-note="Lab 3
  Calibration A
  Calibration B">1</span></p><p><em>Adjusted</em> <span data-type="inline-math" data-latex="x^{2}"></span></p></td><td>m</td></tr>
<tr><td>cm</td></tr></table>"""
        for _ in range(2):
            blob = write(
                "docx",
                study,
                layout=dict(header="Part {section}", footer="Page {page} · {section}"),
            )
            doc = Document(io.BytesIO(blob))
            self.assertEqual(len(doc.sections), 2)
            with zipfile.ZipFile(io.BytesIO(blob)) as package:
                xml = package.read("word/document.xml")
                for section in (1, 2):
                    for part in ("header", "footer"):
                        markup = package.read(f"word/{part}{section}.xml")
                        self.assertIn(b'w:instr="SECTION"', markup)
                        self.assertIn(f"<w:t>{section}</w:t>".encode(), markup)
                self.assertLess(xml.index(b"BEFORE"), xml.index(b"<w:sectPr"))
                self.assertLess(xml.index(b"<w:sectPr"), xml.index(b"AFTER"))
                self.assertIn(b'w:left="720"', package.read("word/endnotes.xml"))
                self.assertIn(b"<m:sSup>", xml)
                self.assertIn(b"<w:footnoteReference", xml.split(b"<w:tbl>")[1])
            study = load("docx", blob)["html"]
            tree = BeautifulSoup(study, "html.parser")
            self.assertEqual(
                tree.select_one("h2 [data-academic=endnote]")["data-note"],
                "Meter standard\n  Annual check\n    <error> ±0.1",
            )
            self.assertIsNone(tree.find("error"))
            self.assertEqual(len(tree.select("[data-academic=footnote]")), 1)
            self.assertEqual(
                tree.select_one('td[rowspan="2"] [data-academic=footnote]')[
                    "data-note"
                ],
                "Lab 3\n  Calibration A\n  Calibration B",
            )
            self.assertEqual(tree.select_one("td strong").text, "Baseline")
            self.assertEqual(tree.select_one("td em").text, "Adjusted")

    def test_nested_list_content_and_notes_are_not_duplicated(self):
        from bs4 import BeautifulSoup

        source = """<ol><li><p><strong>Prepare</strong></p><ul><li>Weigh <em>sample</em><span data-academic="footnote" data-note="Dry basis">1</span></li><li>Record</li></ul></li><li><p>Measure</p></li></ol><p>Conclusion</p>"""
        copy = load("docx", write("docx", source))["html"]
        body = BeautifulSoup(copy, "html.parser")
        self.assertEqual(len(body.select("ol > li")), 2)
        self.assertEqual(len(body.select("ol > li > ul > li")), 2)
        self.assertEqual(body.text.count("Weigh"), 1)
        self.assertEqual(body.select_one("ol strong").text, "Prepare")
        self.assertEqual(body.select_one("ul em").text, "sample")
        self.assertEqual(
            body.select_one("ul [data-academic=footnote]")["data-note"], "Dry basis"
        )
        self.assertEqual(body.find_all("p")[-1].text, "Conclusion")


class LanguageBounds(SimpleTestCase):
    def test_reject_unsupported_languages_before_recognition(self):
        from .documents import read_pdf, ScanOCR

        for code in ("eng+fra", "../eng", "  eng", 1, [], None, "en"):
            with self.assertRaises(ValueError):
                read_pdf(b"", code)
            with self.assertRaises(ValueError):
                ScanOCR(code)


class FieldAndPresentationTests(SimpleTestCase):
    def test_complex_running_codes_never_evaluate_unknown_instructions(self):
        from docx import Document
        from docx.oxml import OxmlElement
        from docx.oxml.ns import qn

        document = Document()
        document.add_paragraph("Observations")
        p = document.sections[0].footer.paragraphs[0]

        def field(parts, cached):
            def boundary(mode):
                node = OxmlElement("w:fldChar")
                node.set(qn("w:fldCharType"), mode)
                p.add_run()._r.append(node)

            boundary("begin")
            for part in parts:
                node = OxmlElement("w:instrText")
                node.text = part
                p.add_run()._r.append(node)
            boundary("separate")
            p.add_run(cached)
            boundary("end")

        p.add_run("Page ")
        field([" PA", "GE ", r"\* MERGEFORMAT "], "17")
        p.add_run(" of ")
        field(["NUM", "PAGES"], "23")
        p.add_run(" · ")
        field(["SAVEDATE"], "yesterday")
        data = io.BytesIO()
        document.save(data)
        copy = load("docx", data.getvalue())
        self.assertEqual(copy["layout"]["footer"], "Page {page} of {pages} · yesterday")
        self.assertIn("cached text", " ".join(copy["warnings"]))
        layout = dict(
            header="{title} · {sectionPages}", footer=copy["layout"]["footer"]
        )
        fresh = write("docx", "<p>Study</p>", layout=layout)
        self.assertEqual(load("docx", fresh)["layout"]["header"], layout["header"])
        with zipfile.ZipFile(io.BytesIO(fresh)) as package:
            self.assertIn(b"SECTIONPAGES", package.read("word/header1.xml"))
            self.assertNotIn(b"SAVEDATE", package.read("word/footer1.xml"))

    def test_editable_slide_runs(self):
        html = "<h2>Results</h2><p>First <strong>optical</strong> trial with <em>two</em> <u>readings</u>.</p><p>Review the source.</p>"
        blob = write("pptx", html, slides=[dict(html=html, notes="Repeat")])
        from pptx import Presentation

        deck = Presentation(io.BytesIO(blob))
        body = next(
            sh
            for sh in deck.slides[0].shapes
            if sh.has_text_frame and sh.text.startswith("First")
        )
        self.assertEqual(
            body.text, "First optical trial with two readings.\nReview the source."
        )
        result = load("pptx", blob)
        self.assertIn("<strong>optical</strong>", result["html"])
        self.assertIn("<em>two</em>", result["html"])
        self.assertIn("<u>readings</u>", result["html"])
        self.assertEqual(result["slides"][0]["notes"], "Repeat")


class SectionGeometry(SimpleTestCase):
    def test_mixed_portrait_and_landscape_geometry(self):
        from docx import Document
        from docx.enum.section import WD_ORIENT

        marker = '<p><span data-academic="section">Section break</span></p>'
        html = marker.join("<p>Section " + str(i) + "</p>" for i in range(4))
        layout = dict(
            paper="A4 Landscape",
            margin=25,
            sections=[{}, {"paper": "Letter Landscape", "left": 30},
                      {"paper": "A4"}, {"paper": "Letter"}],
        )
        expected = [(297,210), (279.4,215.9), (210,297), (215.9,279.4)]
        for _ in range(2):
            binary = write("docx", html, layout=layout)
            doc = Document(io.BytesIO(binary))
            self.assertEqual(len(doc.sections), 4)
            for section, (width, height) in zip(doc.sections, expected):
                self.assertAlmostEqual(section.page_width.mm, width, delta=0.05)
                self.assertAlmostEqual(section.page_height.mm, height, delta=0.05)
                self.assertEqual(section.orientation, WD_ORIENT.LANDSCAPE if width > height else WD_ORIENT.PORTRAIT)
            self.assertAlmostEqual(doc.sections[1].left_margin.mm,30,delta=0.05)
            copy = load("docx", binary)
            self.assertEqual(copy["layout"]["paper"], "A4 Landscape")
            self.assertEqual(copy["layout"]["sections"][1]["paper"], "Letter Landscape")
            self.assertEqual(copy["layout"]["sections"][2]["paper"], "A4")
            self.assertEqual(copy["layout"]["sections"][3]["paper"], "Letter")
            self.assertFalse(any("unsupported page size" in msg for msg in copy["warnings"]))
            layout = dict(copy["layout"], margin=copy["margin"])
            html = copy["html"]

    def test_per_section_margins_and_unlink_return_to_defaults(self):
        from docx import Document

        source = '<p>Opening</p><p><span data-academic="section">Break</span>Data</p><p><span data-academic="section">Break</span>Conclusions</p>'
        layout = dict(
            header="Part {section}",
            footer="Page {page}",
            paper="A4",
            margin=23,
            sections=[
                {"right": 18.5},
                {
                    "left": 32,
                    "bottom": 30,
                    "paper": "Letter",
                    "header": "Annex {section}",
                    "footer": "Annex {page} / {sectionPages}",
                },
                {},
            ],
        )
        for turn in range(2):
            blob = write("docx", source, layout=layout)
            doc = Document(io.BytesIO(blob))
            self.assertEqual(len(doc.sections), 3)
            for i, (w, left, right, bottom) in enumerate(
                ((210, 23, 18.5, 23), (215.9, 32, 23, 30), (210, 23, 23, 23))
            ):
                sec = doc.sections[i]
                for item, expected in [
                    (sec.page_width, w),
                    (sec.left_margin, left),
                    (sec.right_margin, right),
                    (sec.bottom_margin, bottom),
                ]:
                    self.assertAlmostEqual(item.mm, expected, delta=0.04)
            imported = load("docx", blob)
            self.assertEqual(
                imported["layout"]["sections"][1]["header"], "Annex {section}"
            )
            self.assertEqual(
                imported["layout"]["sections"][1]["footer"],
                "Annex {page} / {sectionPages}",
            )
            self.assertEqual(imported["layout"]["sections"][2], {})
            layout = {**imported["layout"], "margin": imported["margin"]}
            source = imported["html"]

    def test_invalid_geometry_fails_closed(self):
        for broken in (
            {"right": 41},
            {"left": "NaN"},
            {"paper": "A3"},
            {"header": "x" * 501},
        ):
            with self.assertRaises(ValueError):
                write("docx", "<p>Review</p>", layout={"sections": [broken]})


class NativeSlideEquations(SimpleTestCase):
    def test_projection_and_reimport_both_formats(self):
        from defusedxml.ElementTree import fromstring
        from .documents import A14, MC, OMML, DRAW

        code = r"\frac{{xy}^{2}}{\sqrt[3]{2}}"
        study = (
            "<h2>Fractional powers</h2><p>Compare "
            f'<span data-type="inline-math" data-latex="{code}"></span> '
            r'and <span data-type="inline-math" data-latex="\alpha_{i}+\pi"></span>.</p>'
            r'<div data-type="block-math" data-latex="\sqrt{x}"></div>'
            r'<p>Reference <span data-latex="\unsupported{a}"></span></p>'
        )
        for ext in ("pptx", "docx"):
            body = study
            for cycle in range(2):
                with self.subTest(ext=ext, cycle=cycle):
                    data = write(
                        ext, body, slides=[dict(html=body, notes="Check dimensions")]
                    )
                    with zipfile.ZipFile(io.BytesIO(data)) as package:
                        xml = fromstring(
                            package.read(
                                "ppt/slides/slide1.xml"
                                if ext == "pptx"
                                else "word/document.xml"
                            )
                        )
                    self.assertEqual(len(list(xml.iter(OMML + "oMath"))), 3)
                    self.assertEqual(len(list(xml.iter(OMML + "rad"))), 2)
                    self.assertEqual(len(list(xml.iter(OMML + "f"))), 1)
                    if ext == "pptx":
                        choice = next(xml.iter(MC + "Choice"))
                        self.assertEqual(choice.get("Requires"), "a14")
                        self.assertEqual(len(list(choice.iter(A14 + "m"))), 3)
                        self.assertTrue(
                            any(
                                x.get("typeface") == "Cambria Math"
                                for x in choice.iter(DRAW + "latin")
                            )
                        )
                        fallback = next(xml.iter(MC + "Fallback"))
                        self.assertIn("$" + code + "$", "".join(fallback.itertext()))
                        self.assertNotIn("\ufffc", "".join(xml.itertext()))
                    imported = load(ext, data)
                    body = imported["html"]
                    self.assertEqual(body.count("Compare"), 1)
                    self.assertEqual(body.count(code), 1)
                    self.assertIn("α_{i}+π", body)
                    self.assertIn(r"\unsupported{a}", body)
                    if ext == "pptx":
                        self.assertEqual(
                            imported["slides"][0]["notes"], "Check dimensions"
                        )
                        self.assertIn("equations", " ".join(imported["warnings"]))

    def test_native_matrices_operators_and_accents(self):
        from html import escape, unescape
        from defusedxml.ElementTree import fromstring
        from .documents import OMML

        cases = (
            (r"\begin{pmatrix}1&2\\3&4\end{pmatrix}", "m"),
            (r"\begin{bmatrix}x^{2}&\frac{1}{2}\\0&\vec{v}\end{bmatrix}", "m"),
            (r"\sum_{i=1}^{n}{i^{2}}", "nary"),
            (r"\int_{0}^{1}{x^{2}}", "nary"),
            (r"\prod_{i=1}^{n}{i}", "nary"),
            (r"\hat{x}+\dot{y}+\overline{z}", "acc"),
        )
        study = "<h2>Editable equations</h2><p>" + " ".join(
            f'<span data-type="inline-math" data-latex="{escape(code, quote=True)}"></span>'
            for code, _ in cases
        ) + "</p>"
        for ext in ("docx", "pptx"):
            body = study
            for cycle in range(2):
                with self.subTest(ext=ext, cycle=cycle):
                    data = write(ext, body, slides=[dict(html=body, notes="Matrix")])
                    with zipfile.ZipFile(io.BytesIO(data)) as package:
                        root = fromstring(package.read(
                            "word/document.xml" if ext == "docx" else "ppt/slides/slide1.xml"
                        ))
                    self.assertEqual(len(list(root.iter(OMML + "oMath"))), len(cases))
                    self.assertEqual(len(list(root.iter(OMML + "m"))), 2)
                    self.assertEqual(len(list(root.iter(OMML + "mr"))), 4)
                    self.assertEqual(len(list(root.iter(OMML + "nary"))), 3)
                    self.assertEqual(len(list(root.iter(OMML + "acc"))), 3)
                    self.assertEqual(len(list(root.iter(OMML + "bar"))), 1)
                    body = load(ext, data)["html"]
                    for code, _ in cases:
                        self.assertIn(code, unescape(body))

    def test_ambiguous_or_invalid_matrix_and_operator_fall_back(self):
        from .documents import native_math

        for code in (
            r"\begin{matrix}1&2\\3\end{matrix}",
            r"\begin{pmatrix}1\end{bmatrix}",
            r"\begin{matrix}&2\end{matrix}",
            r"\begin{matrix}1\\\end{matrix}",
            r"\begin{matrix}1&2",
            r"\begin{matrix}" + "&".join("1" for _ in range(13)) + r"\end{matrix}",
            r"\sum_{i=1}^{n}i",  # No explicit operand group.
            r"\int_{0}^{1}{}", 
            r"\sum_{i=1}_{j=1}{i}",
            r"\begin{cases}a&b\end{cases}",
        ):
            with self.subTest(code=code), self.assertRaises(ValueError):
                native_math(code)
        code = r"\sum_{i=1}^{n}i"
        source = f'<div data-latex="{code}"></div>'
        for ext in ("docx", "pptx"):
            result = load(ext, write(ext, source, slides=[dict(html=source)]))
            self.assertIn("$" + code + "$", result["html"])

    def test_grouped_function_round_trip_and_ambiguous_operand(self):
        from .documents import native_math, read_math, OMML

        for name in ("sin", "cos", "ln", "exp", "arctan", "sinh"):
            value = "\\" + name + r"{(2x)}"
            native = native_math(value)
            self.assertEqual(native.find(".//"+OMML+"fName/"+OMML+"r/"+OMML+"t").text, name)
            self.assertEqual(read_math(native), value)
        for bad in (r"\sin x", r"\sin^{2}{x}", r"\tan{}", r"\magic{x}"):
            with self.assertRaises(ValueError):
                native_math(bad)
        expression = r"R=\frac{v^{2}\sin{(2θ)}}{g}"
        for ext in ("docx", "pptx"):
            source = f'<div data-type="block-math" data-latex="{expression}"></div>'
            for _ in range(2):
                source = load(ext, write(ext, source, slides=[dict(html=source)]))["html"]
                self.assertIn(f'data-latex="{expression}"', source)

    def test_only_equation_and_literal_marker(self):
        source = r'<div data-type="block-math" data-latex="x_{i}^{2}"></div>'
        second = "<p>Literal \ufffc</p><p>Keep \ufffc</p>"
        data = write("pptx", source, slides=[dict(html=source), dict(html=second)])
        result = load("pptx", data)
        self.assertIn('data-latex="x_{i}^{2}"', result["slides"][0]["html"])
        self.assertIn("Keep \ufffc", result["slides"][1]["html"])

    def test_invalid_math_stays_text(self):
        from .documents import native_math

        for bad in (
            r"\sqrt[3{x}",
            r"\sqrt[]{x}",
            r"\sqrt[3]",
            r"x^2^3",
            r"\frac{a}",
            "a" * 1501,
        ):
            with self.subTest(code=bad[:24]), self.assertRaises(ValueError):
                native_math(bad)
        source = r'<div data-latex="\sqrt[3{x}"></div>'
        result = load("pptx", write("pptx", source, slides=[dict(html=source)]))
        self.assertIn(r"$\sqrt[3{x}$", result["html"])

    def test_deck_running_fields_and_presets(self):
        from pptx import Presentation

        source = "<h2>Discussion</h2><p>A time series.</p>"
        settings = dict(
            master="Seminar",
            deckTheme="Aubergine",
            header="{title}",
            footer="Wave · {page} of {pages}",
        )
        slides = [dict(html=source, master="Section"), dict(html=source)]
        data = write("pptx", source, slides=slides, layout=settings)
        deck = Presentation(io.BytesIO(data))
        self.assertEqual(deck.slides[0].slide_layout, deck.slide_layouts[2])
        self.assertEqual(deck.slides[1].slide_layout, deck.slide_layouts[1])
        for i, slide in enumerate(deck.slides, 1):
            self.assertEqual(slide.shapes[-1].text, f"Wave · {i} of 2")
            self.assertEqual(slide.shapes[-2].text, "Engineering report")
        result = load("pptx", data)
        self.assertEqual(
            result["layout"], {k: v for k, v in settings.items() if k != "master"}
        )
        self.assertNotIn("Wave ·", result["html"])
        self.assertEqual(
            [s["master"] for s in result["slides"]], ["Section", "Seminar"]
        )
        # A locally changed footer is content. Do not discard it just because
        # a user retained the original shape name when editing in Office.
        deck.slides[0].shapes[-1].text = "Adjusted observation"
        buf = io.BytesIO()
        deck.save(buf)
        self.assertIn("Adjusted observation", load("pptx", buf.getvalue())["html"])
        for overrides in (
            {"master": "Unknown"},
            {"deckTheme": False},
            {"header": "x" * 161},
        ):
            with self.assertRaises(ValueError):
                write("pptx", source, slides=[dict(html=source)], layout=overrides)
