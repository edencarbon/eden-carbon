"""Opt-in local preflight. Never build, repair, install, tag or upload anything."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

from release_files import _checksum_bytes, _internal, _regular


ROOT = Path(__file__).resolve().parents[1]


def _git(root, *args):
    """Local read-only Git operations. Keep names of changed files out of the report."""
    env = os.environ.copy()
    for key in ("GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE",
                "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES"):
        env.pop(key, None)
    env.update(GIT_OPTIONAL_LOCKS="0", GIT_NO_LAZY_FETCH="1", GIT_TERMINAL_PROMPT="0",
               GIT_ALLOW_PROTOCOL="", GIT_NO_REPLACE_OBJECTS="1")
    result = subprocess.run(
        ["git", "-c", "core.fsmonitor=false", *args], cwd=root, env=env,
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        timeout=30, check=False,
    )
    if result.returncode:
        raise ValueError(f"Local Git check failed ({args[0]})")
    return result.stdout.rstrip(b"\r\n")


def checkout(root, tag):
    if not (root / ".git").exists() or _git(root, "rev-parse", "--show-prefix"):
        raise ValueError("Check the preview from the root of its Git checkout")
    head = _git(root, "rev-parse", "--verify", "HEAD^{commit}").decode("ascii")
    if not re.fullmatch(r"[a-f0-9]{40}|[a-f0-9]{64}", head):
        raise ValueError("Cannot determine HEAD")
    if _git(root, "status", "--porcelain", "--untracked-files=normal"):
        raise ValueError("The current checkout has local changes")
    ref = "refs/tags/" + tag
    names = _git(root, "for-each-ref", "--format=%(refname)", ref)
    if names:
        if names != ref.encode("ascii") or _git(root, "rev-parse", "--verify", ref + "^{commit}") != head.encode("ascii"):
            raise ValueError("The local tag does not point to HEAD")
    return head, bool(names)


def check_preview(root, tag):
    root = root.resolve(strict=True)
    package = root / "package.json"
    _internal(package, root)
    _regular(package)
    info = json.loads(package.read_text("utf-8-sig"))
    version = info.get("version") if isinstance(info, dict) else None
    if (not isinstance(version, str) or len(version) > 46 or
            not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", version)):
        raise ValueError("Invalid version in package.json")
    if tag != "v" + version:
        raise ValueError(f"Expected tag v{version} for this checkout")
    head, tagged = checkout(root, tag)
    out = root / "release" / ("test-" + version)
    _internal(out, root)
    sums = out / "SHA256SUMS"
    if not sums.is_file():
        raise ValueError("Missing local SHA256SUMS")
    _regular(sums)
    # Reuse the promotion rules. Never recreate the manifest in the release tree.
    expected = _checksum_bytes(out, version)
    if sums.stat().st_size != len(expected) or sums.read_bytes() != expected:
        raise ValueError("The local SHA256SUMS does not match the preview")
    hashes = {name: sha for sha, name in (line.split("  ", 1) for line in expected.decode("ascii").splitlines())}
    report_bytes = (out / "build.json").read_bytes()
    if hashlib.sha256(report_bytes).hexdigest() != hashes["build.json"]:
        raise ValueError("The build report changed during verification")
    report = json.loads(report_bytes.decode("utf-8-sig"))
    if report.get("tree") != "clean":
        raise ValueError("The preview was not built from a clean Git checkout")
    if report.get("revision") != head:
        raise ValueError("The preview belongs to a different commit than HEAD")
    installer = f"EDEN-Carbon-Setup-{version}-x64.exe"
    size = (out / installer).stat().st_size
    if checkout(root, tag) != (head, tagged):
        raise ValueError("The checkout changed during verification")
    return {"tag": tag, "localTagExists": tagged, "revision": head, "installer": installer,
            "bytes": size, "sha256": hashes[installer]}


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--tag", required=True, help="Expected public tag, e.g. v0.5.11")
    args = parser.parse_args()
    try:
        result = check_preview(ROOT, args.tag)
    except ValueError as exc:
        parser.exit(1, f"Preview check failed. {exc}\n")
    except (OSError, subprocess.SubprocessError):
        parser.exit(1, "Preview check failed. Check the local Git checkout and release files.\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
