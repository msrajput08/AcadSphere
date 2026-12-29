"""Read-only course material contains only content shown to the class."""

import re

import nh3

from .accounts import require


def _attribute(tag, key, value):
    if key == "src":
        return (
            value
            if re.fullmatch(r"data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+", value)
            else None
        )
    if key == "href":
        return value if value.lower().startswith(("https://", "http://")) else None
    return value


def published_copy(body, *, review=False):
    # Also project older snapshots at read time. Layout, unused source records,
    # editing metadata and embedded graph data belong to the source document.
    html = body.get("html", "") if isinstance(body, dict) else ""
    require(isinstance(html, str), "Choose a saved academic document.")
    return {
        "html": nh3.clean(
            html,
            tags=set(
                "a b strong i em u s h1 h2 h3 h4 h5 h6 p ol ul li table thead tbody th tr td hr br pre code blockquote img span div sup sub".split()
            ),
            attributes={
                "img": {"src", "alt"},
                "a": {"href"},
                "th": {"rowspan", "colspan"},
                "td": {"rowspan", "colspan"},
                "span": (
                    {"data-latex", "data-academic", "data-target", "data-note"}
                    if review
                    else {"data-latex"}
                ),
                "div": {"data-latex"},
            },
            attribute_filter=_attribute,
            url_schemes={"https", "http", "data"},
        )
    }


def assignment_copy(owner, file_id, revision=None):
    source = owner.file_set.select_for_update().get(
        pk=file_id, kind="document", trash=False
    )
    if revision is not None:
        require(
            str(source.revision) == str(revision),
            "The source document changed. Reopen the assignment form to review the latest copy.",
        )
    copy = published_copy(source.body)
    require(copy["html"].strip(), "Choose a document with content.")
    return copy


def review_copy(body):
    """Give the marker the submitted work, without unrelated editor state.

    Keep the author's snapshot intact for private revision copies. Apply the
    same projection to legacy attempts and to single and batch reviews.
    """
    from html.parser import HTMLParser

    visible = published_copy(body, review=True)
    cited = set()

    class Citations(HTMLParser):
        def handle_starttag(self, tag, attrs):
            if tag == "span":
                data = dict(attrs)
                if data.get("data-academic") == "citation" and data.get("data-target"):
                    cited.add(data["data-target"])

    def text(value):
        return value if isinstance(value, str) else ""

    def array(value):
        return value if isinstance(value, list) else []

    def obj(value):
        return value if isinstance(value, dict) else {}

    def geometry(data, fields):
        return {
            key: value
            for key, value in obj(data).items()
            if key in fields and type(value) in (str, int, float)
        }

    visible["title"] = text(body.get("title"))
    layout = obj(body.get("layout"))
    visible["layout"] = geometry(layout, ("font", "size", "spacing", "margin", "paper"))
    visible["layout"]["sections"] = [
        geometry(section, ("top", "right", "bottom", "left", "paper"))
        for section in array(layout.get("sections"))[:200]
    ]
    visible["refs"] = []
    if not body.get("refs"):
        return visible
    reader = Citations()
    reader.feed(visible["html"])
    reader.close()
    for record in array(body.get("refs")):
        ref = obj(record)
        if text(ref.get("id")) not in cited:
            continue
        entry = {k: text(ref[k]) for k in ("id", "title", "DOI", "doi") if k in ref}
        entry["author"] = [
            {k: text(obj(person).get(k)) for k in ("family", "literal")}
            for person in array(ref.get("author"))
            if isinstance(person, dict)
        ]
        dates = array(obj(ref.get("issued")).get("date-parts"))
        if dates and array(dates[0]) and type(dates[0][0]) in (str, int):
            entry["issued"] = {"date-parts": [[dates[0][0]]]}
        visible["refs"].append(entry)
    return visible
