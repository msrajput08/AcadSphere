"""Host-side backup verification. Reads encrypted bytes only, never recovery keys."""

import argparse
import hashlib
import os
from pathlib import Path
import re
import stat
import sys
from datetime import datetime, timezone, timedelta

PATTERN = re.compile(r"study-(\d{8}T\d{6}Z)")


def owned(path, directory=False):
    st = path.lstat()
    if st.st_uid != os.geteuid() or stat.S_IMODE(st.st_mode) != (
        0o700 if directory else 0o600
    ):
        raise ValueError("archive ownership or mode")
    if not (
        stat.S_ISDIR(st.st_mode)
        if directory
        else stat.S_ISREG(st.st_mode) and st.st_nlink == 1
    ):
        raise ValueError("unexpected entry type")


def inspect(folder):
    owned(folder, True)
    if {p.name for p in folder.iterdir()} != {"SHA256SUMS", "database.age"}:
        raise ValueError("unexpected archive contents")
    digest, data = folder / "SHA256SUMS", folder / "database.age"
    owned(digest)
    owned(data)
    # Never trust filenames in the checksum manifest.
    if digest.stat().st_size != 79:
        raise ValueError("invalid manifest")
    with data.open("rb") as handle:
        if handle.readline(32) != b"age-encryption.org/v1\n":
            raise ValueError("unknown archive format")
        handle.seek(0)
        checksum = hashlib.file_digest(handle, "sha256").hexdigest()
    if digest.read_bytes() != f"{checksum}  database.age\n".encode():
        raise ValueError("archive checksum mismatch")


def verify(root, now, hours=26, all_archives=False, timestamp=False):
    owned(root, True)
    if not 1 <= hours <= 168:
        raise ValueError("invalid maximum age")
    archives = sorted(
        (x for x in root.iterdir() if PATTERN.fullmatch(x.name)), reverse=True
    )
    if not archives:
        raise ValueError("no completed archive")
    created = datetime.strptime(archives[0].name, "study-%Y%m%dT%H%M%SZ").replace(
        tzinfo=timezone.utc
    )
    if not timedelta(0) <= now - created <= timedelta(hours=hours):
        raise ValueError("archive stale or clock invalid")
    for path in archives if all_archives else archives[:1]:
        inspect(path)
    if timestamp:
        return created.strftime("%Y%m%dT%H%M%SZ")
    return len(archives) if all_archives else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--all", action="store_true", help="also check older archives")
    parser.add_argument("--hours", type=int, default=26)
    parser.add_argument("--timestamp", action="store_true")
    args = parser.parse_args()
    try:
        count = verify(
            Path(os.environ["BACKUP_DIR"]),
            datetime.now(timezone.utc),
            args.hours,
            args.all,
            args.timestamp,
        )
    except (KeyError, OSError, ValueError) as exc:
        # OSError may include private filenames. Only expose fixed reason classes.
        print(
            "Backup check failed:",
            (
                str(exc)
                if type(exc) is ValueError and len(str(exc)) < 40
                else type(exc).__name__
            ),
            file=sys.stderr,
        )
        sys.exit(1)
    print(count if args.timestamp else f"Backup freshness and encrypted checksums passed {count}")
