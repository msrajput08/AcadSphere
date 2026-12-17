"""Replicate verified encrypted backups to a private OCI Object Storage bucket.

No network writes without --apply. The host uses instance-principal authentication;
no API key or recovery identity is accepted. This is an additional copy, not an
independent disaster-recovery location. The bucket must have a single writer.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from datetime import datetime, timezone

import archive_check

MAX_BUCKET_BYTES = 8_000_000_000  # Conservative allowance below 10 GB.
MAX_ARCHIVE_BYTES = 1_000_000_000
SCOPE = re.compile(r"[a-zA-Z0-9_.-]{1,100}")
REGION = re.compile(r"[a-z]{2,5}-[a-z0-9-]+-[0-9]+")


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


class Bucket:
    def __init__(self, region, namespace, name):
        if not REGION.fullmatch(region) or not all(
            SCOPE.fullmatch(x) for x in (namespace, name)
        ):
            raise ValueError("invalid OCI destination")
        self.options = [
            "--auth", "instance_principal", "--region", region,
            "--namespace-name", namespace, "--bucket-name", name,
            "--output", "json",
        ]

    def call(self, group, action, *args):
        # No shell and no credentials in arguments or output.
        result = subprocess.run(
            ["oci", "os", group, action, *self.options, *args],
            capture_output=True, text=True, timeout=300, check=True,
        )
        return json.loads(result.stdout) if result.stdout.strip() else {}

    def inspect(self):
        data = self.call("bucket", "get")["data"]
        if (data.get("public-access-type") != "NoPublicAccess"
                or data.get("storage-tier") != "Standard"
                or data.get("versioning") != "Disabled"):
            raise ValueError("destination must be private, standard, unversioned")
        objects = self.call("object", "list", "--all", "--fields", "name,size")["data"]
        if type(objects) is not list or len(objects) > 5000:
            raise ValueError("unexpected object inventory")
        items = {}
        for item in objects:
            name, size = item["name"], item["size"]
            if type(name) is not str or type(size) is not int or size < 0 or name in items:
                raise ValueError("invalid object inventory")
            items[name] = size
        return items

    def verify(self, name, local):
        with tempfile.TemporaryDirectory(prefix="verified-oci-") as folder:
            downloaded = Path(folder) / "object"
            self.call("object", "get", "--name", name, "--file", str(downloaded))
            if (downloaded.stat().st_size != local.stat().st_size
                    or digest(downloaded) != digest(local)):
                raise ValueError("remote checksum mismatch")

    def put(self, name, local):
        self.call("object", "put", "--name", name, "--file", str(local),
                  "--no-overwrite", "--no-multipart", "--opc-checksum-algorithm", "SHA256")


def replicate(bucket, archive, apply=False, limit=MAX_BUCKET_BYTES):
    archive_check.inspect(archive)
    objects = bucket.inspect()
    if not archive_check.PATTERN.fullmatch(archive.name):
        raise ValueError("unexpected archive name")
    files = [(f"encrypted/{archive.name}/{name}", archive / name)
             for name in ("database.age", "SHA256SUMS")]
    if sum(p.stat().st_size for _, p in files) > MAX_ARCHIVE_BYTES:
        raise ValueError("archive exceeds per-transfer limit")
    missing = []
    for name, path in files:
        if name in objects:
            if objects[name] != path.stat().st_size:
                raise ValueError("remote object differs; refusing overwrite")
            if apply:
                bucket.verify(name, path)
        else:
            missing.append((name, path))
    size = sum(objects.values()) + sum(path.stat().st_size for _, path in missing)
    if size > limit:
        raise ValueError("backup bucket budget exceeded")
    if apply:
        for name, path in missing:
            bucket.put(name, path)
            bucket.verify(name, path)
    return {"existing": len(files) - len(missing), "uploads": len(missing),
            "projected_bucket_bytes": size, "applied": apply}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--apply", action="store_true")
    p.add_argument("--region", required=True)
    p.add_argument("--namespace", required=True)
    p.add_argument("--bucket", required=True)
    args = p.parse_args()
    root = Path(os.environ["BACKUP_DIR"])
    archive_check.owned(root, True)
    # Serialize with the encrypted backup writer on this host.
    with (root / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        archive_check.verify(root, datetime.now(timezone.utc))
        archive = max(x for x in root.iterdir() if archive_check.PATTERN.fullmatch(x.name))
        result = replicate(Bucket(args.region, args.namespace, args.bucket), archive, args.apply)
        print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        # CLI stderr may contain account IDs and paths. Do not expose it.
        print("OCI replication failed:", type(exc).__name__)
        raise SystemExit(1)
