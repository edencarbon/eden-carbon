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
    "src-tauri/cuda.json",
    "docs/AUTOMATIONS.md", "docs/BUILD.md", "docs/CONNECTIONS.md", "docs/DELEGATION.md", "docs/DESIGN.md",
    "docs/DESKTOP.md", "docs/EXTENSIONS.md", "docs/FAQ.md", "docs/GENERATION.md",
    "docs/local-assistant.md", "docs/local-assistant.it.md", "docs/MCP.md", "docs/MODELS.md", "docs/DOWNLOADS.md",
    "docs/CHAT-AND-PROFILES.md", "docs/CHAT-AND-PROFILES.it.md",
    "docs/AGENTS-GUIDE.md", "docs/FIRST-STEPS.md", "docs/FIRST-STEPS.it.md",
    "docs/NOCA.md", "docs/NOCA-CONTROLS.md", "docs/RELEASE-NOTES.md", "docs/REMOTE.md", "docs/START.it.md",
    "docs/START.md", "docs/TEAMS.md", "docs/art/eden-carbon.svg", "docs/art/eden-carbon-it.svg",
    "docs/art/local-path.svg",
    "docs/extensions/SKILL.md", "docs/extensions/brief-summary.json",
    "docs/extensions/code-review.json", "docs/extensions/markdown-checklist.json",
    "docs/extensions/review-template.json", "docs/extensions/text-statistics.json",
    "docs/extensions/unique-lines.json",
)
# These references are useful when reading the source on GitHub. In an
# installed copy, keep their exact source path as text without a broken link.
SOURCE_ONLY = {"src-tauri/src/jobs.rs", "src-tauri/src/runtime.rs", "tests/launch.mjs"}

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

def checksums(directory, ver, complete=True):
    expected = members(ver, complete)
    if inspect(directory, ver) - {"SHA256SUMS"} != expected:
        raise ValueError("Release files are incomplete or from a different build")
    if complete:
        report = json.loads((directory / "build.json").read_text("utf-8-sig"))
        if report.get("version") != ver or report.get("product") != "EDEN Carbon":
            raise ValueError("Build report does not match the release")
        if report.get("installerSha256", "").lower() != digest(directory / f"EDEN-Carbon-Setup-{ver}-x64.exe"):
            raise ValueError("Build report refers to a different installer")
    text = "".join(f"{digest(directory / name)}  {name}\n" for name in sorted(expected))
    tmp = directory / ("checksum-" + uuid.uuid4().hex)
    with tmp.open("x", encoding="ascii", newline="\n") as f:
        f.write(text)
    tmp.replace(directory / "SHA256SUMS")

def publish_local(root, stage, ver):
    """Promote a validated preview. Preserve the previous local build separately."""
    root = root.resolve()
    members(ver)
    out = root / "release" / ("test-" + ver)
    _internal(stage, root / ".local" / "release-work")
    if len(stage.relative_to(root / ".local" / "release-work").parts) != 2 or stage.name != "files":
        raise ValueError("Unexpected package staging path")
    checksums(stage, ver, complete=False)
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
