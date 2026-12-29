"""Validate the same assignment limits for saved drafts and publication."""

import math
import re
import unicodedata

from .accounts import require


def validate_limits(rules):
    def number(key, low, high, step=None):
        raw = rules.get(key, "")
        if raw == "":
            return None
        require(
            type(raw) in (str, int, float)
            and re.fullmatch(r"[0-9]{1,9}(?:\.[0-9]{1,6})?", str(raw)),
            f"Check the value of {key}.",
        )
        value = float(raw)
        require(
            math.isfinite(value)
            and low <= value <= high
            and (step is None or math.isclose(value / step, round(value / step))),
            f"Check the allowed range and step for {key}.",
        )
        return value

    low = number("min", 0, 999999999, 1)
    high = number("max", 0, 999999999, 1)
    require(low is None or high is None or low <= high, "Check the word count range.")
    number("questions", 0, 100, 1)
    for key in ("tables", "figures"):
        number(key, 0, 999999999, 1)
    for key in ("margin", "rightMargin", "topMargin", "bottomMargin"):
        number(key, 0, 999999999, 0.01)
    number("size", 1, 120, 0.5)
    number("spacing", 0.5, 5, 0.01)
    require(
        rules.get("format", "Any") in ("Any", "docx", "pdf", "txt", "md"),
        "Choose a supported file format.",
    )
    for key, limit in (
        ("sectionLimits", 6000),
        ("font", 60),
        ("diagramLabels", 3629),
        ("headings", 20000),
    ):
        raw = rules.get(key, "")
        require(isinstance(raw, str) and len(raw) <= limit, f"Check {key}.")
    headings = set()
    for row in rules.get("sectionLimits", "").split("\n"):
        if not row.strip():
            continue
        values = [part.strip() for part in row.split("|")]
        require(
            len(values) == 3
            and 0 < len(values[0]) <= 100
            and all(re.fullmatch(r"[0-9]{1,6}", value) for value in values[1:])
            and int(values[1]) <= int(values[2]),
            "Enter each section as Heading | minimum | maximum.",
        )
        key = " ".join(unicodedata.normalize("NFKC", values[0]).lower().split())
        require(
            key not in headings and len(headings) < 40,
            "Use at most 40 distinct section headings.",
        )
        headings.add(key)
