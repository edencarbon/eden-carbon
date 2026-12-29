"""Offline release checks. Test fixtures never touch a real output tree."""
import json
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from release_files import checksums, digest, documents, members, publish_local, stage_path
from notices import cargo_notices

VER = "9.9.9"
# Keep the example report independent of the validator's list.
STANDARD_CHECKS = (
    "Engine file verification", "TypeScript and production UI", "Offline UI fixtures",
    "Package file and documentation checks", "Local preview checks", "Rust checks",
    "Rust production build", "NSIS, notices and manifest", "Bundled license inventory",
)

class ReleaseTest(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name).resolve()
        self.out = self.root / "release" / ("test-" + VER)
        self.setup = f"EDEN-Carbon-Setup-{VER}-x64.exe"

    def stage(self, tag):
        d = stage_path(self.root, uuid.uuid4().hex)
        d.mkdir(parents=True)
        for k in members(VER):
            (d / k).write_text(tag, "ascii")
        return d

    def complete(self, tag):
        stage = self.stage(tag)
        data = {"version": VER, "product": "EDEN Carbon", "installerSha256": digest(stage / self.setup),
                "channel": "local-test", "signature": "NotSigned", "passed": list(STANDARD_CHECKS)}
        (stage / "build.json").write_text(json.dumps(data), "ascii")
        (stage / "RELEASE-NOTES.md").write_text("Notes " + tag, "utf8")
        checksums(stage, VER)
        names = set()
        for line in (stage / "SHA256SUMS").read_text("ascii").splitlines():
            sha, name = line.split("  ")
            self.assertEqual(digest(stage / name), sha)
            names.add(name)
        self.assertEqual(names, members(VER, True))
        return stage

    def snapshot(self, directory):
        return {f.name: f.read_bytes() for f in directory.iterdir()}

    def test_explicit_guide_list_and_links(self):
        files = documents(ROOT, self.root / "staged")
        self.assertIn("LICENSE", files)
        self.assertIn("docs\\START.it.md", files)
        self.assertEqual(len(json.loads(files["src\\assistant\\actions.json"].read_text("utf8"))), 41)
        self.assertIn("docs\\FIRST-STEPS.it.md", files)
        self.assertIn("docs\\FIRST-STEPS.md", files)
        self.assertIn("docs\\HUD.md", files)
        hud = files["docs\\HUD.md"].read_text("utf8")
        for heading in ("## Italiano", "## English"):
            self.assertIn(heading, hud)
        self.assertIn("docs\\CONNECTIONS.md", files)
        self.assertIn("docs\\START.md", files)
        self.assertIn("docs\\local-assistant.md", files)
        self.assertIn("docs\\local-assistant.it.md", files)
        self.assertIn("docs\\MCP.md", files)
        self.assertIn("CHANGELOG.md", files)
        version = json.loads((ROOT / "package.json").read_text("utf8"))["version"]
        history = files["CHANGELOG.md"].read_text("utf8")
        self.assertIn(f"### {version}\n", history)
        self.assertIn(f"### Versione {version}\n", history)
        for locale in ("", ".it"):
            guide = f"docs\\CHAT-AND-PROFILES{locale}.md"
            self.assertIn(guide, files)
            self.assertIn("/unload", files[guide].read_text("utf8"))
            voice = f"docs\\VOICE-AND-VISION{locale}.md"
            self.assertIn(voice, files)
            self.assertIn(f"EDEN Carbon {version}", files[voice].read_text("utf8"))
            self.assertIn("/noca pc", files[voice].read_text("utf8"))
            coordinator = f"docs\\COORDINATOR{locale}.md"
            self.assertIn(coordinator, files)
            body = files[coordinator].read_text("utf8")
            self.assertIn("/coordina " if locale else "/coordinate ", body)
            self.assertIn("](COORDINATOR.md)" if locale else "](COORDINATOR.it.md)", body)
            self.assertIn(f"](docs/COORDINATOR{locale}.md)", files[f"README{locale}.md"].read_text("utf8"))
        controls = "docs\\NOCA-CONTROLS.md"
        self.assertIn(controls, files)
        self.assertEqual(files[controls].read_bytes(), (ROOT / "docs" / "NOCA-CONTROLS.md").read_bytes())
        self.assertIn("/noca help", files[controls].read_text("utf8"))
        self.assertIn("/noca aiuto", files[controls].read_text("utf8"))
        for guide, banner in (("README.md", "eden-carbon.svg"), ("README.it.md", "eden-carbon-it.svg")):
            self.assertIn(f"docs\\art\\{banner}", files)
            self.assertIn(f"](docs/art/{banner})", files[guide].read_text("utf8"))
        self.assertIn("docs\\art\\local-path.svg", files)
        self.assertIn("src-tauri\\Cargo.lock", files)
        self.assertNotIn("](src-tauri/src/", files["README.md"].read_text("utf8"))
        self.assertFalse(any(x.endswith((".mjs", ".ts", ".rs", ".gguf")) for x in files))

    def test_preserve_prior_build_and_drop_stale_metadata(self):
        publish_local(self.root, self.complete("A"), VER)
        first = self.snapshot(self.out)
        stage = self.complete("B")
        second = self.snapshot(stage)
        self.assertEqual(publish_local(self.root, stage, VER), self.out)
        self.assertEqual(self.snapshot(self.out), second)
        self.assertFalse(stage.exists())
        [prior] = (self.root / ".local" / "previous-builds").iterdir()
        self.assertEqual(self.snapshot(prior), first)

    def test_nsis_output_alone_is_never_a_release(self):
        stage = self.stage("new")
        original = self.snapshot(stage)
        with self.assertRaises(ValueError):
            publish_local(self.root, stage, VER)
        self.assertEqual(self.snapshot(stage), original)
        self.assertFalse(self.out.exists())

    def test_missing_file_after_nsis_preserves_complete_previous_build(self):
        publish_local(self.root, self.complete("A"), VER)
        first = self.snapshot(self.out)
        for missing in sorted(members(VER, True) | {"SHA256SUMS"}):
            with self.subTest(missing=missing):
                stage = self.complete("B")
                (stage / missing).unlink()
                before = self.snapshot(stage)
                with self.assertRaises(ValueError):
                    publish_local(self.root, stage, VER)
                self.assertEqual(self.snapshot(self.out), first)
                self.assertEqual(self.snapshot(stage), before)
                self.assertFalse((self.root / ".local" / "previous-builds").exists())

    def test_incomplete_post_build_checks_cannot_get_checksums(self):
        for field in ("passed", "signature", "channel"):
            with self.subTest(field=field):
                stage = self.complete("A")
                (stage / "SHA256SUMS").unlink()
                report = stage / "build.json"
                data = json.loads(report.read_text("ascii"))
                del data[field]
                report.write_text(json.dumps(data), "ascii")
                with self.assertRaises(ValueError):
                    checksums(stage, VER)
                self.assertFalse((stage / "SHA256SUMS").exists())
                self.assertFalse(self.out.exists())

    def test_each_required_check_needs_its_exact_label(self):
        stage = self.complete("A")
        (stage / "SHA256SUMS").unlink()
        report = stage / "build.json"
        data = json.loads(report.read_text("ascii"))
        for i, label in enumerate(STANDARD_CHECKS):
            with self.subTest(missing=label):
                data["passed"] = list(STANDARD_CHECKS)
                data["passed"][i] = label.swapcase()
                data["passed"].append("Isolated installer")
                report.write_text(json.dumps(data), "ascii")
                with self.assertRaisesRegex(ValueError, label):
                    checksums(stage, VER)
                self.assertFalse((stage / "SHA256SUMS").exists())

    def test_passed_must_be_a_list_of_names(self):
        stage = self.complete("A")
        report = stage / "build.json"
        data = json.loads(report.read_text("ascii"))
        for passed in (", ".join(STANDARD_CHECKS), [*STANDARD_CHECKS, {}]):
            with self.subTest(passed=passed):
                data["passed"] = passed
                report.write_text(json.dumps(data), "ascii")
                with self.assertRaises(ValueError):
                    checksums(stage, VER)

    def test_empty_notes_cannot_replace_the_previous_manifest(self):
        stage = self.complete("A")
        original = (stage / "SHA256SUMS").read_bytes()
        (stage / "RELEASE-NOTES.md").write_bytes(b"")
        with self.assertRaises(ValueError):
            checksums(stage, VER)
        self.assertEqual((stage / "SHA256SUMS").read_bytes(), original)
        with self.assertRaises(ValueError):
            publish_local(self.root, stage, VER)
        self.assertFalse(self.out.exists())

    def test_final_promotion_never_repairs_changed_files_or_manifest(self):
        publish_local(self.root, self.complete("A"), VER)
        first = self.snapshot(self.out)
        for changed in ("licenses.txt", "RELEASE-NOTES.md", self.setup, "SHA256SUMS"):
            with self.subTest(changed=changed):
                stage = self.complete("B")
                (stage / changed).write_bytes(b"changed")
                before = self.snapshot(stage)
                with self.assertRaises(ValueError):
                    publish_local(self.root, stage, VER)
                self.assertEqual(self.snapshot(stage), before)
                self.assertEqual(self.snapshot(self.out), first)

    def test_rename_failure_restores_previous_build_and_keeps_candidate(self):
        publish_local(self.root, self.complete("A"), VER)
        first = self.snapshot(self.out)
        stage = self.complete("B")
        second = self.snapshot(stage)
        rename = type(stage).rename
        def block_candidate(source, target):
            if source == stage and target == self.out:
                raise PermissionError("Simulated rename failure")
            return rename(source, target)
        with patch.object(type(stage), "rename", block_candidate):
            with self.assertRaisesRegex(PermissionError, "Simulated rename failure"):
                publish_local(self.root, stage, VER)
        self.assertEqual(self.snapshot(self.out), first)
        self.assertEqual(self.snapshot(stage), second)

    def test_reject_arbitrary_staging_paths(self):
        for invalid in ("", "a" * 31, "z" * 32, "../old", "a" * 32 + "/files"):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                stage_path(self.root, invalid)
        self.assertFalse(self.out.exists())

    def test_reject_foreign_files_and_keep_original(self):
        publish_local(self.root,self.complete("A"),VER)
        old = (self.out / "SHA256SUMS").read_bytes()
        (self.out / "extra.tmp").write_text("private", "utf8")
        with self.assertRaises(ValueError):
            checksums(self.out,VER)
        with self.assertRaises(ValueError):
            publish_local(self.root,self.complete("B"),VER)
        self.assertEqual(old,(self.out / "SHA256SUMS").read_bytes())
        self.assertEqual((self.out / "extra.tmp").read_text("utf8"), "private")
        self.assertEqual((self.out / self.setup).read_text("ascii"), "A")

    def test_reject_subdirectories_and_incomplete_stage(self):
        stage = self.complete("new")
        (stage / "folder").mkdir()
        with self.assertRaises(ValueError):
            publish_local(self.root,stage,VER)
        partial = self.complete("incomplete")
        (partial / self.setup).unlink()
        with self.assertRaises(ValueError):
            publish_local(self.root,partial,VER)
        self.assertFalse(self.out.exists())

    def test_wrong_stage_does_not_get_a_manifest(self):
        wrong = self.root / "other"
        wrong.mkdir()
        for k in members(VER):
            (wrong / k).write_text("foreign", "ascii")
        with self.assertRaises(ValueError):
            publish_local(self.root,wrong,VER)
        self.assertFalse((wrong / "SHA256SUMS").exists())
        self.assertFalse(self.out.exists())

    def test_bundled_c_library_and_fiat_notices_are_required(self):
        crate = self.root / "crate"
        nested = crate / "aws-lc" / "third_party" / "fiat"
        nested.mkdir(parents=True)
        for folder in (crate,crate/"aws-lc"):
            (folder/"LICENSE").write_text(folder.name, "ascii")
        with self.assertRaises(FileNotFoundError):
            cargo_notices(crate,"aws-lc-sys","0.48.0")
        (nested/"LICENSE").write_text("fiat","ascii")
        files = cargo_notices(crate,"aws-lc-sys","0.48.0")
        self.assertEqual(files,{"LICENSE":b"crate","aws-lc/LICENSE":b"aws-lc",
            "aws-lc/third_party/fiat/LICENSE":b"fiat"})

    def test_cng_license_supplement_never_uses_an_unverified_text(self):
        folder = self.root / "rustls-cng-0.8.0"
        folder.mkdir()
        rustls = self.root / "rustls-0.23.49"
        rustls.mkdir()
        (folder/"README.md").write_text("## License\nApache 2.0","ascii")
        (rustls/"LICENSE-APACHE").write_text("replacement","ascii")
        with self.assertRaises(ValueError):
            cargo_notices(folder,"rustls-cng","0.8.0")

    def test_report_for_a_different_installer_is_not_accepted(self):
        stage = self.complete("A")
        (stage / self.setup).write_text("B", "utf8")
        with self.assertRaises(ValueError):
            checksums(stage,VER)

if __name__ == "__main__":
    unittest.main(verbosity=2)
