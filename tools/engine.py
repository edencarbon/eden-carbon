"""Stage the pinned CPU engine and optional Vulkan device library, no weights."""
import hashlib, json, zipfile, shutil
from native import ROOT,CACHE,get
BUILD="b13665"
NAME=f"llama-{BUILD}-bin-win-cpu-x64.zip"
SHA="9a0ff002897762f7b34addbd3db21062c21d794197024d5fc8156325374348be"
VK_NAME=f"llama-{BUILD}-bin-win-vulkan-x64.zip"
VK_SHA="c34fe372c6ff1917e379fdc6a6a1577e1fd833064efb4731f43ce807aa79ebd0"
VK_DLL="3e0bee373c4237a9e7d0dba6493fb8ff15c1051023e91400f877c97b7982f64c"
OUT=ROOT/"src-tauri"/"resources"/"engine"
NOTICES = {
    'LICENSE-llama.cpp': ('LICENSE', '94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d'),
    'LICENSE-jsonhpp': ('licenses/LICENSE-jsonhpp', 'c0d068392ea65358b798b8c165103560f06e9e3b38c4ab4e2d8810a7b931af86')
}
def stage():
    OUT.mkdir(exist_ok=True,parents=True)
    file=get(f"https://github.com/ggml-org/llama.cpp/releases/download/{BUILD}/{NAME}",SHA,CACHE/NAME)
    with zipfile.ZipFile(file) as z:
        names=['ggml-base.dll','ggml.dll','libomp.dll','llama-common.dll','llama-server-impl.dll','llama-server.exe','llama.dll','mtmd.dll','LICENSE-LLVM-OpenMP']
        names += [p for p in z.namelist() if p.startswith('ggml-cpu-') and p.endswith('.dll') and '/' not in p]
        for name in names:
            (OUT/name).write_bytes(z.read(name))
    for name,(src,digest) in NOTICES.items():
        path=get(f"https://raw.githubusercontent.com/ggml-org/llama.cpp/{BUILD}/{src}",digest,CACHE/name)
        shutil.copyfile(path,OUT/name)
    obj={"version":BUILD,"archive":NAME,"sha256":SHA,"files":{n:hashlib.sha256((OUT/n).read_bytes()).hexdigest() for n in sorted(names)}}
    lock=ROOT/"src-tauri"/"engine.lock.json"
    if lock.is_file() and json.loads(lock.read_text('utf-8'))!=obj: raise ValueError("Engine manifest mismatch")
    if not lock.exists(): lock.write_text(json.dumps(obj,indent=2)+"\n","utf-8",newline="\n")
    vk=get(f"https://github.com/ggml-org/llama.cpp/releases/download/{BUILD}/{VK_NAME}",VK_SHA,CACHE/VK_NAME)
    with zipfile.ZipFile(vk) as z:
        body=z.read("ggml-vulkan.dll")
        if hashlib.sha256(body).hexdigest()!=VK_DLL:raise ValueError("Vulkan checksum mismatch")
        (OUT/"vulkan").mkdir(exist_ok=True)
        (OUT/"vulkan"/"ggml-vulkan.dll").write_bytes(body)
    print("Verified",len(names),"runtime files",BUILD)

if __name__=="__main__":stage()
