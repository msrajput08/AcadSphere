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
    # Word repeats only the leading contiguous rows explicitly marked tblHeader.
    # A visually bold first row is not evidence of a semantic header.
    leading_headers = True
    for y, row in enumerate(rows):
        if slides:
            header = y == 0 and bool(table.first_row)
        else:
            from docx.oxml.ns import qn
            prop = row._tr.find("w:trPr/w:tblHeader", row._tr.nsmap)
            marked = prop is not None and prop.get(qn("w:val"), "1").lower() not in ("0", "false", "off")
            leading_headers = leading_headers and marked
            header = leading_headers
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
            tag = "th" if header else "td"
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


def table_grid(obj, rich=False, allow_nested=False):
    # Only rows owned by this table. A child table is not part of its
    # parent's grid, even when it contains its own header or merged cells.
    rows = []
    for child in obj.children:
        if child.name == "tr":
            rows.append(child)
        elif child.name in ("thead", "tbody", "tfoot"):
            rows.extend(child.find_all("tr", recursive=False))
    if (obj.find("table") and not (rich or allow_nested)) or not 1 <= len(rows) <= 500:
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
            # A research bundle extracts nested grids separately. Do not
            # duplicate descendant cell text in the containing cell.
            if allow_nested and cell.find("table"):
                from copy import deepcopy

                cell = deepcopy(cell)
                for inner in cell.find_all("table", recursive=True):
                    if inner.parent is not None:
                        inner.decompose()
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


_MATH_FUNCTIONS = frozenset(("sin","cos","tan","arcsin","arccos","arctan","sinh","cosh","tanh","log","ln","exp","min","max"))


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
    tokens = re.findall(r"\\\\|\\[a-zA-Z]+|.", latex, flags=re.S)
    pos = 0

    matrix_fences = {"matrix": None, "pmatrix": ("(", ")"), "bmatrix": ("[", "]"),
                     "vmatrix": ("|", "|"), "Vmatrix": ("‖", "‖")}
    nary_chars = {r"\sum": "∑", r"\prod": "∏", r"\int": "∫", r"\iint": "∬",
                  r"\oint": "∮", r"\bigcup": "⋃", r"\bigcap": "⋂"}
    accents = {r"\hat": "\u0302", r"\tilde": "\u0303", r"\vec": "\u20d7",
               r"\dot": "\u0307", r"\ddot": "\u0308"}

    def prop(name, value):
        node = elem(name)
        node.set(qn("m:val"), value)
        return node

    def skip_space():
        nonlocal pos
        while pos < len(tokens) and tokens[pos].isspace():
            pos += 1

    def environment():
        nonlocal pos
        if tokens[pos : pos + 1] != ["{"]:
            raise ValueError
        pos += 1
        start = pos
        while pos < len(tokens) and tokens[pos] != "}":
            pos += 1
            if pos - start > 12:
                raise ValueError
        name = "".join(tokens[start:pos])
        if pos >= len(tokens) or name not in matrix_fences:
            raise ValueError
        pos += 1
        return name

    def matrix(depth):
        nonlocal pos
        name = environment()
        rows, row = [], []
        while True:
            skip_space()
            cell = expr(depth + 1, stops={"&", r"\\", r"\end"})
            if not cell or pos >= len(tokens):
                raise ValueError
            row.append(elem("e", *cell))
            if len(row) > 12:
                raise ValueError
            stop = tokens[pos]
            pos += 1
            if stop == "&":
                continue
            if rows and len(rows[0]) != len(row):
                raise ValueError
            rows.append(row)
            if len(rows) > 12:
                raise ValueError
            row = []
            if stop == r"\end":
                if environment() != name:
                    raise ValueError
                break
        columns = elem("mcs", elem("mc", elem("mcPr",
                       prop("count", str(len(rows[0]))), prop("mcJc", "center"))))
        node = elem("m", elem("mPr", columns), *(elem("mr", *r) for r in rows))
        fences = matrix_fences[name]
        if fences:
            node = elem("d", elem("dPr", prop("begChr", fences[0]),
                                  prop("endChr", fences[1])), elem("e", node))
        return [node]

    def nary(tok, depth):
        nonlocal pos
        scripts = {}
        skip_space()
        while pos < len(tokens) and tokens[pos] in ("_", "^"):
            op = tokens[pos]
            pos += 1
            skip_space()
            if op in scripts:
                raise ValueError
            scripts[op] = atom(depth + 1)
            skip_space()
        # A braced operand makes the extent of the operator unambiguous.
        if tokens[pos : pos + 1] != ["{"]:
            raise ValueError
        operand = atom(depth + 1)
        return [elem("nary",
                     elem("naryPr", prop("chr", nary_chars[tok]),
                          prop("limLoc", "subSup" if tok in (r"\int", r"\iint", r"\oint") else "undOvr"),
                          prop("subHide", "0" if "_" in scripts else "1"),
                          prop("supHide", "0" if "^" in scripts else "1")),
                     elem("sub", *scripts.get("_", [])),
                     elem("sup", *scripts.get("^", [])), elem("e", *operand))]

    def atom(depth):
        nonlocal pos
        if depth > 24 or pos >= len(tokens):
            raise ValueError
        tok = tokens[pos]
        pos += 1
        if tok == "{":
            return expr(depth + 1, "}")
        if tok in ("^", "_", "}", "&", "$", "\\"):
            raise ValueError
        if tok == r"\begin":
            return matrix(depth + 1)
        if tok.startswith("\\") and tok[1:] in _MATH_FUNCTIONS:
            # Only consume an explicitly grouped operand. Do not guess which
            # following tokens belong to the function or a superscript.
            if tokens[pos : pos + 1] != ["{"]:
                raise ValueError
            name = run(tok[1:])
            name.insert(0, elem("rPr", prop("sty", "p")))
            return [elem("func", elem("fName", name), elem("e", *atom(depth + 1)))]
        if tok in nary_chars:
            return nary(tok, depth + 1)
        if tok in accents:
            return [elem("acc", elem("accPr", prop("chr", accents[tok])),
                         elem("e", *atom(depth + 1)))]
        if tok in (r"\overline", r"\underline"):
            return [elem("bar", elem("barPr", prop("pos", "top" if tok == r"\overline" else "bot")),
                         elem("e", *atom(depth + 1)))]
        if tok == r"\frac":
            return [
                elem("f", elem("num", *atom(depth + 1)), elem("den", *atom(depth + 1)))
            ]
        if tok == r"\sqrt":
            degree = []
            if tokens[pos : pos + 1] == ["["]:
                pos += 1
                degree = expr(depth + 1, "]")
            hide = elem("degHide")
            hide.set(qn("m:val"), "0" if degree else "1")
            return [
                elem(
                    "rad",
                    elem("radPr", hide),
                    elem("deg", *degree),
                    elem("e", *atom(depth + 1)),
                )
            ]
        if tok.startswith("\\"):
            symbols = dict(
                zip(
                    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega times cdot pm le ge infty neq approx div partial nabla in notin subset subseteq cup cap rightarrow leftarrow to degree".split(),
                    "αβγδεζηθικλμνξοπρστυϕχψωΓΔΘΛΞΠΣΥΦΨΩ×·±≤≥∞≠≈÷∂∇∈∉⊂⊆∪∩→←→°",
                    strict=True,
                )
            )
            if tok[1:] not in symbols:
                raise ValueError
            tok = symbols[tok[1:]]
        return [run(tok)]

    def expr(depth, group=None, stops=None):
        nonlocal pos
        out = []
        while pos < len(tokens):
            if stops and tokens[pos] in stops:
                return out
            if tokens[pos] == group:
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
        if group or stops:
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
        def setting(container, name, fallback=""):
            parent = parts.get(container)
            if parent is not None:
                child = parent.find(OMML + name)
                if child is not None:
                    return child.get(OMML + "val", fallback)
            return fallback

        def matrix_code(matrix, name):
            rows = [
                "&".join(inner(cell) for cell in row if cell.tag == OMML + "e")
                for row in matrix if row.tag == OMML + "mr"
            ]
            return r"\begin{" + name + "}" + r"\\".join(rows) + r"\end{" + name + "}"

        if key == "m":
            return matrix_code(n, "matrix")
        if key == "d":
            begin = setting("dPr", "begChr", "(")
            end = setting("dPr", "endChr", ")")
            name = {("(", ")"): "pmatrix", ("[", "]"): "bmatrix",
                    ("|", "|"): "vmatrix", ("‖", "‖"): "Vmatrix"}.get((begin, end))
            body = parts.get("e")
            if name and body is not None and len(body) == 1 and body[0].tag == OMML + "m":
                return matrix_code(body[0], name)
            return begin + (inner(body) if body is not None else "") + end
        if key == "nary" and "e" in parts:
            symbol = setting("naryPr", "chr", "∫")
            command = {"∑": r"\sum", "∏": r"\prod", "∫": r"\int", "∬": r"\iint",
                       "∮": r"\oint", "⋃": r"\bigcup", "⋂": r"\bigcap"}.get(symbol, symbol)
            for tag, op, hidden in (("sub", "_", "subHide"), ("sup", "^", "supHide")):
                if tag in parts and len(parts[tag]) and setting("naryPr", hidden) not in ("1", "true", "on"):
                    command += op + arg(tag)
            return command + arg("e")
        if key == "func" and "fName" in parts and "e" in parts:
            name = inner(parts["fName"])
            if name in _MATH_FUNCTIONS:
                return "\\" + name + arg("e")
        if key == "acc" and "e" in parts:
            command = {"\u0302": r"\hat", "\u0303": r"\tilde", "\u20d7": r"\vec",
                       "\u0307": r"\dot", "\u0308": r"\ddot"}.get(setting("accPr", "chr", "\u0302"))
            if command:
                return command + arg("e")
        if key == "bar" and "e" in parts:
            return (r"\underline" if setting("barPr", "pos", "top") == "bot" else r"\overline") + arg("e")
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
            base = inner(parts["e"])
            # Keep scripts attached to the complete base, e.g. {xy}^{2}.
            if len(base) > 1 and not (
                base.startswith((r"\frac{", r"\sqrt")) and len(parts["e"]) == 1
            ):
                base = "{" + base + "}"
            return (
                base
                + ("_" + arg("sub") if "sub" in parts else "")
                + ("^" + arg("sup") if "sup" in parts else "")
            )
        return "".join(inner(x) for x in n)

    return inner(node)


# DrawingML extension for native Office math, MS-ODRAWXML section 3.5.
A14 = "{http://schemas.microsoft.com/office/drawing/2010/main}"
MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"
OMML = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
DRAW = "{http://schemas.openxmlformats.org/drawingml/2006/main}"


def presentation_math(shape, equations):
    """Retain the complete text shape for readers without DrawingML math."""
    from lxml import etree
    from copy import deepcopy

    if not equations:
        return
    xml = shape._element
    fallback = deepcopy(xml)
    for run, expression in equations:
        wrapper = etree.Element(A14 + "m", nsmap={"a14": A14[1:-1], "m": OMML[1:-1]})
        for entry in expression.iter(OMML + "r"):
            style = etree.Element(DRAW + "rPr")
            etree.SubElement(style, DRAW + "latin", typeface="Cambria Math")
            entry.insert(0, style)
        etree.SubElement(wrapper, OMML + "oMathPara").append(expression)
        run.getparent().replace(run, wrapper)
    alt = etree.Element(MC + "AlternateContent", nsmap={"mc": MC[1:-1]})
    choice = etree.SubElement(
        alt, MC + "Choice", Requires="a14", nsmap={"a14": A14[1:-1]}
    )
    xml.getparent().replace(xml, alt)
    choice.append(xml)
    etree.SubElement(alt, MC + "Fallback").append(fallback)


def resolve_slide_choices(slide):
    """Select one rendering only. Never treat a compatibility copy as new content."""
    for alt in reversed(list(slide._element.iter(MC + "AlternateContent"))):
        branch = next(
            (
                choice
                for choice in alt.findall(MC + "Choice")
                if any(True for _ in choice.iter(A14 + "m"))
            ),
            None,
        )
        if branch is None:
            branch = alt.find(MC + "Fallback")
        if branch is None:
            continue
        for item in list(branch):
            alt.addprevious(item)
        alt.getparent().remove(alt)

