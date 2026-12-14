"""Local review gates. Keep the approved inventory and legal exceptions explicit."""

from pathlib import Path
import csv, hashlib, subprocess, re
from xml.etree import ElementTree as ET
from collections import Counter

root = Path(__file__).resolve().parent.parent
with (root / "docs/dependencies.csv").open() as f:
    rows = list(csv.reader(f))[1:]
for eco, name, version, term in rows:
    if not term or term == "Review upstream license":
        raise ValueError(f"Missing license for {name}")
    if re.search("GPL|CPAL|NonCommercial|SSPL|BUSL", term, re.I) and (
        eco,
        name,
        version,
    ) not in {
        ("pip", "psycopg", "3.3.10"),
        ("pip", "psycopg-binary", "3.3.10"),
        ("npm", "citeproc", "2.5.0"),
    }:
        raise ValueError(f"Review obligations before adding {name}")
for item in sorted((root / "web/styles").glob("*.csl")):
    rights = ET.parse(item).find(".//{*}rights")
    assert rights is not None and rights.get("license", "").endswith("/by-sa/3.0/")
for row in (root / "docs/notices.sha256").read_text().splitlines():
    digest, path = row.split("  ")
    assert hashlib.sha256((root / path).read_bytes()).hexdigest() == digest, path
patterns = [
    rb"-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----",
    rb"gh[pousr]_[a-zA-Z0-9]{32,}",
    rb"pdl_(?:sdbx|live)_apikey_[a-zA-Z0-9_]{16,}",
    rb"AKIA[A-Z0-9]{16}",
    rb"github_pat_[A-Za-z0-9_]{40,}",
]
for path in (
    subprocess.check_output(["git", "ls-files", "-z"], cwd=root)
    .decode()
    .strip("\0")
    .split("\0")
):
    data = (root / path).read_bytes()
    if any(re.search(pattern, data) for pattern in patterns):
        raise ValueError("Review potential secret in " + path)
print(
    "Inventory, notice integrity and tracked credential patterns passed",
    dict(Counter(row[0] for row in rows)),
)
