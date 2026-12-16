"""Rebuild documentation from the same route and package inputs used in the build."""

from pathlib import Path
import os, json, csv
from importlib.metadata import distribution

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "siteconfig.settings")
from academy.registry import pages, public

metrics = {
    "/tools/chemical-equation-balancer/": (
        "chemical equation balancer",
        35000,
        9900,
        8100,
        47,
        "January",
        "July",
    ),
    "/tools/molar-mass-calculator/": (
        "molar mass calculator",
        8900,
        4400,
        480,
        26,
        "February",
        "August",
    ),
    "/tools/citation-generator/": (
        "citation generator",
        None,
        1000000,
        None,
        85,
        "May",
        "August",
    ),
}
tail = {
    "assignment-formatter": "format my assignment in Word with double spacing",
    "academic-report-maker": "write an academic report with equations and tables",
    "practical-journal": "practical journal observation table format",
    "lab-report": "lab report template with discussion and conclusion",
    "assignment-requirement-checker": "check assignment headings against a brief",
    "academic-rubric-calculator": "weighted rubric maker with score ranges",
    "projectile-motion": "projectile motion simulator with data table",
    "thin-lens-ray-diagram": "convex and concave lens ray diagram simulator",
    "atomic-structure": "electron shell configuration by atomic number",
    "chemical-bonding": "compare covalent and metallic bonding diagrams",
    "molecular-geometry": "VSEPR lone pairs and bond angles",
    "dc-circuit-builder": "Wheatstone bridge current and node voltage calculator",
    "gravitational-field": "gravitational field strength at altitude calculator",
    "binomial-distribution": "binomial calculator for exact and cumulative probabilities",
    "ohms-law": "voltage current resistance calculator with graph",
    "citation-generator": "IEEE citation generator from BibTeX",
    "scientific-graph-maker": "plot two column CSV data for lab report",
    "question-paper": "editable question paper format for teachers",
    "pricing": "academic tools subscription pricing",
    "engineering-project-report": "engineering final year project report format",
    "teachers": "class assignment submission and rubric software",
}
entries = []
for slug, p in pages.items():
    if not public(slug):
        continue
    name = slug.strip("/").split("/")[-1]
    title = p["title"]
    keyword, world, us, india, kd, peak, low = metrics.get(
        slug, (title.lower(), None, None, None, None, None, None)
    )
    kind = p["type"]
    intent = (
        "commercial"
        if name in ("teachers", "institutions", "pricing", "features")
        else (
            "use tool"
            if p["group"]
            else "navigational" if kind in ("contact", "status") else "informational"
        )
    )
    entries.append(
        {
            "slug": slug,
            "title": title + " | StudyQuire",
            "h1": title,
            "description": p["desc"],
            "keyword": keyword,
            "secondary": tail.get(name),
            "group": p["group"] or kind,
            "intent": intent,
            "world_estimate": world,
            "us_estimate": us,
            "india_estimate": india,
            "us_difficulty": kd,
            "us_peak": peak,
            "us_low": low,
            "source": (
                "https://www.kwstrends.com/keywords/us/" + keyword.replace(" ", "-")
                if kd
                else None
            ),
        }
    )
result = dict(
    researchDate="2026-12-14",
    additionalQueries=[
        dict(
            path="/tools/citation-generator/",
            keyword="IEEE citation generator",
            world_estimate=30000,
            us_estimate=22000,
            india_estimate=390,
            canada_estimate=3600,
            us_difficulty=34,
            us_peak="March",
            us_low="August",
            source="https://www.kwstrends.com/keywords/us/ieee-citation-generator",
        )
    ],
    brand="StudyQuire",
    status="evaluation only, public clearance pending",
    indexing="off by default",
    metrics="Third-party estimates. Null means unavailable.",
    modules={
        "Academic Studio": "Academic Report Maker and academic templates",
        "ConceptLab": "Interactive simulations",
        "AssignmentReady": "Assignment Requirement Checker and Academic Rubric Builder",
    },
    pages=entries,
)
Path("docs/seo-registry.json").write_text(
    json.dumps(result, indent=2, ensure_ascii=False) + "\n"
)
with open("docs/page-map.csv", "w") as f:
    w = csv.DictWriter(f, fieldnames=list(entries[0]), lineterminator="\n")
    w.writeheader()
    w.writerows(entries)
with open("docs/dependencies.csv", "w") as f:
    w = csv.writer(f, lineterminator="\n")
    w.writerow(
        [
            "ecosystem",
            "package",
            "version",
            "license metadata, verify before distribution",
        ]
    )
    for x in Path("requirements.txt").read_text().strip().splitlines():
        d = distribution(x.split("==")[0])
        md = d.metadata
        license = (
            md.get("License-Expression")
            or md.get("License")
            or next(
                (
                    k.split(" :: ")[-1]
                    for k in md.get_all("Classifier", [])
                    if k.startswith("License ::") and "Approved ::" in k
                ),
                "Review upstream license",
            )
        )
        w.writerow(["pip", d.name, d.version, license.splitlines()[0]])
    for name, x in json.loads(Path("package-lock.json").read_text())[
        "packages"
    ].items():
        if name:
            w.writerow(
                [
                    "npm",
                    name.split("node_modules/")[-1],
                    x["version"],
                    x.get("license", "Review upstream license"),
                ]
            )
    for f in sorted(Path("web/styles").glob("*.csl")):
        w.writerow(["CSL", f.name, "upstream snapshot", "CC BY-SA 3.0"])
print(len(entries), "mapped public URLs")
