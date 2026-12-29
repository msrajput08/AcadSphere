"""Short-lived, resource-limited conversion process. No user paths or shell."""

import sys, resource, io, json, re, base64, csv, zipfile, math
from html import escape as e
from documents import (
    inspect_office,
    read_pdf,
    office_table,
    table_grid,
    A14,
    OMML,
    presentation_math,
    resolve_slide_choices,
    native_math,
    read_math,
    word_lists,
    word_list_writer,
)

resource.setrlimit(resource.RLIMIT_AS, (1024**3, 1024**3))
resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
from bs4 import BeautifulSoup
import nh3
from defusedxml.ElementTree import fromstring

DECK_COLORS = {
    "Forest": ("0E4C3E", "12735A"),
    "Indigo": ("233D77", "4269B7"),
    "Aubergine": ("622854", "994879"),
    "Graphite": ("223040", "46596D"),
}

PAPER_SIZES = {
    "A4": (210, 297),
    "Letter": (215.9, 279.4),
    "A4 Landscape": (297, 210),
    "Letter Landscape": (279.4, 215.9),
}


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
            "th": {"rowspan", "colspan"},
            "td": {"rowspan", "colspan"},
            "a": {"href"},
            "ol": {"start", "type"},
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


def unpack(ext, data, language="eng"):
    if len(data) > 4500000:
        raise ValueError
    # Reject misleading extensions before choosing a parser. A signature
    # alone is never sufficient: the corresponding parser must also succeed.
    if ext == "pdf" and not re.match(rb"%PDF-\d\.\d\b", data):
        raise ValueError
    if ext in ("txt", "md", "html", "csv"):
        text = data.decode("utf-8-sig")
        if (
            not text.strip()
            or re.search(r"[\x00-\x08\x0e-\x1f\x7f]", text)
            or text.lstrip().startswith(("%PDF-", "PK\x03\x04", "{\\rtf"))
        ):
            raise ValueError
    stream = io.BytesIO(data)
    if ext in ("docx", "xlsx", "pptx"):
        if not data.startswith(b"PK\x03\x04"):
            raise ValueError
        with zipfile.ZipFile(stream) as z:
            inspect_office(z)
            for name in z.namelist():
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
        warnings = [
            "Review converted layout, list numbering, images and notes. The original file stays unchanged."
        ]
        overrides = set()
        from docx.oxml.ns import qn

        def running_text(container):
            if not container.paragraphs:
                return ""
            para = container.paragraphs[0]
            parts = []
            fields = {
                "PAGE": "{page}",
                "NUMPAGES": "{pages}",
                "SECTION": "{section}",
                "SECTIONPAGES": "{sectionPages}",
                "TITLE": "{title}",
            }
            # Word can split one field across many instruction runs. Read
            # cached display text for anything outside our safe vocabulary.
            stack = []

            def emit(text):
                if not stack:
                    parts.append(text)
                elif stack[-1]["separator"]:
                    stack[-1]["value"].append(text)

            def resolve(code, value):
                name = code.strip().upper().split()
                if (
                    name
                    and name[0] in fields
                    and (len(name) == 1 or name[1:] == ["\\*", "MERGEFORMAT"])
                ):
                    return fields[name[0]]
                message = "Some running fields use the original cached text only."
                if message not in warnings:
                    warnings.append(message)
                return value

            for child in para._p:
                if child.tag == qn("w:fldSimple"):
                    code = child.get(qn("w:instr"), "").strip().upper()
                    if (
                        child.get(qn("w:dirty")) != "true"
                        and code == "PAGE"
                        and child is para._p[-1]
                        and not len(child)
                    ):
                        continue
                    emit(
                        resolve(
                            code, "".join(el.text or "" for el in child.iter(qn("w:t")))
                        )
                    )
                    continue
                for el in child.iter():
                    if el.tag == qn("w:fldChar"):
                        mode = el.get(qn("w:fldCharType"))
                        if mode == "begin":
                            if len(stack) >= 10:
                                raise ValueError
                            stack.append(dict(code=[], value=[], separator=False))
                        elif mode == "separate" and stack:
                            stack[-1]["separator"] = True
                        elif mode == "end" and stack:
                            item = stack.pop()
                            emit(resolve("".join(item["code"]), "".join(item["value"])))
                    elif el.tag == qn("w:instrText") and stack:
                        stack[-1]["code"].append(el.text or "")
                    elif el.tag == qn("w:t"):
                        emit(el.text or "")
                    elif el.tag == qn("w:tab"):
                        emit(" ")
            if stack:
                warnings.append(
                    "Incomplete header or footer field. Check the original document."
                )
                parts.extend(stack[0]["value"])
            return "".join(parts).strip()[:500]

        notes = {}
        for rel in doc.part.rels.values():
            if (
                rel.reltype.endswith(("/footnotes", "/endnotes"))
                and not rel.is_external
            ):
                kind = rel.reltype.rsplit("/", 1)[-1][:-1]
                for note in fromstring(rel.target_part.blob):
                    lines = []
                    for paragraph in note.iter(qn("w:p")):
                        line = "".join(
                            (
                                t.text or ""
                                if t.tag == qn("w:t")
                                else (
                                    "\n"
                                    if t.tag == qn("w:br")
                                    else "\t" if t.tag == qn("w:tab") else ""
                                )
                            )
                            for t in paragraph.iter()
                        )
                        ind = paragraph.find(qn("w:pPr") + "/" + qn("w:ind"))
                        if ind is not None:
                            left = ind.get(qn("w:left"), "")
                            if left in {"360", "720", "1080", "1440"}:
                                line = "  " * (int(left) // 360) + line
                        if (
                            not lines
                            and paragraph.find(".//" + qn("w:" + kind + "Ref"))
                            is not None
                        ):
                            line = line.removeprefix(" ")
                        lines.append(line)
                    notes[kind, note.get(qn("w:id"))] = "\n".join(lines)
        noteNo = {"footnote": 0, "endnote": 0}

        def read_paragraph(part):
            out = []
            level = re.fullmatch("Heading ([1-6])", part.style.name)
            tag = "h" + level[1] if level else "p"
            align = {0: "left", 1: "center", 2: "right", 3: "justify"}.get(
                part.alignment, "left"
            )
            marker = ""
            for bookmark in part._p.iter(qn("w:bookmarkStart")):
                name = bookmark.get(qn("w:name"), "")
                if re.fullmatch(r"SQ_[0-9]{1,8}", name):
                    marker = f' data-anchor="{name}"'
                    break
            out.append(f'<{tag}{marker} style="text-align:{align}">')
            media = []
            from docx.text.run import Run
            from docx.text.hyperlink import Hyperlink

            for child in part._p:
                if child.tag in (qn("m:oMath"), qn("m:oMathPara")):
                    formula = read_math(child)
                    out.append(
                        f'<span data-type="inline-math" data-latex="{e(formula)}"></span>'
                    )
                    if "Check imported equations against the original." not in warnings:
                        warnings.append(
                            "Check imported equations against the original."
                        )
                    continue
                if child.tag in (qn("w:ins"), qn("w:del")):
                    text = "".join(
                        t.text or ""
                        for t in child.iter()
                        if t.tag in (qn("w:t"), qn("w:delText"))
                    )
                    if text:
                        old, new = (
                            (text, "") if child.tag == qn("w:del") else ("", text)
                        )
                        out.append(
                            f'<span data-academic="revision" data-target="{e(old)}" data-note="{e(new)}">{e(old)} → {e(new)}</span>'
                        )
                    continue
                if child.tag == qn("w:r"):
                    item = Run(child, part)
                elif child.tag == qn("w:hyperlink"):
                    item = Hyperlink(child, part)
                elif child.tag == qn("w:fldSimple"):
                    out.append(e("".join(t.text or "" for t in child.iter(qn("w:t")))))
                    continue
                else:
                    continue
                anchor = getattr(item, "fragment", "")
                if re.fullmatch(r"SQ_[0-9]{1,8}", anchor) and not item.address:
                    out.append(
                        f'<span data-academic="reference" data-target="{anchor}">{e(item.text)}</span>'
                    )
                    continue
                external = getattr(item, "address", "") or ""
                safe_link = external.lower().startswith(
                    ("https://", "http://", "mailto:")
                )
                if safe_link:
                    out.append(f'<a href="{e(external)}">')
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
                    if run.font.name in (
                        "Arial",
                        "Georgia",
                        "Inter",
                        "Times New Roman",
                        "Calibri",
                        "Cambria",
                        "Garamond",
                    ):
                        fragment = f'<span style="font-family:{run.font.name}">{fragment}</span>'
                    if not level and run.text.strip():
                        if run.font.name:
                            overrides.add(("font", run.font.name[:60]))
                        if run.font.size:
                            overrides.add(("size", run.font.size.pt))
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
                if safe_link:
                    out.append("</a>")
            out.append(f"</{tag}>")
            if part._p.find("w:pPr/w:sectPr", part._p.nsmap) is not None:
                media.append(
                    '<p><span data-academic="section">Section break</span></p>'
                )
            out.extend(media)
            return "".join(out)

        table_count = table_cells = 0

        def read_table(table, depth=1):
            nonlocal table_count, table_cells
            table_count += 1
            table_cells += len(table.rows) * len(table.columns)
            if depth > 4 or table_count > 100 or table_cells > 12000:
                raise ValueError("Document table nesting or size exceeds the conversion limit.")

            return office_table(
                table, render_cell=lambda cell: read_blocks(cell, depth + 1)
            )

        number = word_lists(doc, warnings)

        def read_blocks(container, depth):
            opened, blocks = [], []

            def close_to(level):
                while len(opened) > level:
                    blocks.append("</li></" + opened.pop()[0] + ">")

            for part in container.iter_inner_content():
                if isinstance(part, Table):
                    close_to(0)
                    blocks.append(read_table(part, depth))
                    continue
                info = number(part)
                if not info:
                    continuation = re.fullmatch(r"List Continue(?: ([23]))?", part.style.name)
                    close_to(int(continuation[1] or 1) if continuation else 0)
                    blocks.append(read_paragraph(part))
                    continue
                level, ident, kind, value = info
                tag = "ol" if kind else "ul"
                # Word allows a list to begin below level zero. The editor
                # requires each nested list to have a real parent item.
                level = min(level, len(opened) + 1)
                close_to(level)
                signature = tag, ident, kind
                if len(opened) == level and opened[-1] != signature:
                    close_to(level - 1)
                if len(opened) < level:
                    opened.append(signature)
                    start = f' start="{value}"' if kind and value != 1 else ""
                    marker = f' type="{kind}"' if kind and kind != "1" else ""
                    blocks.append(f"<{tag}{start}{marker}>")
                else:
                    blocks.append("</li>")
                blocks.append("<li>" + read_paragraph(part))
            close_to(0)
            return "".join(blocks)

        out.append(read_blocks(doc, 1))
        normal = doc.styles["Normal"] if "Normal" in doc.styles else None
        line = normal.paragraph_format.line_spacing if normal is not None else None
        margins = []
        sections = []
        if len(doc.sections) > 200:
            raise ValueError
        even_pages = bool(doc.settings.odd_and_even_pages_header_footer)
        for i, sec in enumerate(doc.sections):
            values = {
                side: (
                    round(getattr(sec, side + "_margin").mm, 2)
                    if getattr(sec, side + "_margin") is not None
                    else None
                )
                for side in ("left", "right", "top", "bottom")
            }
            margins.append(values)
            sheet = next(
                (name for name, (width, height) in PAPER_SIZES.items()
                 if sec.page_width and sec.page_height
                 and abs(sec.page_width.mm - width) < 1
                 and abs(sec.page_height.mm - height) < 1),
                None,
            )
            if sheet is None:
                warnings.append(
                    f"Section {i+1} uses an unsupported page size or orientation. Check page breaks."
                )
                sheet = "A4"
            props = {
                "header": running_text(sec.header),
                "footer": running_text(sec.footer),
                "paper": sheet,
            }
            if i == 0:
                defaults = props.copy()
                base = values["left"] if values["left"] is not None else 25
            section_layout = {k: v for k, v in props.items() if v != defaults[k]}
            if sec.different_first_page_header_footer:
                section_layout.update(
                    firstPage=True,
                    firstHeader=running_text(sec.first_page_header),
                    firstFooter=running_text(sec.first_page_footer),
                )
            if even_pages:
                section_layout.update(
                    evenHeader=running_text(sec.even_page_header),
                    evenFooter=running_text(sec.even_page_footer),
                )
            numbering = sec._sectPr.find(qn("w:pgNumType"))
            if numbering is not None:
                start = numbering.get(qn("w:start"))
                if start is not None:
                    if re.fullmatch(r"[0-9]{1,5}", start) and int(start) <= 32767:
                        section_layout["pageStart"] = int(start)
                    else:
                        warnings.append(f"Check the page start in section {i+1}.")
                fmt = numbering.get(qn("w:fmt"), "decimal")
                if fmt in ("lowerRoman", "upperRoman"):
                    section_layout["pageFormat"] = fmt
                elif fmt != "decimal":
                    warnings.append(f"Section {i+1} uses an unsupported page format. Showing decimal numbers.")
            for side, v in values.items():
                if v is None or v < 10 or v > 40:
                    warnings.append(
                        f"Check section {i+1} {side} margin. Only explicit 10–40 mm margins are preserved."
                    )
                elif abs(v - base) > 0.01:
                    section_layout[side] = v
            sections.append(section_layout)
        return dict(
            html="".join(out),
            warnings=warnings,
            overrides=sorted(overrides)[:100],
            margins=margins,
            layout=dict(
                **defaults,
                evenPages=even_pages,
                sections=sections if any(sections) else [],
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
        math_seen = False
        palette = None
        running = {}

        def shape(sh):
            nonlocal math_seen
            if sh.shape_type == 6:
                return "".join(shape(child) for child in sh.shapes)
            if sh.has_table:
                return office_table(sh.table, True)
            if sh.has_text_frame:
                # Keep altered running text as ordinary editable content. Only
                # restore fields written by this exporter, never infer them
                # from unmarked numeric labels or arbitrary slide placeholders.
                label = sh.name.split("/", 2)
                if (
                    master
                    and len(label) == 3
                    and label[0] == "AcademicDeck"
                    and label[1] in ("header", "footer")
                    and len(label[2]) <= 160
                ):
                    kind, pattern = label[1:]
                    if kind not in running or running[kind] == pattern:
                        expected = (
                            pattern.replace("{page}", str(slide_number))
                            .replace("{pages}", str(len(presentation.slides)))
                            .replace("{title}", presentation.core_properties.title)
                        )
                        if sh.text == expected:
                            running[kind] = pattern
                            return ""
                title = sh == s.shapes.title
                lines = []
                for index, paragraph in enumerate(sh.text_frame.paragraphs):
                    tag = "h2" if title and not index else "p"
                    fragments = []
                    from pptx.oxml.ns import qn as ppt
                    from pptx.text.text import _Run

                    for child in paragraph._p:
                        if child.tag == A14 + "m":
                            math_seen = True
                            for node in child.iter(OMML + "oMath"):
                                try:
                                    formula = read_math(node)
                                except (KeyError, ValueError):
                                    formula = ""
                                if formula:
                                    fragments.append(
                                        f'<span data-type="inline-math" data-latex="{e(formula)}"></span>'
                                    )
                                else:
                                    fragments.append(e("".join(node.itertext())))
                        elif child.tag == ppt("a:br"):
                            fragments.append("<br>")
                        elif child.tag == ppt("a:fld"):
                            fragments.append(
                                e("".join(t.text or "" for t in child.iter(ppt("a:t"))))
                            )
                        elif child.tag == ppt("a:r"):
                            run = _Run(child, paragraph)
                            body = e(run.text)
                            for flag, style in [
                                (run.font.bold, "strong"),
                                (run.font.italic, "em"),
                                (run.font.underline, "u"),
                            ]:
                                if flag:
                                    body = f"<{style}>{body}</{style}>"
                            fragments.append(body)
                    if fragments:
                        lines.append(f"<{tag}>" + "".join(fragments) + f"</{tag}>")
                return "".join(lines)
            if sh.shape_type == 13 and sh.image.ext in ("png", "jpg", "jpeg"):
                desc = sh._element.nvPicPr.cNvPr.get("descr", "")
                return f'<img alt="{e(desc)}" src="data:{sh.image.content_type};base64,{base64.b64encode(sh.image.blob).decode()}">'
            return ""

        presentation = Presentation(stream)
        for slide_number, s in enumerate(presentation.slides, 1):
            resolve_slide_choices(s)
            # Only restore app-owned presets. Do not infer a custom Office
            # master's geometry from its localized layout name or position.
            name = s._element.cSld.get("name", "").split("/")
            master = None
            if (
                len(name) == 3
                and name[0] == "AcademicDeck"
                and name[1] in DECK_COLORS
                and name[2] in ("Lecture", "Seminar", "Section")
            ):
                palette = name[1]
                master = name[2]
            slides.append(
                dict(
                    html="".join(shape(sh) for sh in s.shapes),
                    **({"master": master} if master else {}),
                    notes=(
                        s.notes_slide.notes_text_frame.text
                        if s.has_notes_slide and s.notes_slide.notes_text_frame
                        else ""
                    ),
                )
            )
        if not slides:
            raise ValueError
        return dict(
            slides=slides,
            **({"layout": {"deckTheme": palette, **running}} if palette else {}),
            warnings=[
                "Check fonts, charts, media and slide positioning. Master designs and animations are simplified.",
                *(
                    [
                        "Review imported equations against the original. Unsupported notation may be simplified."
                    ]
                    if math_seen
                    else []
                ),
            ],
            html="<hr>".join(x["html"] for x in slides),
        )
    if ext == "pdf":
        return read_pdf(data, language)
    if ext in ("csv", "xlsx"):
        if ext == "csv":
            rows = csv.reader(io.StringIO(data.decode("utf-8-sig")))
        else:
            from openpyxl import load_workbook

            sheet = load_workbook(stream, read_only=True, data_only=True, keep_links=False).active
            if sheet is None or (sheet.max_column or 0) > 50 or (sheet.max_row or 0) > 1000:
                raise ValueError

            def shown(cell):
                value = cell.value
                # A weight displayed as 40% is stored as 0.4 in Excel. Preserve
                # the unit only for explicit percentage formats, never by size.
                if type(value) in (int, float) and re.fullmatch(
                    r"[0#]+(?:\.[0#]+)?\s*%", cell.number_format or ""
                ):
                    return f"{100 * value:.12g}%"
                return value

            rows = ([shown(cell) for cell in row] for row in sheet.iter_rows())
        result = []
        for row in rows:
            if len(row) > 50 or len(result) >= 1000:
                raise ValueError
            result.append(row)
        return dict(html=tbl(result))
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


def research_bundle(d):
    """One bounded conversion. Never include credentials, draft history or share links."""
    import hashlib

    if d.get("slides") or not isinstance(d.get("html"), str):
        raise ValueError
    refs = d.get("refs", [])
    if (
        not isinstance(refs, list)
        or len(refs) > 1000
        or not all(isinstance(entry, dict) for entry in refs)
    ):
        raise ValueError
    contents = {}
    # Do not serialize application-only source fields or file metadata.
    keys = set(
        "id type title author editor issued DOI ISBN ISSN URL publisher container-title volume issue page publisher-place accessed language edition".split()
    )
    contents["references.json"] = json.dumps(
        [{k: v for k, v in entry.items() if k in keys} for entry in refs],
        ensure_ascii=False,
        allow_nan=False,
        indent=2,
    ).encode()
    document = soup(d["html"])
    tables = []
    for obj in document.find_all("table"):
        if len(tables) >= 100:
            raise ValueError
        rows, merges = table_grid(obj, allow_nested=True)
        entry = {"rows": rows, "merged_cells": merges}
        parent = obj.find_parent("table")
        if parent is not None:
            entry["parent_table"] = next(
                index for index, table in enumerate(document.find_all("table"))
                if table is parent
            )
            parent_rows, _ = table_grid(parent, rich=True)
            container = obj.find_parent(["td", "th"])
            entry["parent_cell"] = next(
                [i, j] for i, row in enumerate(parent_rows)
                for j, cell in enumerate(row) if cell is container
            )
        tables.append(entry)
    contents["tables.json"] = json.dumps(
        tables, ensure_ascii=False, allow_nan=False, indent=2
    ).encode()
    contents["report.docx"] = export(dict(d, format="docx"))
    contents["report.md"] = export(dict(d, format="md"))
    if sum(map(len, contents.values())) > 12000000:
        raise ValueError
    manifest = {
        "schema": 1,
        "title": str(d["title"])[:255],
        "linkedSources": len(refs),
        "tables": len(tables),
        "scope": "Tables are extracted cell text. Merged rectangles and nested parent cells use zero-based row and column indices; parent_table indexes this table list. References include linked records only. Review equations, fields and layout against the original.",
        "files": {
            k: {"bytes": len(v), "sha256": hashlib.sha256(v).hexdigest()}
            for k, v in contents.items()
        },
    }
    contents["manifest.json"] = json.dumps(
        manifest, ensure_ascii=False, indent=2
    ).encode()
    output = io.BytesIO()
    with zipfile.ZipFile(
        output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=4
    ) as archive:
        for key, body in contents.items():
            archive.writestr(key, body)
    return output.getvalue()


def export(d):
    ext = d["format"]
    if ext == "zip":
        return research_bundle(d)
    buf = io.BytesIO()
    layout = d.get("layout", {})
    s = (
        BeautifulSoup(clean(d["html"]), "html.parser")
        if ext == "docx"
        else soup(d["html"])
    )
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
                    if ext == "html":
                        line["class"] = "annotation"
                    s.append(line)
    if ext == "md":
        from markdownify import markdownify

        return markdownify(str(s), heading_style="ATX").encode()
    if ext == "html":
        return (
            '<!doctype html><meta charset="utf-8"><title>'
            + e(d["title"])
            + "</title><style>body{max-width:48em;margin:auto;line-height:1.6}img{max-width:100%}.annotation{white-space:pre-wrap}td,th{border:1px solid;padding:6px}</style>"
            + str(s)
        ).encode()
    if ext == "docx":
        from docx import Document
        from docx.shared import Mm, Pt
        from docx.enum.section import WD_ORIENT
        from docx.oxml import OxmlElement
        from docx.oxml.ns import qn

        doc = Document()
        doc.core_properties.title = str(d["title"])[:255]
        margin = max(10, min(40, float(layout.get("margin", 25))))
        overrides = layout.get("sections") or []
        if not isinstance(overrides, list) or len(overrides) > 200:
            raise ValueError

        def apply_geometry(section, index):
            change = overrides[index - 1] if index <= len(overrides) else {}
            if not isinstance(change, dict):
                raise ValueError
            paper = change.get("paper", layout.get("paper", "A4"))
            if not isinstance(paper, str) or paper not in PAPER_SIZES:
                raise ValueError
            width, height = PAPER_SIZES[paper]
            section.orientation = WD_ORIENT.LANDSCAPE if width > height else WD_ORIENT.PORTRAIT
            section.page_width, section.page_height = Mm(width), Mm(height)
            for side in ("left", "right", "top", "bottom"):
                v = float(change.get(side, margin))
                if not 10 <= v <= 40:
                    raise ValueError
                setattr(section, side + "_margin", Mm(v))
            return change

        apply_geometry(doc.sections[0], 1)
        normal = doc.styles["Normal"]
        normal.font.name = (
            "Times New Roman"
            if layout.get("font") == "Source"
            else layout.get("font", "Times New Roman")
        )
        normal.font.size = Pt(float(layout.get("size", 12)))
        normal.paragraph_format.line_spacing = float(layout.get("spacing", 1.5))

        def running(para, template, index):
            fields = {
                "{page}": "PAGE",
                "{pages}": "NUMPAGES",
                "{section}": "SECTION",
                "{sectionPages}": "SECTIONPAGES",
                "{title}": "TITLE",
            }
            for token in re.split(
                r"(\{(?:page|pages|section|sectionPages|title)\})", template
            ):
                if token in fields:
                    field = OxmlElement("w:fldSimple")
                    field.set(qn("w:instr"), fields[token])
                    field.set(qn("w:dirty"), "true")
                    if token == "{title}":
                        field.append(para.add_run(doc.core_properties.title)._r)
                    if token == "{section}":
                        # Some renderers display the cached SECTION result
                        # without evaluating that field.
                        field.append(para.add_run(str(index))._r)
                    para._p.append(field)
                elif token:
                    para.add_run(token)

        header = layout.get("header", "")
        footer = layout.get("footer", "")

        def add_running_fields():
            even_pages = layout.get("evenPages", False)
            if not isinstance(even_pages, bool):
                raise ValueError
            doc.settings.odd_and_even_pages_header_footer = even_pages
            previous = None
            for index, section in enumerate(doc.sections, 1):
                change = apply_geometry(section, index)
                # add_section clones the preceding sectPr. Rebuild the page
                # counter once, after the final break, so restarts never leak.
                props = section._sectPr
                for old in props.findall(qn("w:pgNumType")):
                    props.remove(old)
                fmt = change.get("pageFormat", "decimal")
                if fmt not in ("lowerRoman", "upperRoman", "decimal"):
                    raise ValueError
                if "pageStart" in change or fmt != "decimal" or index > 1:
                    numbering = OxmlElement("w:pgNumType")
                    numbering.set(qn("w:fmt"), fmt)
                    if "pageStart" in change:
                        start = change["pageStart"]
                        if type(start) is not int or not 0 <= start <= 32767:
                            raise ValueError
                        numbering.set(qn("w:start"), str(start))
                    props.insert_element_before(
                        numbering, "w:cols", "w:formProt", "w:vAlign", "w:titlePg",
                        "w:textDirection", "w:docGrid", "w:sectPrChange"
                    )
                head = change.get("header", header)
                foot = change.get("footer", footer)
                if not all(isinstance(x, str) and len(x) <= 500 for x in (head, foot)):
                    raise ValueError
                automatic = "{page}" not in head + foot
                if not previous or head != previous[0] or "{section}" in head:
                    section.header.is_linked_to_previous = False
                    running(section.header.paragraphs[0], head, index)
                if (
                    not previous
                    or (foot, automatic) != previous[1:]
                    or "{section}" in foot
                ):
                    section.footer.is_linked_to_previous = False
                    para = section.footer.paragraphs[0]
                    running(para, foot, index)
                    if automatic:
                        para.add_run(" ")
                        field = OxmlElement("w:fldSimple")
                        field.set(qn("w:instr"), "PAGE")
                        para._p.append(field)
                previous = (head, foot, automatic)
                first = change.get("firstPage", False)
                if not isinstance(first, bool):
                    raise ValueError
                section.different_first_page_header_footer = first
                for enabled, prefix, head_part, foot_part in (
                    (first, "first", section.first_page_header, section.first_page_footer),
                    (even_pages, "even", section.even_page_header, section.even_page_footer),
                ):
                    if not enabled:
                        continue
                    special_head = change.get(prefix + "Header", head)
                    special_foot = change.get(prefix + "Footer", foot)
                    if not all(isinstance(x, str) and len(x) <= 500 for x in (special_head, special_foot)):
                        raise ValueError
                    # A supplied empty variant is deliberately blank. An
                    # unspecified footer inherits the regular automatic folio.
                    auto = prefix + "Footer" not in change and "{page}" not in special_head + special_foot
                    head_part.is_linked_to_previous = False
                    foot_part.is_linked_to_previous = False
                    running(head_part.paragraphs[0], special_head, index)
                    para = foot_part.paragraphs[0]
                    running(para, special_foot, index)
                    if auto:
                        para.add_run(" ")
                        field = OxmlElement("w:fldSimple")
                        field.set(qn("w:instr"), "PAGE")
                        # Explicitly mark the field as dirty so a re-import
                        # retains the variant's inherited page number.
                        field.set(qn("w:dirty"), "true")
                        para._p.append(field)

        annotations = {"footnote": [], "endnote": []}

        def note(paragraph, text, kind):
            footnotes = annotations[kind]
            n = len(footnotes) + 1
            ref = OxmlElement("w:" + kind + "Reference")
            ref.set(qn("w:id"), str(n))
            run = paragraph.add_run()
            run.font.superscript = True
            run._r.append(ref)
            # Represent subordinate paragraphs inside a single native note.
            # A reference to another footnote inside this part is not portable.
            parts = []
            for index, line in enumerate(text.split("\n")):
                depth = min(4, (len(line) - len(line.lstrip(" "))) // 2) if index else 0
                props = f'<w:pPr><w:ind w:left="{depth*360}"/></w:pPr>' if depth else ""
                marker = "" if index else f"<w:r><w:{kind}Ref/></w:r>"
                value = ("" if index else " ") + line[depth * 2 :]
                parts.append(
                    f'<w:p>{props}{marker}<w:r><w:t xml:space="preserve">{e(value)}</w:t></w:r></w:p>'
                )
            footnotes.append(f'<w:{kind} w:id="{n}">' + "".join(parts) + f"</w:{kind}>")

        # Generate safe, unique Word identifiers. Never place document-supplied
        # text in a field instruction or an external hyperlink target.
        bookmarks = {}
        for element in s.find_all(
            ["p", "h1", "h2", "h3", "h4", "h5", "h6"], recursive=False
        ):
            anchor = element.get("data-anchor")
            if anchor and anchor not in bookmarks:
                bookmarks[anchor] = (len(bookmarks) + 1, element)

        def mark(paragraph, element):
            item = bookmarks.get(element.get("data-anchor"))
            if not item or item[1] is not element:
                return
            number = str(item[0])
            start = OxmlElement("w:bookmarkStart")
            start.set(qn("w:id"), number)
            start.set(qn("w:name"), "SQ_" + number)
            end = OxmlElement("w:bookmarkEnd")
            end.set(qn("w:id"), number)
            paragraph._p.insert(1 if paragraph._p.pPr is not None else 0, start)
            paragraph._p.append(end)

        rev_id = 0

        def equation(paragraph, code):
            try:
                paragraph._p.append(native_math(code))
            except ValueError:
                paragraph.add_run("$" + code + "$")

        def revision(paragraph, value, remove):
            nonlocal rev_id
            if not value:
                return
            rev_id += 1
            change = OxmlElement("w:del" if remove else "w:ins")
            change.set(qn("w:author"), "Reviewer")
            change.set(qn("w:id"), str(rev_id))
            run = paragraph.add_run(value)
            if remove:
                for text in run._r.iter(qn("w:t")):
                    text.tag = qn("w:delText")
            change.append(run._r)
            paragraph._p.append(change)

        def write_text(p, x, in_cell=False):
            for a in x.descendants:
                if a.name and a.has_attr("data-latex"):
                    equation(p, a["data-latex"])
                elif a.name == "br":
                    p.add_run().add_break()
                elif not a.name:
                    host = a.parent
                    if host.get("data-academic") == "revision":
                        revision(p, host.get("data-target", ""), True)
                        revision(p, host.get("data-note", ""), False)
                        continue
                    if host.get("data-academic") == "section":
                        if in_cell:
                            p.add_run().add_break()
                        else:
                            new_section = doc.add_section()
                            apply_geometry(new_section, len(doc.sections))
                            p = doc.add_paragraph()
                        continue
                    if host.get("data-academic") in annotations:
                        note(p, host.get("data-note", ""), host.get("data-academic"))
                        continue
                    target = bookmarks.get(host.get("data-target"))
                    if host.get("data-academic") == "reference" and target:
                        from docx.shared import RGBColor

                        link = OxmlElement("w:hyperlink")
                        link.set(qn("w:anchor"), "SQ_" + str(target[0]))
                        run = p.add_run(str(a))
                        run.underline = True
                        run.font.color.rgb = RGBColor(16, 90, 73)

                        # A cached REF remains readable with field updates disabled.
                        def control(kind):
                            el = OxmlElement("w:fldChar")
                            el.set(qn("w:fldCharType"), kind)
                            holder = OxmlElement("w:r")
                            holder.append(el)
                            link.append(holder)

                        control("begin")
                        instr = OxmlElement("w:instrText")
                        instr.text = " REF SQ_" + str(target[0]) + " "
                        holder = OxmlElement("w:r")
                        holder.append(instr)
                        link.append(holder)
                        control("separate")
                        link.append(run._r)
                        control("end")
                        p._p.append(link)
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
                    if a.find_parent(["strong", "b"]):
                        r.bold = True
                    r.italic = bool(a.find_parent(["i", "em"]))
                    r.underline = bool(a.find_parent("u"))
                    anchor = a.find_parent("a")
                    if anchor and anchor.get("href", "").startswith(
                        ("https://", "http://")
                    ):
                        from docx.opc.constants import RELATIONSHIP_TYPE

                        link = OxmlElement("w:hyperlink")
                        link.set(
                            qn("r:id"),
                            doc.part.relate_to(
                                anchor["href"],
                                RELATIONSHIP_TYPE.HYPERLINK,
                                is_external=True,
                            ),
                        )
                        r.underline = True
                        link.append(r._r)
                        p._p.append(link)
            for i, align in enumerate(("left", "center", "right", "justify")):
                if align in x.get("style", ""):
                    p.alignment = i

        allocate_list = word_list_writer(doc)

        def write_list(group, depth=1, paragraph=doc.add_paragraph, in_cell=False):
            number = allocate_list(group, depth)
            suffix = " " + str(min(depth, 3)) if depth > 1 else ""
            style = ("List Bullet" if group.name == "ul" else "List Number") + suffix
            for li in group.find_all("li", recursive=False):
                current = paragraph()
                current.style = style
                props = current._p.get_or_add_pPr().get_or_add_numPr()
                props.get_or_add_ilvl().val = depth - 1
                props.get_or_add_numId().val = number
                for item in list(li.children):
                    if item.name in ("ol", "ul"):
                        write_list(item, depth + 1, paragraph, in_cell)
                        current = None
                        continue
                    if not item.name and not str(item).strip() and current is None:
                        continue
                    if current is None:
                        current = paragraph()
                        current.style = "List Continue" + suffix
                    if item.name == "p":
                        write_text(current, item, in_cell=in_cell)
                        mark(current, item)
                        current = None
                    else:
                        wrapper = s.new_tag("span")
                        wrapper.append(item)
                        write_text(current, wrapper, in_cell=in_cell)

        table_count = table_cells = 0

        def write_table(container, node, depth=1):
            from copy import deepcopy

            nonlocal table_count, table_cells
            rows, merges = table_grid(node, rich=True)
            cols = len(rows[0])
            table_count += 1
            table_cells += len(rows) * cols
            if depth > 4 or table_count > 100 or table_cells > 12000:
                raise ValueError("Document table nesting or size exceeds the conversion limit.")
            t = container.add_table(rows=len(rows), cols=cols)
            t.style = "Table Grid"
            cells = t._cells
            for r, c, rr, cc in merges:
                cells[r * cols + c].merge(cells[rr * cols + cc])
            cells = t._cells
            for i, row in enumerate(rows):
                for j, value in enumerate(row):
                    if not value:
                        continue
                    cell = cells[i * cols + j]
                    pending = cell.paragraphs[0]
                    inline = s.new_tag("span")

                    def paragraph():
                        nonlocal pending
                        p = pending if pending is not None else cell.add_paragraph()
                        pending = None
                        return p

                    def flush():
                        nonlocal inline
                        if inline.contents:
                            write_text(paragraph(), inline, in_cell=True)
                            inline = s.new_tag("span")

                    for block in value.children:
                        if block.name == "table":
                            flush()
                            write_table(cell, block, depth + 1)
                            # Word requires a paragraph as the final cell child.
                            # Reuse it for the next block rather than adding blanks.
                            pending = cell.paragraphs[-1]
                        elif block.name in ("ol", "ul"):
                            flush()
                            write_list(block, paragraph=paragraph, in_cell=True)
                        elif block.name and block.has_attr("data-latex"):
                            flush()
                            equation(paragraph(), block["data-latex"])
                        elif block.name in ("p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre"):
                            if block.find("table"):
                                raise ValueError("Place nested tables directly in their containing cell.")
                            flush()
                            dest = paragraph()
                            if re.fullmatch("h[1-6]", block.name):
                                dest.style = "Heading " + block.name[1]
                            write_text(dest, block, in_cell=True)
                        elif str(block).strip() or (not block.name and inline.contents):
                            if block.name and block.find("table"):
                                raise ValueError("Place nested tables directly in their containing cell.")
                            inline.append(deepcopy(block))
                    flush()
            # Repeat explicitly marked, leading complete header rows only.
            # Word has row-level header semantics, not arbitrary HTML th scopes.
            for i, row in enumerate(rows):
                source_cells = [cell for cell in row if cell]
                if not source_cells or any(cell.name != "th" for cell in source_cells):
                    break
                t.rows[i]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
                for cell in t.rows[i].cells:
                    for par in cell.paragraphs:
                        par.paragraph_format.keep_with_next = True
                        for run in par.runs:
                            run.bold = True

        for x in s.children:
            if x.name == "table":
                write_table(doc, x)
            elif x.name == "img":
                current = doc.sections[-1]
                width = current.page_width - current.left_margin - current.right_margin
                height = current.page_height - current.top_margin - current.bottom_margin - Mm(25)
                image = doc.add_picture(picture(x), width=width)
                image._inline.docPr.set("descr", x.get("alt", ""))
                if image.height > height:
                    image.width = int(image.width * height / image.height)
                    image.height = height
            elif x.name == "hr":
                doc.add_page_break()
            elif x.name and x.has_attr("data-latex"):
                equation(doc.add_paragraph(), x["data-latex"])
            elif x.name in ("ul", "ol"):
                write_list(x)
            elif x.name:
                p = (
                    doc.add_heading("", int(x.name[1]))
                    if re.fullmatch("h[1-6]", x.name)
                    else doc.add_paragraph()
                )
                write_text(p, x)
                mark(p, x)
            elif str(x).strip():
                doc.add_paragraph(str(x))
        add_running_fields()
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

        from pptx.enum.shapes import MSO_SHAPE
        from pptx.enum.text import MSO_AUTO_SIZE, MSO_ANCHOR, PP_ALIGN
        from textwrap import wrap

        prs = Presentation()
        prs.core_properties.title = d["title"][:255]
        palette = layout.get("deckTheme", "Forest")
        if not isinstance(palette, str) or palette not in DECK_COLORS:
            raise ValueError
        heading_color, accent_color = map(RGBColor.from_string, DECK_COLORS[palette])
        prs.slide_width = Inches(13.333)
        if not 1 <= len(d["slides"]) <= 120:
            raise ValueError

        def text_box(
            shape, content, top, height, size, color, width=11.85, heading=False
        ):
            shape.left = Inches(0.70)
            shape.width = Inches(width)
            shape.top = Inches(top)
            shape.height = Inches(height)
            frame = shape.text_frame
            frame.vertical_anchor = MSO_ANCHOR.TOP
            frame.word_wrap = True
            frame.auto_size = MSO_AUTO_SIZE.TEXT_TO_FIT_SHAPE
            equations = []
            if isinstance(content, list):
                frame.clear()
                for ix, row in enumerate(content):
                    p = frame.add_paragraph() if ix else frame.paragraphs[0]
                    for words, bold, italic, underline, expression in row:
                        run = p.add_run()
                        if expression is not None:
                            code, native = expression
                            equations.append((run._r, native))
                            run.text = "$" + code + "$"
                        else:
                            run.text = words
                        run.font.bold = bold
                        run.font.italic = italic
                        run.font.underline = underline
            else:
                frame.text = content
            for paragraph in frame.paragraphs:
                paragraph.alignment = PP_ALIGN.LEFT
                paragraph.font.size = Pt(size)
                paragraph.font.name = "Georgia" if heading else "Arial"
                paragraph.font.color.rgb = color
                paragraph.space_after = Pt(5)
            presentation_math(shape, equations)

        for slide in d["slides"]:
            from bs4 import NavigableString

            body = BeautifulSoup(clean(slide["html"]), "html.parser")
            expressions = {}
            for element in list(body.select("[data-latex]")):
                code = element["data-latex"]
                try:
                    if element.find_parent(["table", "h1", "h2", "h3"]):
                        raise ValueError
                    math = native_math(code)
                except ValueError:
                    element.replace_with(" $" + code + "$ ")
                    continue
                marker = NavigableString("\ufffc")
                expressions[id(marker)] = (code, math)
                if element.name == "div":
                    element.clear()
                    del element["data-latex"]
                    element.append(marker)
                else:
                    element.replace_with(marker)
            title = body.find(["h1", "h2", "h3"])
            if (
                not title
                and body.p
                and not any(id(x) in expressions for x in body.p.descendants)
                and len(body.p.get_text(strip=True)) in range(1, 80)
            ):
                title = body.p
            head = title.extract().get_text() if title else d["title"]
            # Keep multiple visual objects on editable continuation slides.
            visuals = []
            for obj in list(body.find_all(["img", "table"])):
                if obj.name == "img":
                    visuals.append(("image", obj.extract()))
                    continue
                rows, merges = table_grid(obj)
                if merges:
                    if len(rows) > 10 or len(rows[0]) > 20:
                        raise ValueError
                    visuals.append(("merged", (rows, merges)))
                    obj.extract()
                    continue
                if not rows or not 1 <= max(map(len, rows)) <= 30 or len(rows) > 100:
                    raise ValueError
                step = 7
                header = bool(obj.find("tr").find("th"))
                while rows:
                    visuals.append(("grid", rows[:step]))
                    if len(rows) <= step:
                        break
                    rows = (rows[:1] if header else []) + rows[step:]
                obj.extract()
            chunks = []
            lines = []
            width = 39 if visuals else 70
            # Wrap by block while preserving the direct emphasis of
            # inline runs. Nested lists are linearized in reading order.
            from bs4 import NavigableString

            chars = []
            marks = []

            def flush_lines():
                source = "".join(chars)
                cursor = 0
                for ln in wrap(
                    source,
                    width,
                    break_long_words=False,
                    break_on_hyphens=False,
                    replace_whitespace=False,
                    expand_tabs=False,
                ):
                    offset = source.index(ln, cursor)
                    cursor = offset + len(ln)
                    runs = []
                    for index in range(offset, cursor):
                        style = marks[index]
                        if not runs or runs[-1][1:] != style:
                            runs.append(["", *style])
                        runs[-1][0] += source[index]
                    lines.append(runs)
                    if len(lines) >= 10:
                        chunks.append(lines.copy())
                        lines.clear()
                chars.clear()
                marks.clear()

            for item in body.descendants:
                if item.name in (
                    "p",
                    "div",
                    "li",
                    "h1",
                    "h2",
                    "h3",
                    "h4",
                    "h5",
                    "h6",
                    "br",
                    "pre",
                    "blockquote",
                ):
                    flush_lines()
                if not isinstance(item, NavigableString):
                    continue
                parents = {el.name for el in item.parents}
                style = [
                    bool({"b", "strong"} & parents),
                    bool({"i", "em"} & parents),
                    "u" in parents,
                    expressions.get(id(item)),
                ]
                for piece in re.split(r"(\n)", str(item)):
                    if piece == "\n":
                        flush_lines()
                    else:
                        chars.extend(piece)
                        marks.extend([style] * len(piece))
            flush_lines()
            if lines:
                chunks.append(lines)
            total = max(len(chunks), len(visuals), 1)
            if len(prs.slides) + total > 120:
                raise ValueError
            for ix in range(total):
                master_name = slide.get("master") or layout.get("master") or "Lecture"
                if master_name not in ("Lecture", "Seminar", "Section"):
                    raise ValueError
                master = {"Lecture": 5, "Seminar": 1, "Section": 2}[master_name]
                page = prs.slides.add_slide(prs.slide_layouts[master])
                page._element.cSld.set("name", f"AcademicDeck/{palette}/{master_name}")
                for placeholder in list(page.placeholders):
                    if placeholder != page.shapes.title:
                        node = placeholder._element
                        node.getparent().remove(node)
                text = chunks[ix] if ix < len(chunks) else ""
                kind, obj = visuals[ix] if ix < len(visuals) else (None, None)
                rule = page.shapes.add_shape(
                    MSO_SHAPE.RECTANGLE,
                    Inches(0.8),
                    Inches(0.52),
                    Inches(0.78),
                    Inches(0.065),
                )
                rule.fill.solid()
                rule.fill.fore_color.rgb = accent_color
                if master_name == "Seminar":
                    rule.width = Inches(3.25)
                elif master_name == "Section":
                    rule.left = (prs.slide_width - rule.width) // 2
                rule.line.fill.background()
                text_box(
                    page.shapes.title,
                    head + (" · " + str(ix + 1) + "/" + str(total) if ix else ""),
                    0.74,
                    1.38,
                    34 if len(head) < 45 else 26,
                    heading_color,
                    heading=True,
                )
                if master_name == "Section":
                    for part in page.shapes.title.text_frame.paragraphs:
                        part.alignment = PP_ALIGN.CENTER
                    if not text and not kind:
                        page.shapes.title.top = Inches(2.95)
                        rule.top = Inches(2.65)
                if text:
                    box = page.shapes.add_textbox(0, 0, 0, 0)
                    text_box(
                        box,
                        text,
                        2.2,
                        4.67,
                        21,
                        RGBColor(38, 59, 54),
                        5.5 if kind else 11.85,
                    )
                left = Inches(6.55 if text else 0.8)
                space = Inches(5.95 if text else 11.72)
                merges = []
                if kind == "merged":
                    obj, merges = obj
                    kind = "grid"
                if kind == "grid":
                    cols = max(map(len, obj))
                    table = page.shapes.add_table(
                        len(obj),
                        cols,
                        left,
                        Inches(2.17),
                        space,
                        Inches(min(4.4, 0.59 * len(obj))),
                    ).table
                    for i, row in enumerate(obj):
                        for j, value in enumerate(row):
                            cell = table.cell(i, j)
                            cell.text = value
                            cell.fill.solid()
                            cell.fill.fore_color.rgb = (
                                heading_color
                                if i == 0
                                else (
                                    RGBColor(238, 246, 243)
                                    if i % 2
                                    else RGBColor(249, 251, 248)
                                )
                            )
                            for paragraph in cell.text_frame.paragraphs:
                                paragraph.font.size = Pt(14 if cols < 6 else 11)
                                paragraph.font.bold = i == 0
                                paragraph.font.color.rgb = (
                                    RGBColor(255, 255, 255)
                                    if i == 0
                                    else RGBColor(18, 51, 44)
                                )
                    for r, c, rr, cc in merges:
                        table.cell(r, c).merge(table.cell(rr, cc))
                if kind == "image":
                    image = page.shapes.add_picture(
                        picture(obj), left, Inches(2.15), width=space
                    )
                    target = Inches(4.65)
                    if image.height > target:
                        image.width = int(image.width * target / image.height)
                        image.height = target
                        image.left = left + (space - image.width) // 2
                    image._element.nvPicPr.cNvPr.set("descr", obj.get("alt", "")[:1000])
                if ix == 0:
                    page.notes_slide.notes_text_frame.text = slide.get("notes", "")
        # Continuations have been allocated. The total now includes them.
        # A native DrawingML field updates a page number after reordering in
        # PowerPoint. Title and total are calculated at export.
        from uuid import uuid4
        from pptx.oxml.ns import qn as tag

        for number, target_page in enumerate(prs.slides, 1):
            for key, top in (("header", 0.08), ("footer", 7.05)):
                pattern = layout.get(key, "")
                if not pattern:
                    continue
                if (
                    not isinstance(pattern, str)
                    or len(pattern) > 160
                    or any(x in pattern for x in ("\r", "\n"))
                ):
                    raise ValueError
                box = target_page.shapes.add_textbox(
                    Inches(0.72), Inches(top), Inches(11.85), Inches(0.36)
                )
                box.name = f"AcademicDeck/{key}/{pattern}"
                frame = box.text_frame
                frame.auto_size = MSO_AUTO_SIZE.TEXT_TO_FIT_SHAPE
                frame.word_wrap = False
                para = frame.paragraphs[0]
                para.font.size = Pt(11)
                para.font.color.rgb = heading_color
                for piece in re.split(r"(\{page\}|\{pages\}|\{title\})", pattern):
                    if not piece:
                        continue
                    run = para.add_run()
                    run.text = {
                        "{page}": str(number),
                        "{pages}": str(len(prs.slides)),
                        "{title}": d["title"],
                    }.get(piece, piece)
                    if piece == "{page}":
                        run._r.tag = tag("a:fld")
                        run._r.set("type", "slidenum")
                        run._r.set("id", "{" + str(uuid4()).upper() + "}")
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
        parsed = unpack(
            args["ext"],
            base64.b64decode(args["data"], validate=True),
            args.get("ocrLanguage", "eng"),
        )
        parsed["parsedFormat"] = args["ext"]
        out = json.dumps(parsed, allow_nan=False).encode()
    elif sys.argv[1] == "chem":
        from chemistry import compute

        out = json.dumps(compute(args), allow_nan=False).encode()
    else:
        out = export(args)
    if len(out) > 6000000:
        raise ValueError
    sys.stdout.buffer.write(out)
