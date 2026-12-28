"""Offline release checks. Test fixtures never touch a real output tree."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from release_files import checksums, digest, documents, members, publish_local
from notices import cargo_notices

VER = "9.9.9"

class ReleaseTest(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name).resolve()
        self.out = self.root / "release" / ("test-" + VER)
        self.setup = f"EDEN-Carbon-Setup-{VER}-x64.exe"

    def stage(self, tag):
        d = self.root / ".local" / "release-work" / tag / "files"
        d.mkdir(parents=True)
        for k in members(VER):
            (d / k).write_text(tag, "ascii")
        return d

    def complete(self):
        data = {"version": VER, "product":"EDEN Carbon", "installerSha256":digest(self.out / self.setup)}
        (self.out / "build.json").write_text(json.dumps(data), "ascii")
        (self.out / "RELEASE-NOTES.md").write_text("Notes", "utf8")
        checksums(self.out, VER)
        names = set()
        for line in (self.out / "SHA256SUMS").read_text("ascii").splitlines():
            sha, name = line.split("  ")
            self.assertEqual(digest(self.out / name), sha)
            names.add(name)
        self.assertEqual(names, members(VER, True))

    def test_explicit_guide_list_and_links(self):
        files = documents(ROOT, self.root / "staged")
        self.assertIn("LICENSE", files)
        self.assertIn("docs\\START.it.md", files)
        self.assertIn("docs\\FIRST-STEPS.it.md", files)
        self.assertIn("docs\\FIRST-STEPS.md", files)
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
        publish_local(self.root,self.stage("A"),VER)
        self.complete()
        publish_local(self.root,self.stage("B"),VER)
        self.assertFalse((self.out / "build.json").exists())
        self.assertEqual((self.out / self.setup).read_text("ascii"), "B")
        [prior] = (self.root / ".local" / "previous-builds").iterdir()
        self.assertEqual((prior / self.setup).read_text("ascii"), "A")
        self.assertTrue((prior / "build.json").is_file())
        self.complete()

    def test_reject_foreign_files_and_keep_original(self):
        publish_local(self.root,self.stage("A"),VER)
        self.complete()
        old = (self.out / "SHA256SUMS").read_bytes()
        (self.out / "extra.tmp").write_text("private", "utf8")
        with self.assertRaises(ValueError):
            checksums(self.out,VER)
        with self.assertRaises(ValueError):
            publish_local(self.root,self.stage("B"),VER)
        self.assertEqual(old,(self.out / "SHA256SUMS").read_bytes())
        self.assertEqual((self.out / "extra.tmp").read_text("utf8"), "private")
        self.assertEqual((self.out / self.setup).read_text("ascii"), "A")

    def test_reject_subdirectories_and_incomplete_stage(self):
        stage = self.stage("new")
        (stage / "folder").mkdir()
        with self.assertRaises(ValueError):
            publish_local(self.root,stage,VER)
        partial = self.stage("incomplete")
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
        publish_local(self.root,self.stage("A"),VER)
        self.complete()
        (self.out / self.setup).write_text("B", "utf8")
        with self.assertRaises(ValueError):
            checksums(self.out,VER)

if __name__ == "__main__":
    unittest.main(verbosity=2)
