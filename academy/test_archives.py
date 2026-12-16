import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory
from datetime import datetime, timezone, timedelta
from unittest import TestCase
from ops.archive_check import verify


class ArchiveHealth(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.now = datetime(2026, 12, 16, 1, 30, tzinfo=timezone.utc)

    def archive(self, hours=0):
        path = self.root / (self.now - timedelta(hours=hours)).strftime(
            "study-%Y%m%dT%H%M%SZ"
        )
        path.mkdir(0o700)
        data, digest = path / "database.age", path / "SHA256SUMS"
        data.write_bytes(b"age-encryption.org/v1\nfixture")
        digest.write_text(
            hashlib.sha256(data.read_bytes()).hexdigest() + "  database.age\n"
        )
        for p in (data, digest):
            p.chmod(0o600)
        return data

    def test_age_staging_and_corruption(self):
        (self.root / ".stage.pending").mkdir()
        with self.assertRaises(ValueError):
            verify(self.root, self.now)
        older = self.archive(27)
        with self.assertRaises(ValueError):
            verify(self.root, self.now)
        current = self.archive()
        self.assertEqual(verify(self.root, self.now, all_archives=True), 2)
        older.write_bytes(b"age-encryption.org/v1\ndamaged")
        self.assertEqual(verify(self.root, self.now), 1)
        with self.assertRaises(ValueError):
            verify(self.root, self.now, all_archives=True)
        current.write_bytes(b"truncated")
        with self.assertRaises(ValueError):
            verify(self.root, self.now)
        self.assertTrue(older.exists())

    def test_future_permissions_and_symlinks(self):
        path = self.archive(-1)
        with self.assertRaises(ValueError):
            verify(self.root, self.now)
        instant = self.now + timedelta(hours=1)
        path.chmod(0o644)
        with self.assertRaises(ValueError):
            verify(self.root, instant)
        path.chmod(0o600)
        target = path.rename(self.root / "external")
        path.symlink_to(target)
        with self.assertRaises(ValueError):
            verify(self.root, instant)
