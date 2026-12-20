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


def published_copy(body):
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
                "span": {"data-latex"},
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
