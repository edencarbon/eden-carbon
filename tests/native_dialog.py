"""Control only the file dialog or top-level window of the spawned EDEN test process."""
import ctypes as c, sys, time
from ctypes import wintypes as w
from pathlib import Path
pid,op=int(sys.argv[1]),sys.argv[2]
u=c.WinDLL('user32',use_last_error=True)
enum=c.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
u.GetWindowThreadProcessId.argtypes=[w.HWND,c.POINTER(w.DWORD)]
u.GetWindowTextW.argtypes=[w.HWND,w.LPWSTR,c.c_int]
u.GetClassNameW.argtypes=[w.HWND,w.LPWSTR,c.c_int]
u.GetDlgCtrlID.argtypes=[w.HWND]
u.EnumWindows.argtypes=[enum,w.LPARAM]
u.EnumChildWindows.argtypes=[w.HWND,enum,w.LPARAM]
u.SendMessageW.argtypes=[w.HWND,w.UINT,w.WPARAM,w.LPARAM]
u.PostMessageW.argtypes=[w.HWND,w.UINT,w.WPARAM,w.LPARAM]
def describe(h):
    name=c.create_unicode_buffer(255)
    typ=c.create_unicode_buffer(128)
    u.GetWindowTextW(h,name,255);u.GetClassNameW(h,typ,128)
    return typ.value,name.value
def ours(h):
    p=w.DWORD()
    u.GetWindowThreadProcessId(h,c.byref(p))
    return p.value==pid
def windows(parent=None):
    out=[]
    def visit(h,x):
        if ours(h):out.append(h)
        return True
    if parent:u.EnumChildWindows(parent,enum(visit),0)
    else:u.EnumWindows(enum(visit),0)
    return out
if op in ('state','unminimize'):
    import json
    own=[h for h in windows() if describe(h)[1]=='EDEN Carbon' and describe(h)[0]!='#32770']
    if len(own)!=1: raise RuntimeError('No unique native EDEN QA window')
    h=own[0]
    u.IsIconic.argtypes=[w.HWND]
    u.IsZoomed.argtypes=[w.HWND]
    u.ShowWindow.argtypes=[w.HWND,c.c_int]
    u.GetClientRect.argtypes=[w.HWND,c.POINTER(w.RECT)]
    u.GetWindowRect.argtypes=[w.HWND,c.POINTER(w.RECT)]
    u.GetWindowLongW.argtypes=[w.HWND,c.c_int]
    a,b=w.RECT(),w.RECT()
    if op=='unminimize' and u.IsIconic(h):u.ShowWindow(h,9)
    if not u.GetClientRect(h,c.byref(a)) or not u.GetWindowRect(h,c.byref(b)):raise RuntimeError('Missing window bounds')
    print(json.dumps(dict(maximized=bool(u.IsZoomed(h)),minimized=bool(u.IsIconic(h)),client=[a.right,a.bottom],outer=[b.right-b.left,b.bottom-b.top],sizing=bool(u.GetWindowLongW(h,-16)&0x00040000))))
    sys.exit(0)
gguf_title='Seleziona un GGUF di provenienza attendibile'
cuda_title='Seleziona i due ZIP CUDA di llama.cpp'
folder_title='Seleziona la cartella dei pacchetti'
folders={'vault':'EDEN · Markdown / Obsidian','vault-out':'EDEN · Markdown / JSON Canvas'}
documents={'document':'Esporta una copia','media-in':'EDEN · Video / Audio','media-out':'EDEN · Export','backup':'Salva backup EDEN','restore':'Apri backup EDEN'}

if op=='close':
    for h in windows():
        if describe(h)[0]=='#32770' and describe(h)[1] in (gguf_title,cuda_title,folder_title,*documents.values(),*folders.values()):
            u.PostMessageW(h,0x0111,2,0)
            time.sleep(.15)
    for h in windows():
        typ,title=describe(h)
        if title in ('EDEN Carbon','EDEN Carbon · Restored copy') and typ!='#32770':
            u.PostMessageW(h,0x10,0,0)
    sys.exit(0)
if op in ('pick','cuda','components',*documents,*folders):
    goal={'pick':gguf_title,'cuda':cuda_title,'components':folder_title,**documents,**folders}[op]
    paths=[Path(v).resolve(strict=op not in documents) for v in sys.argv[3:]]
    assert len(paths)==(2 if op=='cuda' else 1)
    if op in documents:
        target=paths[0]
        if target.parent!=Path('.local/qa/exports').resolve() or target.suffix.lower() not in ('.md','.json','.canvas','.zip','.png','.csv','.wav','.webm','.glb','.obj','.stl','.jpg','.webp','.mp4'): raise ValueError('Invalid QA export path')
        if op=='restore' and not target.is_file():raise ValueError('Test archive absent')
        if op=='media-in' and (not target.is_file() or target.suffix.lower()!='.wav'):raise ValueError('Invalid audio test input')
        if op not in ('restore','media-in') and target.exists():raise ValueError('Existing file')
    elif op in folders:
        assert paths[0].is_dir() and paths[0].parent==Path('.local/qa').resolve() and paths[0].name.startswith('vault-')
    elif op=='components':
        assert paths[0]==Path('.local/qa/approved-packages').resolve() and paths[0].is_dir()
    else:
        assert all(p.is_file() and p.suffix==('.gguf' if op=='pick' else '.zip') for p in paths)
    path=str(paths[0]) if op!='cuda' else ' '.join('"'+str(p)+'"' for p in paths)
    for _ in range(150):
        for h in windows():
            typ,title=describe(h)
            if typ=='#32770' and title==goal:
                fields=[f for f in windows(h) if describe(f)[0]=='Edit' and u.GetDlgCtrlID(f) in (1148,1152,1001)]
                if len(fields)!=1:continue
                time.sleep(.65)
                box=fields[0]
                ok=next((b for b in windows(h) if describe(b)[0]=='Button' and u.GetDlgCtrlID(b)==1),None)
                if not ok:continue
                value=c.create_unicode_buffer(str(path))
                if u.SendMessageW(box,0x000c,0,c.addressof(value)) and ours(h):
                    time.sleep(.18)
                    check=c.create_unicode_buffer(1000)
                    u.SendMessageW(box,0xd,len(check),c.addressof(check))
                    # Windows can finish loading the last-used folder after the
                    # save dialog has appeared. Re-acquire the field, never
                    # accept the name displayed while that folder was loading.
                    if check.value!=str(path):
                        if not ours(h) or not ours(box):raise RuntimeError('File dialog closed early')
                        continue
                    u.PostMessageW(ok,0x00f5,0,0)
                    for _ in range(25):
                        if not ours(h):
                            print(op,'selected in native dialog')
                            sys.exit(0)
                        time.sleep(.1)
                    raise RuntimeError('File dialog still open')
        time.sleep(.1)
    for h in windows():
        if describe(h)[0]=='#32770':
            print('File dialog fields',[(describe(i)[0],u.GetDlgCtrlID(i)) for i in windows(h) if describe(i)[0]=='Edit'])
            u.PostMessageW(h,0x0111,2,0)
    raise RuntimeError('No matching native dialog')
raise ValueError(op)
