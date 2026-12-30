"""Rebuild the reviewed Windows x64 catalog from vendor metadata. Does not fetch binaries."""
import base64, json, re, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from functools import lru_cache

ROOT=Path(__file__).resolve().parents[1]
def fetch(url, head=False):
    req=urllib.request.Request(url,method="HEAD" if head else "GET", headers={"User-Agent":"eden-build-catalog/1"})
    with urllib.request.urlopen(req,timeout=22) as r:
        if head: return int(r.headers["Content-Length"])
        assert r.url.startswith("https://")
        return r.read(12_000_000).decode("utf-8")
def record(code,title,repo,rev,name,source,size,digest,license,terms):
    assert re.fullmatch(r"[a-f0-9]{64}",digest)
    assert re.fullmatch(r"[\w.%-]+",name) and name not in (".","..")
    return dict(code=code,component="package",name=title,repo=repo,revision=rev,file=name,source=source,
        bytes=size,id=digest,license=license,url=terms,format=name.rsplit(".",1)[-1].upper() if "." in name else "ELF",origin="vendor")
@lru_cache(maxsize=32)
def release(repo,rev):
    return json.loads(fetch(f'https://api.github.com/repos/{repo}/releases/tags/{rev}'))
def asset(c,title,repo,rev,name,license,terms=None):
    info=release(repo,rev)
    item=next(a for a in info["assets"] if a["name"]==name)
    assert item["browser_download_url"].startswith("https://github.com/"+repo+"/releases/download/")
    return record(c,title,repo,rev,name,item["browser_download_url"],item["size"],item["digest"].removeprefix('sha256:'),license,terms or 'https://github.com/'+repo+'/tree/'+rev)
def python():
    ver="3.13.17"
    file="python-"+ver+"-embed-amd64.zip"
    url="https://www.python.org/ftp/python/"+ver+"/"+file
    data=json.loads(fetch(url+'.sigstore'))["messageSignature"]["messageDigest"]
    assert data["algorithm"]=="SHA2_256"
    return record('python','Python '+ver+' · Embedded','Python Software Foundation',ver,file,url,fetch(url,True),base64.b64decode(data["digest"]).hex(),"PSF-2.0","https://docs.python.org/3/license.html")
def linux():
    ver="24.04.5"
    file=f"ubuntu-{ver}-wsl-amd64.wsl"
    url=f"https://releases.ubuntu.com/{ver}/"
    digest=next(row.split()[0] for row in fetch(url+"SHA256SUMS").splitlines() if row.endswith("*"+file))
    return record("ubuntu","Ubuntu LTS · WSL2","Canonical",ver,file,url+file,fetch(url+file,True),digest,"Ubuntu · multiple licenses","https://ubuntu.com/legal/intellectual-property-policy")
def torch(flavour):
    ver='2.14.1'
    filename=f'torch-{ver}%2B{flavour}-cp313-cp313-win_amd64.whl'
    html=fetch(f'https://download.pytorch.org/whl/{flavour}/torch/')
    url=next(u for u in re.findall(r'href="([^"]+)"',html) if u.split('#')[0].endswith('/'+filename))
    url,sha=url.split('#sha256=')
    assert url.startswith(('https://download-r2.pytorch.org/','https://download.pytorch.org/'))
    return record("torch-"+flavour,'PyTorch · '+('CPU' if flavour=='cpu' else 'CUDA 13.0'),'PyTorch',ver,filename,url,fetch(url,True),sha,'BSD-3-Clause + third-party licenses','https://github.com/pytorch/pytorch/blob/v'+ver+'/LICENSE')
def pydep(pair):
    name,ver=pair
    data=json.loads(fetch(f"https://pypi.org/pypi/{name}/{ver}/json"))
    options=[a for a in data["urls"] if not a["yanked"] and a["filename"].endswith(("-py3-none-any.whl","-py2.py3-none-any.whl","-cp313-cp313-win_amd64.whl","-cp37-abi3-win_amd64.whl"))]
    assert len(options)==1,(name,len(options))
    a=options[0]
    assert a["url"].startswith("https://files.pythonhosted.org/")
    lic=data['info'].get('license_expression') or (data["info"].get("license") or "See project license").splitlines()[0][:64]
    return record(name,name,"PyPI · "+name,ver,a["filename"],a["url"],a["size"],a['digests']['sha256'],lic,'https://pypi.org/project/'+name+'/'+ver+'/')
if __name__=="__main__":
    entries=[linux(),asset("noca","NVIDIA NOCA CLI","NVIDIA/NOCA","v0.0.2","noca_0.0.2_linux_amd64.tar.gz","Apache-2.0"),
        asset("cosign","Sigstore Cosign","sigstore/cosign","v3.1.3","cosign-linux-amd64","Apache-2.0"),
        asset("ffmpeg","FFmpeg + ffprobe · Essentials","GyanD/codexffmpeg","9.1","ffmpeg-9.1-essentials_build.zip","GPL-3.0","https://www.gyan.dev/ffmpeg/builds/"),
        asset("basalt","Basalt · Windows x64","jesdga95/basalt","v0.12.0","basalt-v0.12.0-windows-x64.zip","MIT"),
        asset("strata","Strata · Windows x64","Niko1221/Strata","v0.2.41","Strata-0.2.41-windows-x64-setup.exe","MIT"),
        python(),torch("cpu"),torch("cu130")]
    # Windows ComfyUI archives use a separate reviewed transfer path in generation/comfypack.
    pins={'filelock':'3.20.3','typing-extensions':'4.15.0','setuptools':'82.0.1','sympy':'1.14.0','networkx':'3.6.1','jinja2':'3.1.6','fsspec':'2026.2.0','mpmath':'1.3.0','markupsafe':'3.0.3'}
    with ThreadPoolExecutor(max_workers=5) as pool:
        entries.extend(pool.map(pydep,pins.items()))
    target=ROOT/'src-tauri'/'components.json'
    # Keep independently reviewed speech and recall pins on catalog refresh.
    # Do not silently drop them or redirect their downloads to new versions.
    separate={
        'whisper':'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b',
        'whisper-tiny':'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21',
        'recall-e5':'0a34067a40f25d3149b36885faa62bee0e5284d0f9edc102acfc00e115d953e8',
        # Voice assets are reviewed separately, like Whisper Tiny. Never choose a moving revision.
        'whisper-turbo':'394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
        'voice-kit':'8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb',
        'kokoro-lexicon':'77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34',
        'kokoro-if-sara':'409b69248798fcdc2542330c76953d230710f19b057e59cb82fdc3c4cf71265c',
        'kokoro-im-nicola':'bc578e510d52a96d6940d46f12e96d7b3df00905dbea075113226d100e6e1ab0',
        'kokoro-af-heart':'d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b',
        'kokoro-am-michael':'1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1',
        'kokoro-ef-dora':'f66ec66bd295acb18372e37008533a9a3228483ccd294e7538d5d9294ac9a532',
        'kokoro-em-alex':'27809e9eafdcbcfff90a3016c697568676531de2a2c39cee29c96c7bd6b83e95',
        'kokoro-ff-siwis':'a35f5675ad08948e326ae75fd0ea16ba5d0042e4f76b5f3d1df77d0a48c54861',
        'espeak-ng':'41f1e08ac9deda2efd1ea9de0b81dab9f5ae3c4b24284f76533d0a7b1dd7abd7',
    }
    checked={e["code"]:e for e in json.loads(target.read_text(encoding="utf-8"))}
    for code,digest in separate.items():
        assert checked[code]["id"]==digest
        entries.append(checked[code])
    # Windows CPython 3.13 wheels from the Basalt 0.12.0 lock file.
    # Jinja2 and MarkupSafe already have shared entries above.
    runtime={
        'colorama':'0.4.6',
        'numpy':'2.5.3',
        'pillow':'13.0.0',
        'psutil':'7.2.2',
        'pypdf':'7.0.1',
        'pyyaml':'6.0.3',
        'regex':'2026.9.10',
        'tqdm':'4.70.1',
        'attrs':'26.1.0',
        'jsonschema':'4.26.0',
        'jsonschema-specifications':'2025.9.1',
        'referencing':'0.37.0',
        'rpds-py':'2026.9.1',
    }
    for name,item in runtime.items():
        entry=pydep((name,item))
        assert checked[name]["id"]==entry["id"], (name,"review wheel digest and managed runtime pin")
        entries.append(entry)
    entries.append(asset("basalt-ffmpeg","Basalt · FFmpeg 9.1 DLL","GyanD/codexffmpeg","9.1",
        "ffmpeg-9.1-full_build-shared.zip","GPL-3.0","https://www.gyan.dev/ffmpeg/builds/"))
    assert len(set(e['id'] for e in entries))==len(entries)
    target.write_text(json.dumps(entries,ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n')
    print(len(entries),'pinned components')
