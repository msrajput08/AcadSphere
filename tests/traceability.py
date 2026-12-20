"""Guard the review against dropped requirements, stale links and broken evidence."""

import csv, json, re, hashlib
from collections import Counter
from pathlib import Path

docs = Path("docs")
summary = (docs / "acceptance.md").read_text()
counts = Counter()
criteria = []
expected = [
    14,
    16,
    18,
    123,
    119,
    65,
    25,
    21,
    14,
    20,
    24,
    25,
    14,
    54,
    38,
    29,
    19,
    34,
    16,
    37,
    23,
    22,
    22,
    22,
    28,
    61,
    141,
]
for n, count in enumerate(expected, 1):
    path = docs / "acceptance" / f"{n:02}.md"
    assert f"(acceptance/{n:02}.md) | {count} |" in summary, path
    rows = [s for s in path.read_text().splitlines() if re.match(r"\| \d", s)]
    assert len(rows) == count, path
    for i, line in enumerate(rows, 1):
        fields = [s.strip() for s in line.strip("|").split("|")]
        assert len(fields) == 7 and all(fields), line
        dependency = fields.pop()
        if fields[2] == "External":
            assert dependency != "None for local verification", line
        assert len(fields) == 6 and all(fields), line
        key, requirement, status, source, evidence, limits = fields
        assert key == f"{n:02}.{i:03}", line
        assert status in {
            "Partial",
            "Tested",
            "Implemented",
            "External",
            "Documented",
            "Alternative",
            "Open",
        }, line
        criteria.append(key + " " + requirement)
        counts[status] += 1
        for ref in re.findall(
            r"(?:academy|siteconfig|tests|web|public|docs|static|templates|\.github)/[\w./-]+\.(?:html|css|mjs|js|py|json|md|csv|sh|yml)\b",
            source + " " + evidence,
        ):
            assert Path(ref).is_file(), (key, ref)
# Lock ordered IDs and original wording to the 5c065a8 review independently of status.
assert (
    hashlib.sha256("\n".join(criteria).encode()).hexdigest()
    == "b1537a56e3421005a3ffbd394de422d46b98a30d4ba3f52eeb5378fb7bf55f15"
)
# Historical numbers cannot satisfy assertions about the current release.
current = [line for line in summary.splitlines() if "· current evidence**" in line]
assert len(current) == 1, "Keep one dated current evidence paragraph"
assert "259 tested, 205 implemented, 481 partial" in next(
    line for line in summary.splitlines() if line.startswith("At [78ce538]")
)
for status, total in counts.items():
    label = "technology alternatives" if status == "Alternative" else status.lower()
    assert re.search(rf"(?<!\d){total} {label}\b", current[0]), (status, total)
for path in [
    *docs.glob("*.md"),
    *(docs / "acceptance").glob("*.md"),
    Path("README.md"),
]:
    for link in re.findall(r"\]\(([^)\s]+)\)", path.read_text()):
        if not link.startswith(("http", "mailto:", "#")):
            assert (path.parent / link.split("#")[0]).exists(), (path, link)
for image in re.findall(r'<img src="([^"]+)"', (docs / "pitch.html").read_text()):
    assert (docs / image).is_file(), image
registry = json.loads((docs / "seo-registry.json").read_text())
with (docs / "page-map.csv").open() as f:
    urls = list(csv.DictReader(f))
assert len(urls) == len({x["slug"] for x in urls}) == len(registry["pages"])
assert all(
    q["path"] in {x["slug"] for x in urls} for q in registry["additionalQueries"]
)
audit = json.loads((docs / "browser-audit.json").read_text())
assert not audit["errors"]
assert all(x["overflow"] == 0 and not x.get("axe") for x in audit["checks"])
latest = json.loads((docs / "browser-classroom.json").read_text())
assert not latest["errors"]
assert len(latest["checks"]) == 174
assert sum("axe" in x for x in latest["checks"]) == 116
assert sum("themeRoundTripChange" in x for x in latest["checks"]) == 33
assert all(
    x["overflow"] == 0 and not x.get("axe") and x.get("themeRoundTripChange", 0) < 0.02
    for x in latest["checks"]
)
samples = json.loads((docs / "mobile-classroom.json").read_text())["samples"]
assert len(samples) == 3 and all(x["lcp"] > 0 and x["events"] for x in samples)
print("Traceability and evidence links passed", counts, len(urls), "candidate URLs")

expanded = json.loads((docs / "browser-dec15.json").read_text())
assert not expanded["errors"]
views = expanded["checks"]
assert len(views) == 198 and {v["width"] for v in views} == {390, 768, 1366}
assert (
    sum("axe" in v for v in views) == 132
    and sum("themeRoundTripChange" in v for v in views) == 33
)
assert all(
    v["overflow"] == 0 and not v.get("axe") and v.get("themeRoundTripChange", 0) < 0.02
    for v in views
)
mobile = json.loads((docs / "mobile-dec15.json").read_text())
assert len(mobile["samples"]) == 3 and all(
    v["lcp"] > 0 and v["events"] for v in mobile["samples"]
)

# Keep slower repeats alongside the profiled run. The lab envelope is descriptive.
runs = []
for tag in ("dec15", "repeat", "palette", "search", "variance", "events"):
    series = json.loads((docs / f"mobile-{tag}.json").read_text())["samples"]
    assert len(series) == 3
    runs.extend(series)
assert (min(v["lcp"] for v in runs), max(v["lcp"] for v in runs)) == (1112, 1724)
assert max(max(v["events"]) for v in runs) == 392
assert max(v["cls"] for v in runs) < 0.002
for v in runs[-3:]:
    assert [entry["duration"] for entry in v["timings"]] == v["events"]

current = json.loads((docs / "browser-dec16.json").read_text())
views = current["checks"]
assert len(views) == 210 and not current["errors"]
assert len({(v["path"], v["width"], v["theme"]) for v in views}) == len(views)
assert sum("axe" in v for v in views) == 140
assert sum("themeRoundTripChange" in v for v in views) == 39
assert all(
    v["overflow"] == 0 and not v.get("axe") and v.get("themeRoundTripChange", 0) < 0.02
    for v in views
)
for group, count in (("simulation", 87), ("template", 19)):
    rows = json.loads((docs / (group + "-exports.json")).read_text())
    expected_paths = {
        x["slug"]
        for x in urls
        if x["slug"].startswith("/" + group + "s/") and x["slug"].count("/") > 2
    }
    assert {r[0] for r in rows} == expected_paths and len(rows) == count
    assert all(all(n > 0 for n in r[2:]) for r in rows)
    if group == "simulation":
        assert sum(r[2] for r in rows) == 7195
        assert all(r[1].startswith("Simulated") for r in rows)

measurement = json.loads((docs / "performance-dec16.json").read_text())
assert (
    measurement["paragraphs"] == 360
    and measurement["files"] == 24
    and measurement["storage_delta"] > 0
)
from statistics import median

for key, n in (("file_list_ms", 30), ("bridge_redraw_ms", 25), ("editor_input_ms", 25)):
    assert len(measurement[key]) == n and min(measurement[key]) > 0
    assert median(measurement[key]) == measurement[key + "_median"]
assert len(measurement["docx"]) == 3 and all(
    t["wall_ms"] > 0 and t["cpu_ms"] > 0 and t["rss_kib"] > 0
    for t in measurement["docx"]
)
