"""Assemble the Windows test installer from an explicit allowlist."""
import argparse, hashlib, json, os, re, subprocess, tomllib, zipfile
from pathlib import Path
from native import ROOT,CACHE,get
import uuid
from release_files import checksums, documents, publish_local, inspect, stage_path, _internal

NSIS_HASH="ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8"
NSIS_URL="https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.13/nsis-3.13.zip"
VERSION=json.loads((ROOT/'package.json').read_text('utf-8'))['version']
if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+',VERSION) or not (
    tomllib.loads((ROOT/'src-tauri'/'Cargo.toml').read_text('utf8'))['package']['version']
    == json.loads((ROOT/'src-tauri'/'tauri.conf.json').read_text('utf8'))['version'] == VERSION
):
    raise ValueError('Check app, Cargo and Tauri version numbers')
OUT=ROOT/'release'/('test-'+VERSION)
WORK=ROOT/'.local'
BUILD=Path(os.environ.get("CARGO_TARGET_DIR",WORK/'target'))/'release'
SETUP=OUT/f'EDEN-Carbon-Setup-{VERSION}-x64.exe'
def sha(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def payload(stage, guides):
    engine=ROOT/'src-tauri'/'resources'/'engine'
    result={'EDEN Carbon.exe':BUILD/'eden-carbon.exe','WebView2Loader.dll':BUILD/'WebView2Loader.dll','LICENSE.txt':ROOT/'LICENSE'}
    qa=WORK/'qa'/'instrumented.sha256'
    binary=result['EDEN Carbon.exe']
    if os.environ.get('TAURI_CONFIG') or (qa.is_file() and sha(binary)==qa.read_text("ascii").strip().lower()) or b'--remote-debugging-port=' in binary.read_bytes():
        raise ValueError("A diagnostic build cannot be packaged. Rebuild without overrides.")
    manifest=json.loads((ROOT/'src-tauri'/'engine.lock.json').read_text('utf-8'))
    for name,digest in manifest['files'].items():
        if sha(engine/name)!=digest:raise ValueError('Bad engine file '+name)
        result['engine\\'+name]=engine/name
    from engine import NOTICES
    for name,(_,expected) in NOTICES.items():
        if sha(engine/name)!=expected:raise ValueError('License mismatch '+name)
        result['engine\\'+name]=engine/name
    from engine import VK_DLL
    vk=engine/'vulkan'/'ggml-vulkan.dll'
    if sha(vk)!=VK_DLL:raise ValueError('Bad Vulkan library')
    result['engine\\vulkan\\ggml-vulkan.dll']=vk
    result.update(documents(ROOT, guides))
    for name in ['licenses.txt','inventory.json']:
        result[name]=stage/name
    return result
def compiler():
    archive=get(NSIS_URL,NSIS_HASH,CACHE/'nsis-3.13.zip')
    with zipfile.ZipFile(archive) as z:
        z.extractall(WORK/'nsis')
    return WORK/'nsis'/'nsis-3.13'/'makensis.exe'
def quote(v):
    return str(v).replace('$','$$')
def assemble(lifecycle=False, stage_id=None):
    from notices import collect
    if not lifecycle and OUT.exists():
        inspect(OUT, VERSION)
    stage=stage_path(ROOT,uuid.uuid4().hex if stage_id is None else stage_id)
    run=stage.parent
    run.mkdir(exist_ok=False, parents=True)
    stage.mkdir()
    nsis=compiler()
    collect(stage,BUILD/'WebView2Loader.dll',nsis,VERSION)
    files=payload(stage,run/'guides')
    install=[];delete=[];folders=set()
    for name,path in files.items():
        if not path.is_file() or not re.fullmatch(r'[a-zA-Z0-9_.\\ -]+',name) or '..' in name:raise ValueError(name)
        sub=Path(name).parent
        folder='' if str(sub)=='.' else '\\'+str(sub)
        for parent in Path(name).parents:
            folders.add('' if str(parent)=='.' else '\\'+str(parent))
        install += ['SetOutPath "$INSTDIR\\app.new'+folder+'"',f'File "/oname={path_name(name)}" "{quote(path)}"']
        delete += ['Delete "${base}\\'+name+'"']
    delete+=['RMDir "${base}'+k+'"' for k in sorted(folders,key=len,reverse=True)]
    text='\n'.join(['!macro InstallApp',*install,'!macroend','!macro DeleteApp base',*delete,'!macroend',''])
    (WORK/'payload.nsh').write_text(text,'utf-8-sig')
    manifest=json.dumps({n:{"sha256":sha(p),"bytes":p.stat().st_size} for n,p in files.items()},indent=2)+'\n'
    embedded=WORK/'payload-check.json'
    _internal(embedded, WORK)
    embedded.write_text(manifest,'utf-8',newline='\n')
    dest=WORK/'qa'/'installer-cycle' if lifecycle else stage
    _internal(dest, WORK)
    dest.mkdir(exist_ok=True,parents=True)
    installer=dest/SETUP.name
    args=['/DTEST_INSTALLATION'] if lifecycle else []
    proc=subprocess.run([str(nsis),'/V2','/INPUTCHARSET','UTF8',*args,'/DVERSION='+VERSION,'/DOUTFILE='+quote(installer),'/DHELPER='+quote(BUILD/'prereq.exe'),str(ROOT/'tools'/'windows.nsi')],cwd=ROOT)
    if proc.returncode:raise SystemExit(proc.returncode)
    if embedded.read_text('utf8') != manifest or any(sha(files[n]) != row['sha256'] for n,row in json.loads(manifest).items()):
        raise ValueError('Payload changed while packaging')
    (dest/'payload.json').write_text(manifest,'utf-8',newline='\n')
    print(installer.name,installer.stat().st_size,sha(installer))
    if lifecycle:
        (dest/'test-setup.sha256').write_text(sha(installer)+'\n','ascii')
    else:
        print('Private candidate',run.name,'only. Use tools/release.ps1 for a verified local preview.')
def path_name(name):return Path(name).name
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    action=parser.add_mutually_exclusive_group()
    action.add_argument('--test-installation', action='store_true',help='Use a separate QA registration and shortcut')
    action.add_argument('--stage', metavar='ID', help='Assemble a private candidate without promoting it')
    action.add_argument('--checksum', metavar='ID', help='Write checksums after the candidate passes post-build checks')
    action.add_argument('--promote', metavar='ID', help='Verify the complete candidate again and promote it locally')
    args=parser.parse_args()
    if args.checksum is not None:
        checksums(stage_path(ROOT,args.checksum),VERSION)
    elif args.promote is not None:
        publish_local(ROOT,stage_path(ROOT,args.promote),VERSION)
    else:
        assemble(args.test_installation,args.stage)
