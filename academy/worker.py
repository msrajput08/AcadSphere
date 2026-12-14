"""Short-lived, resource-limited conversion process. No user paths or shell."""

import sys, resource, io, json, re, base64, csv, zipfile, math
from html import escape as e

resource.setrlimit(resource.RLIMIT_AS, (1024**3, 1024**3))
resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
from bs4 import BeautifulSoup
import nh3
from defusedxml.ElementTree import fromstring


def clean(html):
    return nh3.clean(
        html,
        tags=set(
            "a b strong i em u h1 h2 h3 h4 h5 h6 p ol ul li table thead tbody th tr td hr br pre code blockquote img span div s sup sub".split()
        ),
        attributes={
            "*": {
                "data-latex",
                "data-type",
                "style",
                "data-note",
                "data-academic",
                "data-anchor",
                "data-target",
            },
            "img": {"src", "alt"},
            "a": {"href"},
        },
        attribute_filter=lambda tag, k, v: (
            (
                v
                if re.fullmatch("data:image/(png|jpeg);base64,[a-zA-Z0-9+/=]+", v)
                else None
            )
            if k == "src"
            else (
                None
                if k == "href"
                and not v.lower().startswith(("https://", "http://", "#"))
                else v
            )
        ),
        url_schemes={"https", "http", "data"},
        filter_style_properties={"text-align", "font-family", "font-size"},
    )


def tbl(rows):
    return (
        "<table>"
        + "".join(
            "<tr>"
            + "".join(
                "<td><p>" + e(str(x if x is not None else "")) + "</p></td>"
                for x in row
            )
            + "</tr>"
            for row in rows
        )
        + "</table>"
    )


def para(text, tag="p"):
    return f"<{tag}>" + e(text) + f"</{tag}>"


def unpack(ext, data):
    if len(data) > 4500000:
        raise ValueError
    stream = io.BytesIO(data)
    if ext in ("docx", "xlsx", "pptx"):
        with zipfile.ZipFile(stream) as z:
            if (
                len(z.infolist()) > 800
                or sum(x.file_size for x in z.infolist()) > 24 * 1024**2
            ):
                raise ValueError
            for name in z.namelist():
                if name.endswith((".xml", ".rels")):
                    fromstring(z.read(name))
                if name.lower().endswith((".bin", ".exe")) and not re.fullmatch(
                    r"(?:ppt|word|xl)/printerSettings/printerSettings\d+\.bin", name
                ):
                    raise ValueError
        stream.seek(0)
    if ext == "docx":
        from docx import Document
        from docx.table import Table

        doc = Document(stream)
        out = []
        from docx.oxml.ns import qn

        notes = {}
        for rel in doc.part.rels.values():
            if (
                rel.reltype.endswith(("/footnotes", "/endnotes"))
                and not rel.is_external
            ):
                kind = rel.reltype.rsplit("/", 1)[-1][:-1]
                for note in fromstring(rel.target_part.blob):
                    notes[kind, note.get(qn("w:id"))] = "".join(
                        x.text or "" for x in note.iter(qn("w:t"))
                    ).strip()
        noteNo = {"footnote": 0, "endnote": 0}
        for part in doc.iter_inner_content():
            if isinstance(part, Table):
                out.append(tbl([[c.text for c in r.cells] for r in part.rows]))
            else:
                level = re.fullmatch("Heading ([1-6])", part.style.name)
                tag = "h" + level[1] if level else "p"
                align = {0: "left", 1: "center", 2: "right", 3: "justify"}.get(
                    part.alignment, "left"
                )
                out.append(f'<{tag} style="text-align:{align}">')
                media = []
                for item in part.iter_inner_content():
                    for run in getattr(item, "runs", [item]):
                        fragment = e(run.text).replace("\n", "<br>")
                        for flag, key in [
                            (run.bold, "strong"),
                            (run.italic, "em"),
                            (run.underline, "u"),
                            (run.font.superscript, "sup"),
                            (run.font.subscript, "sub"),
                        ]:
                            if flag:
                                fragment = f"<{key}>{fragment}</{key}>"
                        if run.font.size and 8 <= run.font.size.pt <= 48:
                            fragment = f'<span style="font-size:{round(run.font.size.pt)}pt">{fragment}</span>'
                        out.append(fragment)
                        for kind in noteNo:
                            for x in run._r.iter(qn("w:" + kind + "Reference")):
                                noteNo[kind] += 1
                                label = (
                                    str(noteNo[kind])
                                    if kind == "footnote"
                                    else f"[{noteNo[kind]}]"
                                )
                                value = e(notes.get((kind, x.get(qn("w:id"))), ""))
                                out.append(
                                    f'<span data-academic="{kind}" data-note="{value}">{label}</span>'
                                )
                        for x in run._r.iter(qn("a:blip")):
                            image = doc.part.related_parts.get(x.get(qn("r:embed")))
                            if image and image.content_type in (
                                "image/png",
                                "image/jpeg",
                            ):
                                desc = next(
                                    (
                                        y.get("descr", "")
                                        for y in run._r.iter(qn("wp:docPr"))
                                    ),
                                    "",
                                )
                                media.append(
                                    f'<img alt="{e(desc)}" src="data:{image.content_type};base64,{base64.b64encode(image.blob).decode()}">'
                                )
                        for x in run._r.iter(qn("w:br")):
                            if x.get(qn("w:type")) == "page":
                                media.append("<hr>")
                out.append(f"</{tag}>")
                out.extend(media)
        normal = doc.styles["Normal"] if "Normal" in doc.styles else None
        line = normal.paragraph_format.line_spacing if normal is not None else None
        return dict(
            html="".join(out),
            layout=dict(
                size=(
                    normal.font.size.pt
                    if normal is not None and normal.font.size
                    else None
                ),
                font=normal.font.name if normal is not None else None,
                spacing=round(line, 2) if type(line) is float else None,
            ),
            margin=(
                round(doc.sections[0].left_margin.mm, 1)
                if doc.sections[0].left_margin
                else None
            ),
        )
    if ext == "pptx":
        from pptx import Presentation

        slides = []

        def shape(sh):
            if sh.has_table:
                return tbl([[c.text for c in row.cells] for row in sh.table.rows])
            if sh.has_text_frame:
                return para(sh.text, "h2" if sh == s.shapes.title else "p")
            if sh.shape_type == 13 and sh.image.ext in ("png", "jpg", "jpeg"):
                return f'<img alt="" src="data:{sh.image.content_type};base64,{base64.b64encode(sh.image.blob).decode()}">'
            return ""

        for s in Presentation(stream).slides:
            slides.append(
                dict(
                    html="".join(shape(sh) for sh in s.shapes),
                    notes=(
                        s.notes_slide.notes_text_frame.text
                        if s.has_notes_slide and s.notes_slide.notes_text_frame
                        else ""
                    ),
                )
            )
        if not slides:
            raise ValueError
        return dict(slides=slides, html="<hr>".join(x["html"] for x in slides))
    if ext == "pdf":
        from pypdf import PdfReader

        pdf = PdfReader(stream)
        if len(pdf.pages) > 100:
            raise ValueError
        pages = [x.extract_text() for x in pdf.pages]
        if not "".join(pages).strip():
            raise ValueError
        return dict(html="<hr>".join(para(x) for x in pages), pages=len(pages))
    if ext in ("csv", "xlsx"):
        if ext == "csv":
            rows = csv.reader(io.StringIO(data.decode("utf-8-sig")))
        else:
            from openpyxl import load_workbook

            rows = load_workbook(stream, read_only=True, data_only=True).active.values
        result = []
        for row in rows:
            if len(row) > 50 or len(result) >= 1000:
                raise ValueError
            result.append(row)
        return dict(html=tbl(result))
    text = data.decode("utf-8-sig")
    if ext == "txt":
        return dict(html="".join(para(x) for x in text.splitlines()))
    if ext == "md":
        from markdown_it import MarkdownIt

        return dict(
            html=clean(
                MarkdownIt("commonmark", {"html": False}).enable("table").render(text)
            )
        )
    if ext == "html":
        return dict(html=clean(text))
    raise ValueError


def soup(html):
    s = BeautifulSoup(clean(html), "html.parser")
    for x in s.select("[data-latex]"):
        x.replace_with(" $" + x["data-latex"] + "$ ")
    return s


def picture(x):
    from PIL import Image

    buf = io.BytesIO(base64.b64decode(x["src"].split(",")[1], validate=True))
    img = Image.open(buf, formats=["PNG", "JPEG"])
    if img.width * img.height > 12000000:
        raise ValueError
    img.verify()
    buf.seek(0)
    return buf


def export(d):
    ext = d["format"]
    buf = io.BytesIO()
    layout = d.get("layout", {})
    s = soup(d["html"])
    if ext in ("md", "html"):
        for kind, label in (("footnote", "Footnotes"), ("endnote", "Endnotes")):
            notes = s.find_all("span", attrs={"data-academic": kind})
            if notes:
                heading = s.new_tag("h2")
                heading.string = label
                s.append(heading)
                for ref in notes:
                    line = s.new_tag("p")
                    line.string = ref.get_text() + ". " + ref.get("data-note", "")
                    s.append(line)
    if ext == "md":
        from markdownify import markdownify

        return markdownify(str(s), heading_style="ATX").encode()
    if ext == "html":
        return (
            '<!doctype html><meta charset="utf-8"><title>'
            + e(d["title"])
            + "</title><style>body{max-width:48em;margin:auto;line-height:1.6}img{max-width:100%}td,th{border:1px solid;padding:6px}</style>"
            + str(s)
        ).encode()
    if ext == "docx":
        from docx import Document
        from docx.shared import Mm, Pt
        from docx.oxml import OxmlElement
        from docx.oxml.ns import qn

        doc = Document()
        section = doc.sections[0]
        section.page_width = Mm(210)
        section.page_height = Mm(297)
        margin = max(10, min(40, float(layout.get("margin", 25))))
        section.left_margin = section.right_margin = section.top_margin = (
            section.bottom_margin
        ) = Mm(margin)
        normal = doc.styles["Normal"]
        normal.font.name = (
            "Times New Roman"
            if layout.get("font") == "Source"
            else layout.get("font", "Times New Roman")
        )
        normal.font.size = Pt(float(layout.get("size", 12)))
        normal.paragraph_format.line_spacing = float(layout.get("spacing", 1.5))
        section.header.paragraphs[0].text = layout.get("header", "")
        footer = section.footer.paragraphs[0]
        footer.text = layout.get("footer", "") + " "
        field = OxmlElement("w:fldSimple")
        field.set(qn("w:instr"), "PAGE")
        footer._p.append(field)
        annotations = {"footnote": [], "endnote": []}

        def note(paragraph, text, kind):
            footnotes = annotations[kind]
            n = len(footnotes) + 1
            ref = OxmlElement("w:" + kind + "Reference")
            ref.set(qn("w:id"), str(n))
            run = paragraph.add_run()
            run.font.superscript = True
            run._r.append(ref)
            footnotes.append(
                f'<w:{kind} w:id="{n}"><w:p><w:r><w:{kind}Ref/></w:r><w:r><w:t xml:space="preserve"> {e(text)}</w:t></w:r></w:p></w:{kind}>'
            )

        for x in s.children:
            if x.name == "table":
                rows = x.find_all("tr")
                t = doc.add_table(
                    rows=0, cols=max(len(r.find_all(["th", "td"])) for r in rows)
                )
                t.style = "Table Grid"
                for row in rows:
                    for c, v in zip(t.add_row().cells, row.find_all(["td", "th"])):
                        c.text = v.get_text(" ")
                if t.rows:
                    t.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
                    for cell in t.rows[0].cells:
                        for par in cell.paragraphs:
                            par.paragraph_format.keep_with_next = True
                            for run in par.runs:
                                run.bold = True
            elif x.name == "img":
                image = doc.add_picture(picture(x), width=Mm(210 - margin * 2))
                image._inline.docPr.set("descr", x.get("alt", ""))
                if image.height > Mm(260 - margin * 2):
                    image.width = int(image.width * Mm(260 - margin * 2) / image.height)
                    image.height = Mm(260 - margin * 2)
            elif x.name == "hr":
                doc.add_page_break()
            elif x.name in ("ul", "ol"):
                for li in x.find_all("li"):
                    doc.add_paragraph(
                        li.get_text(" "),
                        style="List Bullet" if x.name == "ul" else "List Number",
                    )
            elif x.name and re.fullmatch("h[1-6]", x.name):
                doc.add_heading(x.get_text(), int(x.name[1]))
            elif x.name:
                p = doc.add_paragraph()
                for a in x.descendants:
                    if a.name == "br":
                        p.add_run().add_break()
                    elif not a.name:
                        host = a.parent
                        if host.get("data-academic") in annotations:
                            note(
                                p, host.get("data-note", ""), host.get("data-academic")
                            )
                            continue
                        r = p.add_run(str(a))
                        r.font.superscript = bool(a.find_parent("sup"))
                        if a.find_parent("sub"):
                            r.font.subscript = True
                        for span in a.find_parents("span"):
                            style = span.get("style", "")
                            size = re.search(r"font-size:\s*(\d{1,2})pt", style)
                            if size and 8 <= int(size[1]) <= 48:
                                r.font.size = Pt(int(size[1]))
                            font = re.search(
                                r"font-family:\s*[^a-zA-Z]*(Arial|Georgia|Inter|Times New Roman)",
                                style,
                            )
                            if font:
                                r.font.name = font[1]
                        r.bold = bool(a.find_parent(["strong", "b"]))
                        r.italic = bool(a.find_parent(["i", "em"]))
                        r.underline = bool(a.find_parent("u"))
                for i, align in enumerate(("left", "center", "right", "justify")):
                    if align in x.get("style", ""):
                        p.alignment = i
            elif str(x).strip():
                doc.add_paragraph(str(x))
        for kind, footnotes in annotations.items():
            if not footnotes:
                continue
            from docx.opc.part import Part
            from docx.opc.packuri import PackURI
            from docx.opc.constants import RELATIONSHIP_TYPE as RT, CONTENT_TYPE as CT

            xml = (
                '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>'.replace(
                    "footnote", kind
                )
                + "".join(footnotes)
                + f"</w:{kind}s>"
            )
            doc.part.relate_to(
                Part(
                    PackURI(f"/word/{kind}s.xml"),
                    CT.WML_FOOTNOTES if kind == "footnote" else CT.WML_ENDNOTES,
                    xml.encode(),
                    doc.part.package,
                ),
                RT.FOOTNOTES if kind == "footnote" else RT.ENDNOTES,
            )
        doc.save(buf)
    elif ext == "pptx":
        from pptx import Presentation
        from pptx.util import Inches, Pt
        from pptx.dml.color import RGBColor

        prs = Presentation()
        prs.slide_width = Inches(13.333)
        for slide in d["slides"]:
            page = prs.slides.add_slide(prs.slide_layouts[6])
            body = soup(slide["html"])
            title = body.find(["h1", "h2", "h3"])
            if (
                not title
                and body.p
                and len(body.p.get_text(strip=True)) in range(1, 80)
            ):
                title = body.p
            head = title.extract().get_text() if title else d["title"]
            grid = body.table.extract() if body.table else None
            for txt, y, sz in [
                (head, 0.55, 34),
                (body.get_text("\n", strip=True), 1.65, 21),
            ]:
                tf = page.shapes.add_textbox(
                    Inches(0.7),
                    Inches(y),
                    Inches(6 if (body.img or grid) and y > 1 else 11.8),
                    Inches(5),
                ).text_frame
                tf.word_wrap = True
                tf.text = txt
                for p in tf.paragraphs:
                    p.font.size = Pt(sz)
                    p.font.color.rgb = RGBColor(24, 64, 55)
            if grid:
                rows = [
                    [c.get_text(" ", strip=True) for c in r.find_all(["th", "td"])]
                    for r in grid.find_all("tr")
                ]
                cols = max(map(len, rows))
                if not 1 <= cols <= 30 or len(rows) > 100:
                    raise ValueError
                table = page.shapes.add_table(
                    len(rows),
                    cols,
                    Inches(7),
                    Inches(1.65),
                    Inches(5.4),
                    Inches(2.25 if body.img else 4.5),
                ).table
                for i, row in enumerate(rows):
                    for j, v in enumerate(row):
                        cell = table.cell(i, j)
                        cell.text = v
                        cell.text_frame.paragraphs[0].font.size = Pt(14)
            if body.img:
                image = page.shapes.add_picture(
                    picture(body.img),
                    Inches(7),
                    Inches(4.1 if grid else 1.65),
                    width=Inches(5.4),
                )
                target = Inches(2.8 if grid else 5)
                if image.height > target:
                    image.width = int(image.width * target / image.height)
                    image.height = target
            page.notes_slide.notes_text_frame.text = slide.get("notes", "")
        prs.save(buf)
    else:
        raise ValueError
    return buf.getvalue()


if __name__ == "__main__":
    import mimetypes

    mimetypes.init(files=[])
    from isolation import isolate

    isolate()
    args = json.load(sys.stdin)
    if sys.argv[1] == "import":
        out = json.dumps(
            unpack(args["ext"], base64.b64decode(args["data"])), allow_nan=False
        ).encode()
    elif sys.argv[1] == "chem":
        from chemistry import compute

        out = json.dumps(compute(args), allow_nan=False).encode()
    else:
        out = export(args)
    if len(out) > 6000000:
        raise ValueError
    sys.stdout.buffer.write(out)
