"""Collect notices from the exact Cargo dependency graph and Vite module inventory."""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import tarfile
import tomllib
import zipfile
from pathlib import Path
from urllib.parse import quote

from native import ROOT, CACHE, TRIPLE, VER, get

EXTRA = CACHE / "notices"
SDK = "1.0.3800.47"
SDK_URL = f"https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/{SDK}/microsoft.web.webview2.{SDK}.nupkg"
SDK_HASH = "56c9f26bdd07916a2d1949fb58a5c7e434dfa1173577dca879206050c4e718db"
LOADER_HASH = "86545b66cdb0603bc26b626fb9ad610cb6e71f28d468f5ea66df23b03dda96d5"
SDK_FILES = {
    "LICENSE.txt": "0af8f1b807512aae39c2ac1aa4d0cae65cabecb6fd554b8439a5162a0d6eca55",
    "NOTICE.txt": "106423785c5b7eba0a8e61d1837f2132e9c828e20ad530f565d981c1df60dd90",
}
# Text absent in the package archive, retrieved from the corresponding upstream commit.
SUPPLEMENTS = {
    "alloc": ("dropbox/rust-alloc-no-stdlib/0a81fd6928ea3b33c8cd484aa4575d50ffb98012", "c0c56f26d9c051cac4d200c34c84e7ae9aaa853e01a982a1df08b09931e518ae"),
    "wv": ("wravery/webview2-rs/edc2caf886175ccaebe86078c9cfe1ae2a187328", "0dcf41516e608bbcb6cdc5229feb7b86fe4a643b85e7df251133c93408fdac73"),
    "wvm": ("wravery/webview2-rs/dffa41a8a46d3f5565eefbff2de57d38d399f158", "0dcf41516e608bbcb6cdc5229feb7b86fe4a643b85e7df251133c93408fdac73"),
    "uiw": ("uiwjs/react-codemirror/c5eaadb910c999289b4b4b366ecde519fa09238a", "fd1f049b3bb5cbaf5143516b72dbc6805cd30cca0cda94edb37160e37662fd17"),
    "react": ("facebook/react/5c15c1cd3442f28044217703b5625f98c40042ee", "da6d3703ed11cbe42bd212c725957c98da23cbff1998c05fa4b3d976d1a58e93"),
}
MISSING = {
    ("alloc-stdlib","0.3.0"): "alloc", ("webview2-com","0.39.1"): "wv",
    ("webview2-com-sys","0.39.1"): "wv", ("webview2-com-macros","0.8.1"): "wvm",
    ("@uiw/react-codemirror","4.25.15"): "uiw",
    ("@uiw/codemirror-extensions-basic-setup","4.25.15"): "uiw",
    ("react-compiler-runtime","1.0.0"): "react",
}

def digest(data):
    return hashlib.sha256(data).hexdigest()

def extra_files(name, version):
    key = MISSING.get((name,version))
    if not key:
        raise ValueError(f"No notice for {name} {version}. Review the upstream package.")
    rev, sha = SUPPLEMENTS[key]
    url = f"https://raw.githubusercontent.com/{rev}/LICENSE"
    return {url:get(url, sha, EXTRA/f"{key}.txt").read_bytes()}

def license_files(folder):
    files = {}
    for p in sorted(folder.iterdir()):
        if not re.match(r"^(licen[cs]e|copying|notice|copyright|unlicense)", p.name, re.I):
            continue
        for f in (sorted(p.rglob("*")) if p.is_dir() else [p]):
            if f.is_file() and f.stat().st_size:
                files[f.relative_to(folder).as_posix()] = f.read_bytes()
    return files

def cargo_notices(folder, name, ver):
    files = license_files(folder)
    if name == "aws-lc-sys":
        # The crate's root text and the two upstream texts are distinct.
        for sub in ("aws-lc/LICENSE", "aws-lc/third_party/fiat/LICENSE"):
            files[sub] = (folder/sub).read_bytes()
    if (name, ver) == ("rustls-cng", "0.8.0") and not files:
        # This archive declares the license choice only in README.md.
        # Choose Apache 2.0 and ship the complete text from the pinned
        # rustls release, preserving the upstream statement of terms.
        readme = (folder/"README.md").read_text("utf8")
        header, marker, terms = readme.partition("## License")
        apache = (folder.parent/"rustls-0.23.49/LICENSE-APACHE").read_bytes()
        if (not marker or "Apache 2.0" not in terms
                or digest(apache) != "a60eea817514531668d7e00765731449fe14d059d3249e0bc93b36de45f759f2"):
            raise ValueError("Check upstream rustls-cng license choice and Apache 2.0 text")
        files["README.md#license"] = (marker + terms).encode("utf8")
        files["rustls-0.23.49/LICENSE-APACHE"] = apache
    return files

def sdk_notices(loader):
    if digest(loader.read_bytes()) != LOADER_HASH:
        raise ValueError("Check license and version of the new WebView2 loader before packaging")
    files = {}
    for file, sha in SDK_FILES.items():
        path = EXTRA / ("sdk-" + Path(file).stem + ".txt")
        if not path.is_file() or digest(path.read_bytes()) != sha:
            with zipfile.ZipFile(get(SDK_URL, SDK_HASH, CACHE / f"webview2-{SDK}.nupkg")) as z:
                if digest(z.read("runtimes/win-x64/native/WebView2Loader.dll")) != LOADER_HASH:
                    raise ValueError("SDK and loader differ")
                body = z.read(file)
                if digest(body) != sha:
                    raise ValueError("SDK notices changed")
                EXTRA.mkdir(exist_ok=True,parents=True)
                path.write_bytes(body)
        files[file] = path.read_bytes()
    return files

def runtime_notices():
    rust = CACHE / f"rust-std-{VER}-{TRIPLE}.tar.xz"
    manifest = tomllib.loads((CACHE / f"rust-{VER}.toml").read_text("utf8"))
    expected = manifest["pkg"]["rust-std"]["target"][TRIPLE]["xz_hash"]
    with rust.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != expected:
            raise ValueError("Rust standard library archive differs from manifest")
    names = {"LICENSE-MIT", "LICENSE-APACHE", "COPYRIGHT"}
    files = {}
    with tarfile.open(rust, "r|xz") as z:
        for entry in z:
            tail = entry.name.split("/")[-1]
            if entry.isfile() and tail in names and entry.name.count("/")==1:
                files[tail]=z.extractfile(entry).read()
                if len(files)==len(names):
                    break
    if set(files)!=names:
        raise ValueError("Rust notices incomplete")
    return files

def collect(out, loader, nsis, version):
    rows, texts = [], {}
    def add(kind, name, ver, license_id, source, files, **metadata):
        refs = []
        if not license_id or not files:
            raise ValueError(f"Missing license information for {name} {ver}")
        for path, data in files.items():
            body = data.decode("utf-8-sig").replace("\r\n","\n").strip("\n")
            if not body.strip() or "\0" in body:
                raise ValueError(f"Notice is not plaintext for {name} {path}")
            key = digest(body.encode("utf8"))
            texts[key]=body
            refs.append({"file":path,"textSha256":key})
        rows.append(dict(ecosystem=kind,name=name,version=ver,license=license_id,source=source,notices=refs,**metadata))

    lock=json.loads((ROOT / "package-lock.json").read_text("utf8"))["packages"]
    modules=set(json.loads((ROOT/".local/web-dependencies.json").read_text("utf8")))
    if not {"node_modules/react","node_modules/react-dom","node_modules/@tauri-apps/api"}.issubset(modules):
        raise ValueError("Incomplete web inventory. Run npm run build.")
    modules.update(["node_modules/@fontsource-variable/inter", "node_modules/vite", "node_modules/rolldown"])
    for mod in sorted(modules):
        pkg=lock[mod]
        folder=(ROOT/mod).resolve()
        if not folder.is_relative_to((ROOT/"node_modules").resolve()):
            raise ValueError("Invalid module path")
        actual=json.loads((folder/"package.json").read_text("utf8"))
        name, ver = actual["name"], pkg["version"]
        if actual["version"]!=ver:
            raise ValueError(f"Run npm ci to restore locked version of {name}")
        add("npm",name,ver,pkg.get("license") or actual["license"],pkg["resolved"],
            license_files(folder) or extra_files(name,ver),integrity=pkg["integrity"])

    cargo=Path(os.environ["CARGO_HOME"])/"registry"
    graph=subprocess.check_output(["cargo","tree","--locked","--offline","--prefix","none","--format","{p}|{l}","-e","normal","--manifest-path",str(ROOT/"src-tauri/Cargo.toml")],cwd=ROOT).decode("utf8")
    packages={}
    for line in graph.splitlines()[1:]:
        item, lic=line.removesuffix(" (*)").split("|")
        name, ver=item.split(" v",1)
        packages[name,ver.split()[0]]=lic
    cargo_lock=tomllib.loads((ROOT/"src-tauri/Cargo.lock").read_text("utf8"))
    checksums={(p["name"],p["version"]):p.get("checksum") for p in cargo_lock["package"]}
    if not packages or ("tauri","2.13.1") not in packages:
        raise ValueError("Verify the Cargo graph when upgrading Tauri.")
    for (name,ver),lic in sorted(packages.items()):
        folders=list((cargo/"src").glob(f"index.crates.io-*/{name}-{ver}"))
        if len(folders)!=1:
            raise ValueError(f"Check registry for {name} {ver}")
        folder=folders[0]
        archive=cargo/"cache"/folder.parent.name/f"{name}-{ver}.crate"
        if digest(archive.read_bytes())!=checksums[name,ver]:
            raise ValueError(f"Archive hash mismatch for {name} {ver}")
        files=cargo_notices(folder,name,ver)
        if (name,ver)==("selectors","0.41.0") and not files:
            files={"MPL-2.0":(folder.parent/"cssparser-0.38.0/LICENSE").read_bytes()}
        if (name,ver)==("winapi-x86_64-pc-windows-gnu","0.4.0") and not files:
            files={"winapi-rs/LICENSE-MIT":(folder.parent/"winapi-0.3.9/LICENSE-MIT").read_bytes()}
        source=f"https://static.crates.io/crates/{quote(name)}/{quote(name)}-{quote(ver)}.crate"
        add("cargo",name,ver,lic,source,files or extra_files(name,ver),sha256=checksums[name,ver])
        if name=="libsqlite3-sys":
            hdr=(folder/"sqlite3/sqlite3.h").read_text("utf8")
            sqlver=re.search(r'#define SQLITE_VERSION\s+"([\d.]+)"',hdr).group(1)
            add("native","SQLite",sqlver,"Public domain",source,{"SQLite dedication":hdr[:hdr.index("*/")+2].encode("utf-8")})

    from engine import BUILD, NOTICES, OUT
    add("native","llama.cpp",BUILD,"MIT",f"https://github.com/ggml-org/llama.cpp/tree/{BUILD}",
        {p:(OUT/p).read_bytes() for p in NOTICES})
    add("native","LLVM OpenMP",BUILD,"Apache-2.0 WITH LLVM-exception",f"https://github.com/ggml-org/llama.cpp/releases/tag/{BUILD}",{"LICENSE-LLVM-OpenMP":(OUT/"LICENSE-LLVM-OpenMP").read_bytes()})
    add("native","WebView2Loader",SDK,"Microsoft WebView2 SDK license",SDK_URL,sdk_notices(loader),sha256=LOADER_HASH)
    add("toolchain","Rust standard library",VER,"MIT OR Apache-2.0",f"https://github.com/rust-lang/rust/tree/{VER}",runtime_notices())
    add("toolchain","MinGW-w64 runtime","w64devkit 2.12.1","See runtime notices","https://github.com/skeeto/w64devkit/releases/tag/v2.12.1",{"COPYING.MinGW-w64-runtime.txt":(ROOT/".local/w64devkit/COPYING.MinGW-w64-runtime.txt").read_bytes()})
    add("installer","NSIS","3.13","See NSIS COPYING","https://nsis.sourceforge.io/License",{"COPYING":(nsis.parent/"COPYING").read_bytes()})
    inventory={"product":"EDEN Carbon","version":version,"target":TRIPLE,
        "scope":"Runtime dependencies and build helpers. Some entries are used only during compilation. Optional downloads and user content are excluded.",
        "components":rows}
    txt=["EDEN Carbon "+version,inventory["scope"],"Source archives below include the unmodified MPL-2.0 sources. Use the specified version and hash.",""]
    for row in rows:
        txt.extend([f"{row['ecosystem']} / {row['name']} {row['version']} / {row['license']}",row["source"]])
        txt.extend(f"  {n['file']}  [{n['textSha256']}]" for n in row["notices"])
        txt.append("")
    for key,body in sorted(texts.items()):
        txt.extend(["="*72,f"[{key}]",body,""])
    for file,body in [("inventory.json",json.dumps(inventory,ensure_ascii=False,indent=2)),("licenses.txt","\n".join(txt))]:
        if str(ROOT).casefold() in body.casefold() or ROOT.as_posix().casefold() in body.casefold():
            raise ValueError("Unexpected local path in distribution")
        (out/file).write_text(body+"\n","utf8",newline="\n")
    print(f"Collected {len(rows)} entries with {len(texts)} distinct notice texts")
