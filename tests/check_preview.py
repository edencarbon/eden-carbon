"""Synthetic preflight checks. No Git process, installer, real checkout or network."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import check_preview as preview
from release_files import REQUIRED_CHECKS, checksums, digest, members

VERSION = "9.9.9"
TAG = "v" + VERSION
COMMIT_A = "a" * 40
COMMIT_B = "b" * 40


class PreviewCheck(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        (self.root / ".git").mkdir()
        (self.root / "package.json").write_text(json.dumps({"version": VERSION}), "ascii")
        self.out = self.root / "release" / ("test-" + VERSION)
        self.out.mkdir(parents=True)
        for name in members(VERSION):
            (self.out / name).write_bytes(b"synthetic A")
        self.setup = f"EDEN-Carbon-Setup-{VERSION}-x64.exe"
        (self.out / "RELEASE-NOTES.md").write_bytes(b"Preview A")
        self.report = {"version": VERSION, "product": "EDEN Carbon", "channel": "local-test",
                       "installerSha256": digest(self.out / self.setup), "signature": "NotSigned",
                       "passed": list(REQUIRED_CHECKS), "revision": COMMIT_A, "tree": "clean"}
        self.seal()
        self.head = COMMIT_A
        self.tag_commit = None
        self.changes = b""
        self.prefix = b""
        self.enterContext(patch.object(preview.subprocess, "run", side_effect=AssertionError("Unexpected process")))
        self.enterContext(patch.object(preview, "_git", side_effect=self.git))

    def seal(self):
        (self.out / "build.json").write_text(json.dumps(self.report), "ascii")
        checksums(self.out, VERSION)

    def git(self, root, *args):
        self.assertEqual(root, self.root)
        ref = "refs/tags/" + TAG
        if args == ("rev-parse", "--show-prefix"):
            return self.prefix
        if args == ("rev-parse", "--verify", "HEAD^{commit}"):
            return self.head.encode("ascii")
        if args == ("status", "--porcelain", "--untracked-files=normal"):
            return self.changes
        if args == ("for-each-ref", "--format=%(refname)", ref):
            return ref.encode("ascii") if self.tag_commit else b""
        if args == ("rev-parse", "--verify", ref + "^{commit}") and self.tag_commit:
            return self.tag_commit.encode("ascii")
        self.fail(f"Unexpected Git arguments {args}")

    def snapshot(self):
        return {file.name: file.read_bytes() for file in self.out.iterdir()}

    def test_preflight_returns_the_public_name_and_digest_without_writing(self):
        original = self.snapshot()
        result = preview.check_preview(self.root, TAG)
        self.assertEqual(result, {"tag": TAG, "localTagExists": False, "revision": COMMIT_A,
                                  "installer": self.setup, "bytes": len(b"synthetic A"),
                                  "sha256": digest(self.out / self.setup)})
        self.assertEqual(original, self.snapshot())

    def test_optional_lifecycle_checks_are_accepted(self):
        passed = self.report["passed"]
        index = passed.index("NSIS, notices and manifest")
        passed[index:index] = ["Isolated installer", "Isolated install, repairs, uninstall and reinstall"]
        self.seal()
        self.assertEqual(preview.check_preview(self.root, TAG)["revision"], COMMIT_A)

    def test_inventory_alone_is_refused_even_with_consistent_checksums(self):
        self.report["passed"] = ["Bundled license inventory"]
        (self.out / "build.json").write_text(json.dumps(self.report), "ascii")
        # Model a previously sealed report without asking the validator to accept it.
        sums = "".join(f"{digest(self.out / name)}  {name}\n" for name in sorted(members(VERSION, True)))
        (self.out / "SHA256SUMS").write_bytes(sums.encode("ascii"))
        before = self.snapshot()
        with self.assertRaisesRegex(ValueError, "Missing build checks"):
            preview.check_preview(self.root, TAG)
        self.assertEqual(before, self.snapshot())

    def test_retained_build_A_after_failed_build_B_of_same_version_is_refused(self):
        original = self.snapshot()
        self.head = COMMIT_B
        with self.assertRaisesRegex(ValueError, "different commit"):
            preview.check_preview(self.root, TAG)
        self.assertEqual(original, self.snapshot())

    def test_tag_matches_package_and_any_local_tag_points_to_head(self):
        for tag in ("v9.9.8", VERSION, TAG + "-rc.1", "v09.9.9"):
            with self.subTest(tag=tag), self.assertRaisesRegex(ValueError, "Expected tag"):
                preview.check_preview(self.root, tag)
        self.tag_commit = COMMIT_A
        self.assertTrue(preview.check_preview(self.root, TAG)["localTagExists"])
        self.tag_commit = COMMIT_B
        with self.assertRaisesRegex(ValueError, "local tag"):
            preview.check_preview(self.root, TAG)

    def test_dirty_build_or_archive_refused_even_with_consistent_checksums(self):
        for tree in ("local changes", "unverified", None):
            self.report["tree"] = tree
            self.seal()
            with self.subTest(tree=tree), self.assertRaisesRegex(ValueError, "clean Git"):
                preview.check_preview(self.root, TAG)

    def test_dirty_checkout_nested_repository_and_missing_git_are_refused(self):
        self.changes = b" M docs/BUILD.md"
        with self.assertRaisesRegex(ValueError, "local changes"):
            preview.check_preview(self.root, TAG)
        self.changes = b""
        self.prefix = b"nested/"
        with self.assertRaisesRegex(ValueError, "root"):
            preview.check_preview(self.root, TAG)
        self.prefix = b""
        (self.root / ".git").rmdir()
        with self.assertRaisesRegex(ValueError, "root"):
            preview.check_preview(self.root, TAG)

    def test_missing_stale_or_public_checksum_file_is_never_repaired(self):
        sums = self.out / "SHA256SUMS"
        original = sums.read_bytes()
        sums.unlink()
        for value in (None, b"", original[:-1], b"0" * len(original)):
            if value is not None:
                sums.write_bytes(value)
            before = self.snapshot()
            with self.subTest(size=None if value is None else len(value)), self.assertRaisesRegex(ValueError, "SHA256SUMS"):
                preview.check_preview(self.root, TAG)
            self.assertEqual(before, self.snapshot())
        sums.write_bytes(original)
        (self.out / "SHA256SUMS.txt").write_bytes(b"public file")
        with self.assertRaisesRegex(ValueError, "Unexpected file"):
            preview.check_preview(self.root, TAG)

    def test_replaced_setup_missing_notes_or_changed_licenses_are_refused(self):
        for name in (self.setup, "RELEASE-NOTES.md", "licenses.txt"):
            file = self.out / name
            old = file.read_bytes()
            if name == "RELEASE-NOTES.md":
                file.unlink()
            else:
                file.write_bytes(b"synthetic B")
            with self.subTest(name=name), self.assertRaises(ValueError):
                preview.check_preview(self.root, TAG)
            file.write_bytes(old)

    def test_switch_during_verification_is_refused(self):
        with patch.object(preview, "checkout", side_effect=[(COMMIT_A, False), (COMMIT_B, False)]):
            with self.assertRaisesRegex(ValueError, "checkout changed"):
                preview.check_preview(self.root, TAG)


if __name__ == "__main__":
    unittest.main(verbosity=2)
