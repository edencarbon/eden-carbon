"""Install the portable native C compiler locally without running the self-extractor."""
import subprocess
from native import ROOT, CACHE, get
a=get("https://github.com/skeeto/w64devkit/releases/download/v2.12.1/w64devkit-x64-2.12.1.7z.exe",
      "4b83a2d99084cd47a63d7845cfcf6cb21423a2b941ef59f7b17d152d82e3333a",CACHE/"w64devkit-x64-2.12.1.7z.exe")
data=a.read_bytes()
pos=data.rindex(bytes.fromhex("377abcaf271c0004"))
archive=CACHE/"w64devkit.7z"
archive.write_bytes(data[pos:])
if not (ROOT/".local"/"w64devkit"/"bin"/"gcc.exe").exists():
    subprocess.run(["tar.exe","-xf",str(archive),"-C",str(ROOT/".local")],check=True)
