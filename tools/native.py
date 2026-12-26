"""Install a private Rust toolchain from the official release manifest. No registry or PATH changes."""
import concurrent.futures, hashlib, pathlib, shutil, tarfile, tomllib, urllib.request, time
ROOT = pathlib.Path(__file__).resolve().parents[1]
CACHE = ROOT / ".local" / "downloads"
RUST = ROOT / ".local" / "rust"
TRIPLE = "x86_64-pc-windows-gnu"
VER = "1.100.1"
BASE = f"https://static.rust-lang.org/dist/channel-rust-{VER}.toml"

def get(url, digest, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    for i in range(4):
        try:
            if not path.exists():
                tmp = path.with_suffix(".part")
                with urllib.request.urlopen(url,timeout=90) as r, tmp.open("wb") as w:
                    shutil.copyfileobj(r,w,1024*1024)
                tmp.replace(path)
            with path.open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                    path.unlink()
                    raise ValueError(f"Bad checksum {path.name}")
            return path
        except Exception as e:
            print(e, flush=True)
            if i==3: raise
            time.sleep(2**i)

def install(item):
    src = item["xz_url"]
    pkg = get(src,item["xz_hash"],CACHE / src.rsplit("/",1)[1])
    print("Verified",pkg.name,flush=True)
    with tarfile.open(pkg,"r|xz") as a:
        for entry in a:
            parts=pathlib.PurePosixPath(entry.name).parts[2:]
            if not entry.isfile() or not parts or parts[0] not in ("bin","lib","libexec","etc"): continue
            dst=RUST.joinpath(*parts)
            if not dst.resolve().is_relative_to(RUST.resolve()): raise ValueError("invalid path")
            dst.parent.mkdir(parents=True,exist_ok=True)
            with a.extractfile(entry) as r, dst.open("wb") as w:
                shutil.copyfileobj(r,w)
    print("Ready",pkg.name,flush=True)

if __name__=="__main__":
    with urllib.request.urlopen(BASE+".sha256", timeout=40) as r:
        checksum=r.read().decode().split()[0]
    m=tomllib.loads(get(BASE,checksum,CACHE/f"rust-{VER}.toml").read_text("utf8"))
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        list(pool.map(install,[m['pkg'][k]['target'][TRIPLE] for k in ('cargo','rustc','rust-std','rust-mingw','rustfmt-preview','clippy-preview')]))
