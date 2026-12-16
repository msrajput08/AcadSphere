"""Bounded passive document import inside the converter process."""

import ctypes as c
import io
import math
from html import escape
from pathlib import PurePosixPath
from defusedxml.ElementTree import fromstring


def inspect_office(archive):
    members = archive.infolist()
    if len(members) > 800 or sum(m.file_size for m in members) > 24 * 1024**2:
        raise ValueError
    seen = set()
    for m in members:
        name = m.filename.casefold()
        path = PurePosixPath(name)
        if (
            name in seen
            or path.is_absolute()
            or ".." in path.parts
            or "\\" in name
            or m.flag_bits & 1
        ):
            raise ValueError
        seen.add(name)
        if name.endswith(
            (
                ".exe",
                ".js",
                ".vbs",
                ".dll",
                ".ocx",
                ".hta",
                ".com",
                ".scr",
                ".jar",
                ".msi",
                ".zip",
            )
        ) or any(key in path.parts for key in ("embeddings", "activex")):
            raise ValueError
        if name.endswith((".xml", ".rels")):
            root = fromstring(archive.read(m), forbid_dtd=True)
            if name.endswith(".rels"):
                for rel in root:
                    if rel.get("TargetMode", "").lower() == "external":
                        if not rel.get("Type", "").endswith(
                            "/hyperlink"
                        ) or not rel.get("Target", "").lower().startswith(
                            ("https://", "http://", "mailto:")
                        ):
                            raise ValueError
            if name == "[content_types].xml" and any(
                any(
                    key in t.get("ContentType", "").lower()
                    for key in ("macroenabled", "vbaproject", "oleobject", "activex")
                )
                for t in root
            ):
                raise ValueError


OCR_LANGUAGES = ("eng", "hin", "mar", "fra", "spa", "deu")


class ScanOCR:
    # Allow a single packaged recognition model per short-lived conversion.
    def __init__(self, language):
        if language not in OCR_LANGUAGES:
            raise ValueError
        lib = c.CDLL("libtesseract.so.5")
        ptr = c.c_void_p

        def fn(name, out, *args):
            f = getattr(lib, "Tess" + name)
            f.argtypes = args
            f.restype = out
            return f

        self.handle = fn("BaseAPICreate", ptr)()
        self.delete = fn("BaseAPIDelete", None, ptr)
        self.set_image = fn(
            "BaseAPISetImage", None, ptr, ptr, c.c_int, c.c_int, c.c_int, c.c_int
        )
        self.get = fn("BaseAPIGetUTF8Text", ptr, ptr)
        self.free = fn("DeleteText", None, ptr)
        self.confidence = fn("BaseAPIMeanTextConf", c.c_int, ptr)
        self.clear = fn("BaseAPIClear", None, ptr)
        if not self.handle or fn("BaseAPIInit3", c.c_int, ptr, c.c_char_p, c.c_char_p)(
            self.handle, None, language.encode("ascii")
        ):
            if self.handle:
                self.delete(self.handle)
            raise ValueError

    def read(self, page):
        width, height = page.get_size()
        if not (0 < width <= 14400 and 0 < height <= 14400):
            raise ValueError
        scale = min(3, 2000 / max(width, height), math.sqrt(2600000 / (width * height)))
        bitmap = page.render(scale=scale, grayscale=True)
        try:
            self.set_image(
                self.handle,
                bitmap.buffer,
                bitmap.width,
                bitmap.height,
                1,
                bitmap.stride,
            )
            ptr = self.get(self.handle)
            if not ptr:
                raise ValueError
            try:
                return c.string_at(ptr).decode("utf-8").strip(), self.confidence(
                    self.handle
                )
            finally:
                self.free(ptr)
        finally:
            self.clear(self.handle)
            bitmap.close()


def read_pdf(data, language="eng"):
    if language not in OCR_LANGUAGES:
        raise ValueError
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted or not 1 <= len(reader.pages) <= 100:
        raise ValueError
    root = reader.root_object
    names = root.get("/Names", {})
    if hasattr(names, "get_object"):
        names = names.get_object()
    if "/AA" in root or any(k in names for k in ("/JavaScript", "/EmbeddedFiles")):
        raise ValueError
    action = root.get("/OpenAction")
    if action is not None and isinstance(action.get_object(), dict):
        raise ValueError
    pages = []
    blank = []
    for i, page in enumerate(reader.pages):
        if "/AA" in page:
            raise ValueError
        annotations = page.get("/Annots")
        for annot in (annotations.get_object() or []) if annotations else []:
            a = annot.get_object()
            if "/AA" in a or a.get("/Subtype") in (
                "/FileAttachment",
                "/RichMedia",
                "/Movie",
            ):
                raise ValueError
            if a.get("/A") and a["/A"].get("/S") not in ("/GoTo", "/URI"):
                raise ValueError
        value = page.extract_text().strip()
        if not value or (
            len(value) < 25
            and page.get("/Resources")
            and page["/Resources"].get("/XObject")
        ):
            blank.append(i)
        pages.append(value)
    if len(blank) > 8:
        raise ValueError
    report = []
    if blank:
        import pypdfium2 as pdfium

        ocr = ScanOCR(language)
        try:
            with pdfium.PdfDocument(data) as doc:
                if len(doc) != len(pages):
                    raise ValueError
                for i in blank:
                    page = doc[i]
                    try:
                        text, score = ocr.read(page)
                    finally:
                        page.close()
                    if text and (not pages[i] or pages[i] in text):
                        pages[i] = text
                    elif text:
                        pages[i] += "\n" + text
                    report.append(
                        {"page": i + 1, "confidence": score, "recognized": bool(text)}
                    )
        finally:
            ocr.delete(ocr.handle)
    if not any(pages):
        raise ValueError
    return dict(
        html="<hr>".join(
            "<p>" + escape(t).replace("\n", "<br>") + "</p>" for t in pages
        ),
        pages=len(pages),
        ocr=report,
        ocrLanguage=language if blank else None,
    )


def office_table(table, slides=False, render_cell=None):
    rows = table.rows
    if (
        len(rows) > 500
        or len(table.columns) > 60
        or len(rows) * len(table.columns) > 4000
    ):
        raise ValueError
    grid = {}
    html = []
    for y, row in enumerate(rows):
        html.append("<tr>")
        for x, cell in enumerate(row.cells):
            if slides:
                if cell.is_spanned:
                    continue
                w, h = cell.span_width, cell.span_height
            else:
                node = cell._tc
                if node in grid:
                    continue
                grid[node] = True
                w, h = node.right - node.left, node.bottom - node.top
            attrs = (f' colspan="{w}"' if w > 1 else "") + (
                f' rowspan="{h}"' if h > 1 else ""
            )
            tag = "th" if y == 0 else "td"
            html.append(
                f"<{tag}{attrs}>"
                + (
                    render_cell(cell)
                    if render_cell
                    else escape(cell.text).replace("\n", "<br>")
                )
                + f"</{tag}>"
            )
        html.append("</tr>")
    return "<table>" + "".join(html) + "</table>"


def table_grid(obj, rich=False):
    rows = obj.find_all("tr")
    if obj.find("table") or not 1 <= len(rows) <= 500:
        raise ValueError
    placed = {}
    merges = []
    for i, row in enumerate(rows):
        j = 0
        for cell in row.find_all(["td", "th"], recursive=False):
            while (i, j) in placed:
                j += 1
            h, w = int(cell.get("rowspan", 1)), int(cell.get("colspan", 1))
            if h < 1 or w < 1 or h + i > len(rows) or j + w > 60:
                raise ValueError
            for y in range(i, i + h):
                for x in range(j, j + w):
                    if (y, x) in placed or len(placed) >= 4000:
                        raise ValueError
                    placed[y, x] = ""
            if w * h > 1:
                merges.append((i, j, i + h - 1, j + w - 1))
            if rich:
                placed[i, j] = cell
                j += w
                continue
            for br in cell.find_all("br"):
                br.replace_with("\n")
            placed[i, j] = cell.get_text(" ", strip=True)
            j += w
    cols = 1 + max(x for y, x in placed)
    if len(rows) * cols > 4000:
        raise ValueError
    return [
        [placed.get((i, j), "") for j in range(cols)] for i in range(len(rows))
    ], merges


def native_math(latex):
    """Small reversible OMML subset. Fall back to the exact source for other TeX."""
    import re
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    def elem(name, *children):
        el = OxmlElement("m:" + name)
        for child in children:
            el.append(child)
        return el

    def run(value):
        t = elem("t")
        t.text = value
        t.set(qn("xml:space"), "preserve")
        return elem("r", t)

    if not 0 < len(latex) <= 1500:
        raise ValueError
    tokens = re.findall(r"\\[a-zA-Z]+|.", latex, flags=re.S)
    pos = 0

    def atom(depth):
        nonlocal pos
        if depth > 24 or pos >= len(tokens):
            raise ValueError
        tok = tokens[pos]
        pos += 1
        if tok == "{":
            return expr(depth + 1, True)
        if tok in ("^", "_", "}", "&", "$", "\\"):
            raise ValueError
        if tok == r"\frac":
            return [
                elem("f", elem("num", *atom(depth + 1)), elem("den", *atom(depth + 1)))
            ]
        if tok == r"\sqrt":
            if tokens[pos : pos + 1] == ["["]:
                raise ValueError
            hide = elem("degHide")
            hide.set(qn("m:val"), "1")
            return [
                elem(
                    "rad", elem("radPr", hide), elem("deg"), elem("e", *atom(depth + 1))
                )
            ]
        if tok.startswith("\\"):
            if (
                tok[1:]
                not in "alpha beta gamma delta theta pi sigma lambda mu rho omega times cdot pm le ge infty".split()
            ):
                raise ValueError
            tok = dict(
                zip(
                    "alpha beta gamma delta theta pi sigma lambda mu rho omega times cdot pm le ge infty".split(),
                    "αβγδθπσλμρω×·±≤≥∞",
                )
            )[tok[1:]]
        return [run(tok)]

    def expr(depth, group=False):
        nonlocal pos
        out = []
        while pos < len(tokens):
            if tokens[pos] == "}" and group:
                pos += 1
                if not out:
                    raise ValueError
                return out
            base = atom(depth)
            scripts = {}
            while pos < len(tokens) and tokens[pos] in ("_", "^"):
                op = tokens[pos]
                pos += 1
                if op in scripts:
                    raise ValueError
                scripts[op] = atom(depth + 1)
            if scripts:
                name = (
                    "sSubSup"
                    if len(scripts) == 2
                    else ("sSub" if "_" in scripts else "sSup")
                )
                base = [
                    elem(
                        name,
                        elem("e", *base),
                        *(
                            elem(k, *scripts[o])
                            for o, k in [("_", "sub"), ("^", "sup")]
                            if o in scripts
                        ),
                    )
                ]
            out.extend(base)
        if group:
            raise ValueError
        return out

    return elem("oMath", *expr(0))


def read_math(node):
    def inner(n):
        key = n.tag.split("}")[-1]
        parts = {x.tag.split("}")[-1]: x for x in n}

        def arg(k):
            return "{" + inner(parts[k]) + "}"

        if key == "t":
            return n.text or ""
        if key == "f":
            return r"\frac" + arg("num") + arg("den")
        if key == "rad":
            return (
                r"\sqrt"
                + (
                    "[" + inner(parts["deg"]) + "]"
                    if "deg" in parts and len(parts["deg"])
                    else ""
                )
                + arg("e")
            )
        if key in ("sSup", "sSub", "sSubSup"):
            return (
                inner(parts["e"])
                + ("_" + arg("sub") if "sub" in parts else "")
                + ("^" + arg("sup") if "sup" in parts else "")
            )
        return "".join(inner(x) for x in n)

    return inner(node)
