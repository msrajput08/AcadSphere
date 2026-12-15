"""Render synthetic OOXML exports with a separate office suite after browser tests."""

from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import run
from PIL import Image
import os, shutil, sys, json
from zipfile import ZipFile

root = Path(os.environ.get("QA_DIR", "qa-output")).resolve()
# The independent renderer must place the two halves on different
# physical pages. Checking the XML order alone cannot establish this.
study = {
    "format": "docx",
    "title": "Instrument calibration",
    "layout": {
        "header": "Metrology · {section}",
        "footer": "Page {page} of {pages}",
        "margin": 25,
        "font": "Times New Roman",
    },
    "html": """<h1>Instrument calibration</h1><p>Record the displacement after zeroing the gauge.</p>
    <table><tr><th>Instrument</th><th>Displacement</th></tr>
    <tr><td rowspan="2"><p><strong>Gauge A</strong><span data-academic="footnote" data-note="Reference reading&#10;  Ambient conditions&#10;    Temperature 20 C">1</span></p></td><td>1.41 mm</td></tr>
    <tr><td>1.43 mm</td></tr></table>
    <p>End of observations<span data-academic="section">Section break</span>Start of analysis</p>
    <h2>Measurement uncertainty</h2><p>The mean displacement was 1.42 mm.</p>
    <ol><li>Compare the readings<ul><li>Check the zero offset</li></ul></li><li>Record the estimate</li></ol>""",
}
worker = run(
    [
        os.getenv("DJANGO_PYTHON", sys.executable),
        "-c",
        "from academy.convert_service import local; import sys; sys.stdout.buffer.write(local('export',sys.stdin.buffer.read()))",
    ],
    input=json.dumps(study).encode(),
    capture_output=True,
    check=True,
    timeout=25,
)
(root / "calibration.docx").write_bytes(worker.stdout)
inputs = {
    "lab-report.docx": ("40.775", "Results", "Discussion", "Conclusion"),
    "annotations.docx": (
        "Updated Methods",
        "Instrument tolerance",
        "Second page",
        "Review the <footnote> & method",
    ),
    "coursework.pptx": (
        "Projectile motion",
        "40.775",
        "Model limitations",
        "Air resistance",
    ),
    "calibration.docx": (
        "Gauge A",
        "1.41 mm",
        "1.43 mm",
        "Ambient conditions",
        "Temperature 20 C",
        "1.42 mm",
        "Record the estimate",
    ),
}
# Run on the synthetic output of tests/browser.py and tests/authoring.py.
# Never pass arbitrary third-party documents to a desktop suite on the host.
with TemporaryDirectory() as t:
    stage = Path(t)
    for index, (source, values) in enumerate(inputs.items()):
        path = root / source
        label = ("lab", "annotations", "slides", "calibration")[index]
        staged = stage / (label + path.suffix)
        shutil.copy(path, staged)
        with ZipFile(staged) as z:
            assert all(
                b'TargetMode="External"' not in z.read(n)
                for n in z.namelist()
                if n.endswith(".rels")
            ), source
        run(
            [
                "soffice",
                "-env:UserInstallation=" + (stage / "profile").as_uri(),
                "--headless",
                "--convert-to",
                "pdf",
                "--outdir",
                str(stage),
                str(staged),
            ],
            check=True,
            timeout=65,
        )
        pdf = staged.with_suffix(".pdf")
        pages = run(
            ["pdftotext", str(pdf), "-"], capture_output=True, text=True, check=True
        ).stdout
        assert len([p for p in pages.split("\f") if p.strip()]) == 2, (
            source,
            pages[:160],
        )
        if source == "calibration.docx":
            first, second = [
                " ".join(p.split()) for p in pages.split("\f") if p.strip()
            ]
            assert (
                "End of observations" in first and "Start of analysis" not in first
            ), first
            assert "Temperature 20 C" in first and "Reference reading" in first, first
            assert (
                "Start of analysis" in second
                and second.count("Check the zero offset") == 1
            ), second
            assert "Metrology · 1" in first and "Metrology · 2" in second, (
                first,
                second,
            )
            assert "Page 1 of 2" in first and "Page 2 of 2" in second, (first, second)
        for token in values:
            assert token in " ".join(pages.split()), (source, token)
        run(
            ["pdftoppm", "-scale-to", "900", "-png", str(pdf), str(stage / label)],
            check=True,
            timeout=45,
        )
        for page in (1, 2):
            im = Image.open(stage / f"{label}-{page}.png").convert("RGB")
            assert im.convert("L").getextrema()[0] < 150
            im.save(root / f"office-{label}-{page}.webp", quality=90)
        print("PASS office rendering", source, "two pages and expected text")
