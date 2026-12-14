"""Render synthetic OOXML exports with a separate office suite after browser tests."""

from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import run
from PIL import Image
import os, shutil
from zipfile import ZipFile

root = Path(os.environ.get("QA_DIR", "qa-output")).resolve()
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
}
# Run on the synthetic output of tests/browser.py and tests/authoring.py.
# Never pass arbitrary third-party documents to a desktop suite on the host.
with TemporaryDirectory() as t:
    stage = Path(t)
    for index, (source, values) in enumerate(inputs.items()):
        path = root / source
        label = ("lab", "annotations", "slides")[index]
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
