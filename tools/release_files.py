"""Stage only the files needed by a Windows preview. No recursive glob of release output."""
import hashlib
import json
import re
import stat
import uuid
from pathlib import Path, PurePosixPath

PAPERS = (
    "README.md", "README.it.md", "LICENSE", "THIRD_PARTY_NOTICES.md", "PRIVACY.md",
    "CONTRIBUTING.md", "SECURITY.md", "CHANGELOG.md", "src-tauri/Cargo.lock", "src-tauri/components.json",
    "src-tauri/cuda.json", "src/assistant/actions.json",
    "docs/AUTOMATIONS.md", "docs/BUILD.md", "docs/CONNECTIONS.md", "docs/DELEGATION.md", "docs/DESIGN.md",
    "docs/DESKTOP.md", "docs/EXTENSIONS.md", "docs/FAQ.md", "docs/GENERATION.md",
    "docs/local-assistant.md", "docs/local-assistant.it.md", "docs/MCP.md", "docs/MODELS.md", "docs/DOWNLOADS.md",
    "docs/CHAT-AND-PROFILES.md", "docs/CHAT-AND-PROFILES.it.md",
    "docs/COORDINATOR.md", "docs/COORDINATOR.it.md",
    "docs/VOICE-AND-VISION.md", "docs/VOICE-AND-VISION.it.md",
    "docs/AGENTS-GUIDE.md", "docs/FIRST-STEPS.md", "docs/FIRST-STEPS.it.md", "docs/HUD.md",
    "docs/NOCA.md", "docs/NOCA-CONTROLS.md", "docs/RELEASE-NOTES.md", "docs/REMOTE.md", "docs/START.it.md",
    "docs/START.md", "docs/TEAMS.md", "docs/art/eden-carbon.svg", "docs/art/eden-carbon-it.svg",
    "docs/art/local-path.svg",
    "docs/GALLERY.md", "docs/GALLERY.it.md",
    "docs/art/download.svg", "docs/art/download-it.svg",
    "docs/art/tour-chat.svg", "docs/art/tour-chat-it.svg",
    "docs/art/tour-hub.svg", "docs/art/tour-hub-it.svg",
    "docs/art/tour-context.svg", "docs/art/tour-context-it.svg",
    "docs/art/tour-arena.svg", "docs/art/tour-arena-it.svg",
    "docs/art/tour-flows.svg", "docs/art/tour-flows-it.svg",
    "docs/art/tour-studio.svg", "docs/art/tour-studio-it.svg",
    "docs/gallery/chat-en.png", "docs/gallery/chat-it.png",
    "docs/gallery/code-en.png", "docs/gallery/code-it.png",
    "docs/gallery/home-en.png", "docs/gallery/home-it.png",
    "docs/gallery/hub-en.png", "docs/gallery/hub-it.png",
    "docs/gallery/picker-en.png", "docs/gallery/picker-it.png",
    "docs/gallery/parameters-en.png", "docs/gallery/parameters-it.png",
    "docs/gallery/arena-en.png", "docs/gallery/arena-it.png",
    "docs/gallery/flows-en.png", "docs/gallery/flows-it.png",
    "docs/gallery/canvas-en.png", "docs/gallery/canvas-it.png",
    "docs/gallery/studio-en.png", "docs/gallery/studio-it.png",
    "docs/extensions/SKILL.md", "docs/extensions/brief-summary.json",
    "docs/extensions/code-review.json", "docs/extensions/markdown-checklist.json",
    "docs/extensions/review-template.json", "docs/extensions/text-statistics.json",
    "docs/extensions/unique-lines.json",
)
# These references are useful when reading the source on GitHub. In an
# installed copy, keep their exact source path as text without a broken link.
SOURCE_ONLY = {"src-tauri/src/jobs.rs", "src-tauri/src/runtime.rs", "tests/launch.mjs"}

# Mandatory labels recorded by release.ps1 before it writes build.json.
# The two lifecycle checks are optional.
REQUIRED_CHECKS = (
    "Engine file verification",
    "TypeScript and production UI",
    "Offline UI fixtures",
    "Package file and documentation checks",
    "Local preview checks",
    "Rust checks",
    "Rust production build",
    "NSIS, notices and manifest",
    "Bundled license inventory",
)

def _regular(path):
    st = path.lstat()
    if not stat.S_ISREG(st.st_mode) or getattr(st, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError(f"Expected a regular release file: {path.name}")

def _internal(path, base):
    if path.absolute() != path.resolve() or not path.resolve().is_relative_to(base.resolve()):
        raise ValueError(f"Refusing redirected path: {path.name}")

def documents(root, work):
    result = {}
    for name in PAPERS:
        file = root / name
        _internal(file, root)
        _regular(file)
        if name.endswith(".md"):
            original = file.read_text("utf8")
            def check(m):
                label, link = m.groups()
                url = link.split("#", 1)[0]
                if not url or url.startswith(("https://", "mailto:")):
                    return m.group(0)
                relative = (file.parent / PurePosixPath(url)).resolve().relative_to(root.resolve()).as_posix()
                if relative in SOURCE_ONLY:
                    return f"{label} (`{relative}`)"
                if relative not in PAPERS:
                    raise ValueError(f"Missing local guide target: {name} -> {relative}")
                return m.group(0)
            installed = re.sub(r"\[([^\]\n]+)\]\(([^)]+)\)", check, original)
            if original != installed:
                file = work / name
                _internal(file, work)
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(installed, "utf8", newline="\n")
        result[str(PurePosixPath(name)).replace("/", "\\")] = file
    return result

def digest(path):
    _regular(path)
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def members(ver, complete=False):
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", ver):
        raise ValueError("Invalid version")
    names = {f"EDEN-Carbon-Setup-{ver}-x64.exe", "licenses.txt", "inventory.json", "payload.json"}
    if complete:
        names.update({"RELEASE-NOTES.md", "build.json"})
    return names

def inspect(directory, ver):
    _internal(directory, directory.parent)
    allowed = members(ver, True) | {"SHA256SUMS"}
    found = set()
    for file in directory.iterdir():
        _regular(file)
        if file.name not in allowed:
            raise ValueError(f"Unexpected file in test release: {file.name}")
        found.add(file.name)
    return found

def stage_path(root, run_id):
    """Only a run identifier, never an arbitrary output path, crosses the CLI."""
    if not re.fullmatch(r"[a-f0-9]{32}", run_id):
        raise ValueError("Invalid package staging identifier")
    root = root.resolve()
    stage = root / ".local" / "release-work" / run_id / "files"
    _internal(stage, root)
    return stage

def _checksum_bytes(directory, ver):
    expected = members(ver, True)
    if inspect(directory, ver) - {"SHA256SUMS"} != expected:
        raise ValueError("Release files are incomplete or from a different build")
    if any((directory / name).stat().st_size == 0 for name in expected):
        raise ValueError("Empty file in local preview")
    report = json.loads((directory / "build.json").read_text("utf-8-sig"))
    if not isinstance(report, dict) or report.get("version") != ver or report.get("product") != "EDEN Carbon":
        raise ValueError("Build report does not match the release")
    passed = report.get("passed")
    if (report.get("channel") != "local-test" or report.get("signature") != "NotSigned"
            or not isinstance(passed, list) or not all(isinstance(label, str) for label in passed)):
        raise ValueError("Missing or unexpected post-build checks for the unsigned preview")
    missing = [label for label in REQUIRED_CHECKS if label not in passed]
    if missing:
        raise ValueError(f"Missing build checks for the unsigned preview ({', '.join(missing)})")
    hashes = {name: digest(directory / name) for name in sorted(expected)}
    if str(report.get("installerSha256", "")).lower() != hashes[f"EDEN-Carbon-Setup-{ver}-x64.exe"]:
        raise ValueError("Build report refers to a different installer")
    return "".join(f"{sha}  {name}\n" for name, sha in hashes.items()).encode("ascii")

def checksums(directory, ver):
    manifest = _checksum_bytes(directory, ver)
    tmp = directory / ("checksum-" + uuid.uuid4().hex)
    with tmp.open("xb") as f:
        f.write(manifest)
    tmp.replace(directory / "SHA256SUMS")

def publish_local(root, stage, ver):
    """Promote a validated preview. Preserve the previous local build separately."""
    root = root.resolve()
    if stage != stage_path(root, stage.parent.name):
        raise ValueError("Unexpected package staging path")
    # Never regenerate a missing or stale manifest at promotion time. It must
    # match the exact bytes independently checked by the PowerShell caller.
    expected = _checksum_bytes(stage, ver)
    manifest = stage / "SHA256SUMS"
    if not manifest.is_file() or manifest.read_bytes() != expected:
        raise ValueError("Missing or stale SHA256SUMS for the staged preview")
    out = root / "release" / ("test-" + ver)
    _internal(out, root / "release")
    out.parent.mkdir(exist_ok=True)
    prior = root / ".local" / "previous-builds" / (out.name + "-" + uuid.uuid4().hex)
    _internal(prior, root / ".local")
    if out.exists():
        inspect(out, ver)
        prior.parent.mkdir(exist_ok=True, parents=True)
        out.rename(prior)
    try:
        stage.rename(out)
    except OSError:
        if prior.exists() and not out.exists():
            prior.rename(out)
        raise
    return out
