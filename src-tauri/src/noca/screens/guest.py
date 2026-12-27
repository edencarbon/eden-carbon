"""One disposable local desktop. The only transport is the supervisor's pipes."""

import base64
import io
import json
import os
from pathlib import Path
import select
import subprocess
import sys
import time
import unicodedata


WIDTH, HEIGHT = 1024, 640
MAX_BASE64 = 750 * 1024
HOME = Path("/home/desk")
KEYS = {
    "Enter": "Return", "Tab": "Tab",
    "ArrowLeft": "Left", "ArrowRight": "Right", "ArrowUp": "Up",
    "ArrowDown": "Down", "Backspace": "BackSpace", "Delete": "Delete",
    "Home": "Home", "End": "End", "PageUp": "Prior", "PageDown": "Next",
    **{f"F{i}": f"F{i}" for i in range(1, 13)},
}


def point(x, y):
    return type(x) is int and type(y) is int and 0 <= x < WIDTH and 0 <= y < HEIGHT


def deliver(event):
    """Translate a closed set of gestures. Never parse text as xdotool syntax."""
    if not isinstance(event, dict):
        return False
    kind, fields = event.get("type"), event.keys()
    payload = b""
    if kind == "text" and fields == {"type", "text"}:
        text = event["text"]
        if not isinstance(text, str) or not 1 <= len(text) <= 128:
            return False
        if any(unicodedata.category(c) in {"Cc", "Cf", "Cs", "Zl", "Zp"} for c in text):
            return False
        payload = text.encode("utf-8")
        args = ["type", "--clearmodifiers", "--delay", "2", "--file", "-"]
    elif kind == "key" and fields == {"type", "key"}:
        key = event["key"]
        if not isinstance(key, str) or key not in KEYS:
            return False
        args = ["key", "--clearmodifiers", KEYS[key]]
    else:
        x, y = event.get("x"), event.get("y")
        if not point(x, y):
            return False
        args = ["mousemove", str(x), str(y)]
        if kind == "click" and fields == {"type", "x", "y", "button"}:
            button = event["button"]
            if type(button) is not int or button not in (1, 3):
                return False
            args.extend(["click", str(button)])
        elif kind == "scroll" and fields == {"type", "x", "y", "direction"}:
            direction = event["direction"]
            if type(direction) is not int or direction not in (-1, 1):
                return False
            args.extend(["click", "5" if direction == 1 else "4"])
        elif kind == "drag" and fields == {"type", "x", "y", "toX", "toY"}:
            tx, ty = event["toX"], event["toY"]
            if not point(tx, ty):
                return False
            args.extend(["mousedown", "1"])
            for step in range(1, 5):
                args.extend(["sleep", "0.016", "mousemove",
                             str(x + (tx - x) * step // 4), str(y + (ty - y) * step // 4)])
            args.extend(["mouseup", "1"])
        else:
            return False
    subprocess.run(["/usr/bin/xdotool", *args], input=payload, timeout=3, check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return True


def frame(root, small):
    from PIL import Image
    from Xlib import X

    raw = root.get_image(0, 0, WIDTH, HEIGHT, X.ZPixmap, 0xFFFFFFFF)
    if raw.depth != 24 or len(raw.data) != WIDTH * HEIGHT * 4:
        raise RuntimeError()
    image = Image.frombytes("RGB", (WIDTH, HEIGHT), raw.data, "raw", "BGRX")
    if small:
        image = image.resize((320, 200), Image.Resampling.BILINEAR)
    # Keep sharp text at full size. Only a particularly dense image needs
    # another pass to stay within the supervisor's bounded NDJSON message.
    passes = [(78, 2)] if small else [(90, 0), (80, 2), (60, 2), (35, 2)]
    for quality, sampling in passes:
        buffer = io.BytesIO()
        image.save(buffer, "JPEG", quality=quality, subsampling=sampling)
        if 4 * ((buffer.tell() + 2) // 3) <= MAX_BASE64:
            return {"jpeg": base64.b64encode(buffer.getbuffer()).decode("ascii")}
    raise RuntimeError()


def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError()
        result[key] = value
    return result


def respond(root, request):
    if isinstance(request, dict):
        if request.keys() == {"op", "small"} and request["op"] == "frame" and type(request["small"]) is bool:
            return frame(root, request["small"])
        if request.keys() == {"op", "event"} and request["op"] == "input":
            return {"ok": deliver(request["event"])}
    return {"ok": False}


def launch(args, pipe=False):
    return subprocess.Popen(args, cwd=HOME, stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE if pipe else subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, close_fds=True)


def banner(child):
    if not select.select([child.stdout], [], [], 18)[0]:
        raise TimeoutError()
    line = child.stdout.readline(32)
    if not line.endswith(b"\n"):
        raise RuntimeError()
    return line.rstrip(b"\n")


def serve():
    # Reserve stdout for NDJSON. Native libraries, X11 and child processes have
    # no access to the stream used for replies, even if they print diagnostics.
    wire = os.fdopen(os.dup(1), "wb")
    with open(os.devnull, "wb") as silent:
        os.dup2(silent.fileno(), 1)
        os.dup2(silent.fileno(), 2)

    def reply(data):
        wire.write(json.dumps(data, separators=(",", ":")).encode("ascii") + b"\n")
        wire.flush()

    from Xlib import X, display
    from PIL import Image

    Image.init()
    children = []
    phase = "display"
    try:
        server = launch(["/usr/bin/Xvfb", "-displayfd", "1", "-nolisten", "tcp", "-noreset",
                         "-screen", "0", "1024x640x24", "-extension", "GLX"], pipe=True)
        children.append(server)
        number = banner(server)
        if not number.isdigit() or len(number) > 4:
            raise RuntimeError()
        os.environ["DISPLAY"] = ":" + number.decode("ascii")
        connection = display.Display(os.environ["DISPLAY"])
        screen = connection.screen()
        if (screen.width_in_pixels, screen.height_in_pixels, screen.root_depth) != (WIDTH, HEIGHT, 24):
            raise RuntimeError()
        root = screen.root
        phase = "manager"
        config = HOME / "openbox.xml"
        config.write_text(OPENBOX, encoding="utf-8")
        wm = launch(["/usr/bin/openbox", "--config-file", str(config)])
        children.append(wm)
        ready = connection.intern_atom("_NET_SUPPORTING_WM_CHECK")
        deadline = time.monotonic() + 12
        while not root.get_full_property(ready, X.AnyPropertyType):
            if wm.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError()
            time.sleep(0.06)
        phase = "background"
        ui = launch(["/usr/bin/python3", "-I", "-B", "-u", __file__, "--desktop"], pipe=True)
        children.append(ui)
        if banner(ui) != b"mapped":
            raise RuntimeError()
        connection.sync()
        reply({"ready": True})
        phase = None
        while True:
            if not select.select([sys.stdin.buffer], [], [], 1)[0]:
                if any(child.poll() is not None for child in children):
                    return
                continue
            line = sys.stdin.buffer.readline(4097)
            if not line or len(line) > 4096 or not line.endswith(b"\n"):
                return
            if any(child.poll() is not None for child in children):
                return
            request = json.loads(line.decode("utf-8"), object_pairs_hook=unique)
            reply(respond(root, request))
    except Exception:
        # Send a fixed phase on initialisation failure. Never forward a
        # traceback, process output or events from a running desktop.
        if phase:
            reply({"startup": phase})
        raise
    finally:
        for child in reversed(children):
            if child.poll() is None:
                child.terminate()
        wire.close()


OPENBOX = """<openbox_config xmlns="http://openbox.org/3.4/rc">
  <desktops><number>1</number></desktops>
  <theme><name>Onyx</name><titleLayout>LC</titleLayout></theme>
  <focus><focusNew>yes</focusNew><followMouse>no</followMouse></focus>
  <mouse>
    <context name="Client">
      <mousebind button="Left" action="Press"><action name="Focus"/><action name="Raise"/></mousebind>
      <mousebind button="Right" action="Press"><action name="Focus"/><action name="Raise"/></mousebind>
    </context>
    <context name="Titlebar">
      <mousebind button="Left" action="Press"><action name="Focus"/><action name="Raise"/></mousebind>
      <mousebind button="Left" action="Drag"><action name="Move"/></mousebind>
      <mousebind button="Left" action="DoubleClick"><action name="ToggleMaximize"/></mousebind>
    </context>
    <context name="Close">
      <mousebind button="Left" action="Click"><action name="Close"/></mousebind>
    </context>
  </mouse>
</openbox_config>"""


def desktop(slot):
    import stat
    import tempfile
    import tkinter as tk
    from tkinter import messagebox

    bg, panel, line, ink, dim = "#080808", "#171717", "#383838", "#f4f4f4", "#bcbcbc"
    sans, mono = "DejaVu Sans", "DejaVu Sans Mono"
    folder = HOME / "Documents"
    folder.mkdir(mode=0o700, exist_ok=True)
    root = tk.Tk(className="EDEN")
    root.withdraw()
    root.title(f"EDEN Desktop {slot}")
    root.configure(background=bg)
    root.geometry("1024x640+0+0")
    # This window is the background, not an ordinary managed app. Avoid a
    # race with Openbox applying frame extents to the initial full-size map.
    # Editor, documents and terminal remain managed top-level windows.
    root.overrideredirect(True)
    root.wm_attributes("-type", "desktop")
    root.protocol("WM_DELETE_WINDOW", lambda: None)
    background = tk.Canvas(root, width=WIDTH, height=HEIGHT, bg=bg, borderwidth=0, highlightthickness=0)
    background.pack(fill="both", expand=True)

    def text(x, y, value, size=16, color=ink, bold=False, anchor="w"):
        background.create_text(x, y, text=value, anchor=anchor, fill=color,
                               font=(sans, -size, "bold" if bold else "normal"))

    for top in (27, 34, 41):
        background.create_line(42, top + 6, 55, top + 12, 68, top + 6, width=2, fill=ink)
    background.create_line(42, 33, 55, 27, 68, 33, width=2, fill=ink)
    text(82, 40, "EDEN Carbon", 20, bold=True)
    text(982, 40, f"LINUX   /   {slot:02d}", 15, anchor="e")
    background.create_line(42, 78, 982, 78, fill=line)
    text(64, 164, f"Desktop {slot:02d}", 41, bold=True)
    text(66, 212, "Open an app to get started. Your work stays inside this session.", 18, dim)
    background.create_line(42, 553, 982, 553, fill=line)
    text(42, 594, "Temporary storage clears when this desktop stops.", 15, dim)
    text(982, 594, "Offline", 15, ink, anchor="e")

    def button(parent, caption, fn):
        return tk.Button(parent, text=caption, command=fn, bg="#303030", fg=ink,
                         activebackground="#484848", activeforeground="white",
                         font=(sans, -14, "bold"), relief="flat", borderwidth=0,
                         highlightcolor=ink, highlightbackground=panel, highlightthickness=1,
                         cursor="hand2", padx=14, pady=9)

    def window(title, geometry):
        win = tk.Toplevel(root, bg=panel)
        win.title(title)
        win.geometry(geometry)
        win.minsize(360, 240)
        return win

    def editor(path=None):
        body = ""
        if path is not None:
            try:
                # Only small regular UTF-8 documents inside this temporary desktop.
                fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
                with os.fdopen(fd, "rb") as stream:
                    if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
                        raise ValueError()
                    data = stream.read(1024 * 1024 + 1)
                    if len(data) > 1024 * 1024 or b"\x00" in data:
                        raise ValueError()
                    body = data.decode("utf-8")
            except (OSError, ValueError):
                messagebox.showerror("Text editor", "Choose a UTF-8 text file of up to 1 MiB.", parent=root)
                return
        win = window("Text editor", "700x436+162+94")
        bar = tk.Frame(win, bg=panel)
        bar.pack(fill="x", padx=12, pady=10)
        status = tk.StringVar(value=path.name if path else "New note")
        content = tk.Text(win, wrap="word", undo=True, bg="#101010", fg=ink,
                          insertbackground=ink, selectbackground="#484848",
                          selectforeground=ink, borderwidth=0, highlightthickness=0,
                          padx=16, pady=14, font=(mono, -16))
        content.insert("1.0", body)
        content.edit_modified(False)

        def save():
            nonlocal path
            data = content.get("1.0", "end-1c").encode("utf-8")
            if len(data) > 1024 * 1024:
                status.set("Too large. Keep notes under 1 MiB.")
                return False
            try:
                with tempfile.NamedTemporaryFile(dir=folder, delete=False) as tmp:
                    tmp.write(data)
                if path is None:
                    for i in range(1, 1000):
                        candidate = folder / f"Note {i:02d}.txt"
                        try:
                            os.link(tmp.name, candidate)
                        except FileExistsError:
                            continue
                        path = candidate
                        break
                    if path is None:
                        raise OSError()
                else:
                    os.replace(tmp.name, path)
                content.edit_modified(False)
                status.set("Saved in Documents  ·  " + path.name)
                return True
            except OSError:
                status.set("Could not save. Check free space.")
                return False
            finally:
                if "tmp" in locals():
                    Path(tmp.name).unlink(missing_ok=True)

        def close():
            if content.edit_modified():
                decision = messagebox.askyesnocancel(
                    "Text editor", "Save changes in this desktop?", parent=win)
                if decision is None or (decision and not save()):
                    return
            win.destroy()

        button(bar, "Save", save).pack(side="right")
        tk.Label(bar, textvariable=status, font=(sans, -15), bg=panel, fg=dim,
                 anchor="w").pack(side="left", fill="x", expand=True)
        content.pack(fill="both", expand=True, padx=12, pady=(0, 12))
        win.protocol("WM_DELETE_WINDOW", close)
        win.after_idle(content.focus_set)

    def files():
        win = window("Documents  ·  Temporary text files", "544x396+228+108")
        bar = tk.Frame(win, bg=panel)
        bar.pack(fill="x", padx=12, pady=12)
        listing = tk.Listbox(win, bg=bg, fg=ink, font=(sans, -16), selectmode="browse",
                             activestyle="none", highlightthickness=0, relief="flat",
                             selectbackground="#404040", selectforeground=ink, exportselection=False)
        listing.pack(fill="both", expand=True, padx=12, pady=(0, 12))
        choices = []

        def refresh():
            listing.delete(0, "end")
            choices.clear()
            for path in folder.glob("*.txt"):
                if path.name.isprintable() and path.is_file() and not path.is_symlink():
                    choices.append(path)
                if len(choices) >= 1000:
                    break
            choices.sort()
            for path in choices:
                listing.insert("end", path.name)
            if not choices:
                listing.insert("end", "No text files yet. Open a new note.")
            listing.selection_set(0)

        def open_note():
            selected = listing.curselection()
            if selected and choices:
                editor(choices[selected[0]])

        button(bar, "New note", editor).pack(side="left")
        button(bar, "Open", open_note).pack(side="left", padx=6)
        button(bar, "Refresh", refresh).pack(side="right")
        listing.bind("<Double-Button-1>", lambda _: open_note())
        listing.bind("<Return>", lambda _: open_note())
        refresh()

    terminals = []

    def terminal():
        terminals[:] = [child for child in terminals if child.poll() is None]
        if len(terminals) < 4:
            terminals.append(launch(["/usr/bin/xterm", "-title", f"Terminal  ·  Desktop {slot:02d}",
                                     "-fa", mono, "-fs", "11", "-bg", "#101010", "-fg", ink,
                                     "-cr", ink, "-geometry", "78x22+108+96"]))

    actions = [("Text editor", "Write a note", editor), ("Documents", "Browse text files", files),
               ("Terminal", "Open a Linux shell", terminal)]
    for i, (name, subtitle, fn) in enumerate(actions):
        x, y = 64 + i * 304, 278
        tag = "app" + str(i)
        background.create_rectangle(x, y, x + 288, y + 168, fill=panel, outline=line, tags=tag)
        if i == 0:
            background.create_rectangle(x+23, y+23, x+43, y+49, outline=ink, width=2)
            for offset in (32, 39):
                background.create_line(x+27, y+offset, x+39, y+offset, width=2, fill=ink)
        elif i == 1:
            background.create_polygon(x+22, y+25, x+32, y+25, x+36, y+29, x+49, y+29,
                                      x+49, y+46, x+22, y+46, outline=ink, fill=panel, width=2)
        else:
            background.create_line(x+22, y+26, x+32, y+36, x+22, y+46, fill=ink, width=2)
            background.create_line(x+35, y+46, x+48, y+46, fill=ink, width=2)
        text(x+22, y+98, name, 22, bold=True)
        text(x+22, y+131, subtitle, 15, dim)
        text(x+260, y+36, "↗", 22, dim, anchor="e")
        background.addtag_enclosed(tag, x-3, y-3, x+291, y+171)
        background.tag_bind(tag, "<ButtonRelease-1>", lambda _, run=fn: run())
        background.tag_bind(tag, "<Enter>", lambda _: background.configure(cursor="hand2"))
        background.tag_bind(tag, "<Leave>", lambda _: background.configure(cursor=""))

    # Submit the complete geometry before mapping and keep the backdrop below
    # the application windows. Still verify two viewable samples.
    root.update_idletasks()
    root.deiconify()
    root.lower()
    deadline = time.monotonic() + 14
    stable = 0
    while stable < 2:
        root.update()
        if time.monotonic() > deadline:
            raise TimeoutError()
        mapped = root.winfo_viewable() and (root.winfo_width(), root.winfo_height()) == (WIDTH, HEIGHT)
        stable = stable + 1 if mapped else 0
        time.sleep(0.04)
    print("mapped", flush=True)
    root.mainloop()


if __name__ == "__main__":
    try:
        os.umask(0o077)
        slot = os.environ.get("EDEN_SLOT", "")
        if slot not in tuple("12345678") or os.getuid() != 1000:
            raise RuntimeError()
        if sys.argv[1:] == ["--desktop"]:
            desktop(int(slot))
        elif len(sys.argv) == 1:
            serve()
        else:
            raise RuntimeError()
    except Exception:
        sys.exit(1)
