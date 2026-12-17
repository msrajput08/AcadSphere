"""Synthetic tests: no network, credentials, or OCI account required."""
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ops"))
import oci_backup


class MemoryBucket:
    def __init__(self):
        self.objects = {}
        self.writes = []

    def inspect(self):
        return {k: len(v) for k, v in self.objects.items()}

    def put(self, name, local):
        if name in self.objects:
            raise AssertionError("overwrite prohibited")
        self.objects[name] = local.read_bytes()
        self.writes.append(name)

    def verify(self, name, local):
        if self.objects[name] != local.read_bytes():
            raise ValueError("remote checksum mismatch")


class ReplicationTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.archive = Path(self.folder.name) / "study-20261217T000000Z"
        self.archive.mkdir(mode=0o700)
        payload = self.archive / "database.age"
        payload.write_bytes(b"age-encryption.org/v1\nsynthetic test bytes")
        payload.chmod(0o600)
        manifest = self.archive / "SHA256SUMS"
        manifest.write_text(hashlib.sha256(payload.read_bytes()).hexdigest() + "  database.age\n")
        manifest.chmod(0o600)
        self.bucket = MemoryBucket()

    def test_dry_run_does_not_upload(self):
        result = oci_backup.replicate(self.bucket, self.archive)
        self.assertEqual(result["uploads"], 2)
        self.assertEqual(self.bucket.writes, [])

    def test_apply_is_idempotent_and_no_overwrite(self):
        result = oci_backup.replicate(self.bucket, self.archive, True)
        self.assertEqual(result["uploads"], 2)
        self.assertTrue(self.bucket.writes[0].endswith("database.age"))
        before = self.bucket.writes[:]
        result = oci_backup.replicate(self.bucket, self.archive, True)
        self.assertEqual(result["uploads"], 0)
        self.assertEqual(self.bucket.writes, before)

    def test_resume_after_interrupted_archive(self):
        key = f"encrypted/{self.archive.name}/database.age"
        self.bucket.objects[key] = (self.archive / "database.age").read_bytes()
        result = oci_backup.replicate(self.bucket, self.archive, True)
        self.assertEqual(result["uploads"], 1)
        self.assertTrue(self.bucket.writes[0].endswith("SHA256SUMS"))

    def test_quota_counts_other_objects(self):
        self.bucket.objects["unrelated"] = b"x" * 100
        with self.assertRaisesRegex(ValueError, "budget"):
            oci_backup.replicate(self.bucket, self.archive, True, limit=110)
        self.assertEqual(self.bucket.writes, [])

    def test_existing_same_length_wrong_content(self):
        original = (self.archive / "database.age").read_bytes()
        self.bucket.objects[f"encrypted/{self.archive.name}/database.age"] = b"x" * len(original)
        with self.assertRaisesRegex(ValueError, "checksum"):
            oci_backup.replicate(self.bucket, self.archive, True)
        self.assertEqual(self.bucket.writes, [])

    def test_local_checksum_failure(self):
        (self.archive / "database.age").write_bytes(b"age-encryption.org/v1\ncorrupt")
        with self.assertRaisesRegex(ValueError, "checksum"):
            oci_backup.replicate(self.bucket, self.archive, True)
        self.assertEqual(self.bucket.writes, [])

    def test_public_destination_fails_closed(self):
        bucket = oci_backup.Bucket("ap-mumbai-1", "synthetic", "backups")
        with patch.object(bucket, "call", return_value={"data": {
            "public-access-type": "ObjectRead", "storage-tier": "Standard",
            "versioning": "Disabled"}}):
            with self.assertRaisesRegex(ValueError, "private"):
                bucket.inspect()

    def test_missing_or_malformed_inventory_fails(self):
        bucket = oci_backup.Bucket("ap-mumbai-1", "synthetic", "backups")
        with patch.object(bucket, "call", side_effect=[
            {"data": {"public-access-type": "NoPublicAccess", "storage-tier": "Standard",
                      "versioning": "Disabled"}},
            {"data": [{"name": "x", "size": -1}]}]):
            with self.assertRaisesRegex(ValueError, "inventory"):
                bucket.inspect()


if __name__ == "__main__":
    unittest.main()
