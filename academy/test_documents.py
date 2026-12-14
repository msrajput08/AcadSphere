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
