"""Private child of EDEN Carbon in its existing WSL distribution.

The parent supplies the embedded image recipe once, then a small line protocol.
No Docker API, shell, local paths or host input devices are exposed to guests.
"""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import queue
import re
import select
import shutil
import signal
import stat
import subprocess as sp
import sys
import tarfile
import tempfile
import threading
import time

SOCKET = "/run/eden-docker.sock"
DOCKER = ["/usr/bin/docker", "--host=unix://" + SOCKET]
LIMIT = 768 * 1024
LABEL = "local.eden.carbon.recipe"
SESSION_LABEL = "local.eden.carbon.session"
END = threading.Event()
MESSAGES = queue.Queue(maxsize=1)
seats = {}
retiring = set()


def require(ok):
    if not ok:
        raise ValueError()


def receive():
    try:
        while True:
            data = sys.stdin.buffer.readline(256 * 1024)
            if not data or not data.endswith(b"\n"):
                return
            MESSAGES.put_nowait(json.loads(data))
    except Exception:
        pass
    finally:
        END.set()


def send(item):
    sys.stdout.buffer.write(json.dumps(item, separators=(",", ":"), ensure_ascii=True).encode() + b"\n")
    sys.stdout.buffer.flush()


def wait_for_line(child, seconds):
    # No buffered reads past a reply, and no wait forever on a wedged guest.
    deadline = time.monotonic() + seconds
    data = bytearray()
    while not END.is_set() and time.monotonic() < deadline:
        if select.select([child.stdout], [], [], 0.1)[0]:
            part = os.read(child.stdout.fileno(), 65536)
            require(part)
            data.extend(part)
            require(len(data) <= LIMIT)
            if b"\n" in part:
                require(data[-1] == 10 and data.count(10) == 1)
                return json.loads(data)
    raise TimeoutError()


def docker(args, timeout, data=None, output=False):
    # Build input is a tiny in-memory tar, independent of the current directory.
    with sp.Popen(DOCKER + args, stdin=sp.PIPE if data else sp.DEVNULL,
                  stdout=sp.PIPE if output else sp.DEVNULL, stderr=sp.DEVNULL) as child:
        try:
            end = time.monotonic() + timeout
            while not END.is_set() and time.monotonic() < end:
                try:
                    out, _ = child.communicate(input=data, timeout=0.25)
                    return child.returncode, out or b""
                except sp.TimeoutExpired:
                    data = None
            raise TimeoutError()
        finally:
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=2)
                except sp.TimeoutExpired:
                    child.kill()


def check_image():
    global image
    image = None
    status, out = docker(["image", "inspect", "--format",
                          '{{.Id}} {{index .Config.Labels "' + LABEL + '"}}', tag], 12, output=True)
    if status == 0:
        item, label = out.decode("ascii").split()
        require(label == recipe and re.fullmatch(r"sha256:[a-f0-9]{64}", item))
        image = item


def prepare():
    check_image()
    if image is not None:
        return
    require(not seats and shutil.disk_usage("/var/lib").free >= 3 * 1024**3)
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        for name, payload in files.items():
            entry = tarfile.TarInfo(name)
            entry.size = len(payload)
            entry.mode = 0o644
            tar.addfile(entry, io.BytesIO(payload))
    # Ubuntu's docker.io does not require buildx. Limit apt and package unpacking.
    code, _ = docker(["build", "--no-cache", "--force-rm", "--memory=640m",
                      "--memory-swap=640m", "--cpu-period=100000", "--cpu-quota=50000",
                      "--label", LABEL + "=" + recipe, "--tag", tag, "-"], 1200, buf.getvalue())
    require(code == 0)
    check_image()
    require(image is not None)


def remaining(names):
    # Enumerate only our random session. A successful empty listing confirms
    # removal. A failed Docker command cannot be confused with an empty list.
    # This still runs after END is set, unlike the interruptible build helper.
    fmt = '{{.ID}} {{.Names}} {{.Label "' + SESSION_LABEL + '"}}'
    result = sp.run(DOCKER + ["container", "ls", "--all", "--no-trunc",
                    "--filter", "label=" + SESSION_LABEL + "=" + nonce, "--format", fmt],
                    stdin=sp.DEVNULL, stdout=sp.PIPE, stderr=sp.DEVNULL, timeout=2, check=True)
    found = {}
    for row in result.stdout.decode("ascii").splitlines():
        cid, name, label = row.split()
        if name in names:
            require(label == nonce and name not in found and re.fullmatch(r"[a-f0-9]{64}", cid))
            found[name] = cid
    return found


def destroy_many(slots):
    targets = {slot: seats[slot] for slot in slots if slot in seats}
    if not targets:
        return
    names = {name for _, name in targets.values()}
    require(len(names) == len(targets) and all(
        name == "eden-desk-" + nonce + "-" + str(slot) for slot, (_, name) in targets.items()))
    retiring.update(targets)

    # Signal all guests at once. The entire group shares a single deadline
    # even if all eight clients are wedged or still starting.
    for child, _ in targets.values():
        try:
            child.stdin.close()
        except OSError:
            pass
    deadline = time.monotonic() + 1.5
    interrupted = False
    for child, _ in targets.values():
        try:
            child.wait(timeout=max(0, deadline - time.monotonic()))
        except sp.TimeoutExpired:
            interrupted = True
            child.kill()
    deadline = time.monotonic() + 0.5
    for child, _ in targets.values():
        try:
            child.wait(timeout=max(0, deadline - time.monotonic()))
        except sp.TimeoutExpired:
            pass
        finally:
            child.stdout.close()

    # Resolve exact full IDs after closing launchers, so a name cannot be
    # reused between lookup and forced removal. Never remove by prefix.
    if interrupted:
        time.sleep(0.15)
    pending = remaining(names)
    if pending:
        try:
            sp.run(DOCKER + ["container", "rm", "--force", *pending.values()],
                   stdin=sp.DEVNULL, stdout=sp.DEVNULL, stderr=sp.DEVNULL, timeout=4)
        except sp.TimeoutExpired:
            pass
        # A concurrent --rm may have won the race. Check the actual result.
        pending = remaining(names)
    for slot, (child, name) in targets.items():
        if name not in pending and child.poll() is not None:
            del seats[slot]
            retiring.discard(slot)
    # Retain unconfirmed entries for a later status, stop or shutdown. They
    # can no longer accept frames or input and cannot be started a second time.
    require(not retiring.intersection(targets))


def destroy(slot):
    destroy_many((slot,))


def start(slot):
    require(image is not None and slot not in seats)
    # No ports, devices, host mounts, environment passthrough or shared /tmp.
    name = "eden-desk-" + nonce + "-" + str(slot)
    cmd = ["run", "--rm", "-i", "--init", "--pull=never", "--network=none",
           "--read-only", "--security-opt=no-new-privileges", "--cap-drop=ALL",
           "--log-driver=none", "--memory=384m", "--memory-swap=384m",
           "--pids-limit=96", "--cpus=0.25", "--ipc=private", "--shm-size=32m",
           "--user=1000:1000", "--workdir=/home/desk", "--hostname=desk-" + str(slot),
           "--tmpfs=/home/desk:rw,nosuid,nodev,noexec,size=64m,uid=1000,gid=1000,mode=0700",
           "--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=64m,mode=1777",
           "--label=" + SESSION_LABEL + "=" + nonce, "--name", name,
           "--env=EDEN_SLOT=" + str(slot), image]
    for attempt in range(2):
        require(not END.is_set() and slot not in seats)
        child = sp.Popen(DOCKER + cmd, stdin=sp.PIPE, stdout=sp.PIPE, stderr=sp.DEVNULL, bufsize=0)
        seats[slot] = child, name
        try:
            first = wait_for_line(child, 40)
            if first == {"ready": True}:
                return None
            require(first in ({"startup": "display"}, {"startup": "manager"}, {"startup": "background"}))
        except Exception:
            destroy(slot)
            raise
        # Only a transient pre-map failure is retryable. There is no guest
        # input yet. A failed cleanup, cancellation or protocol error aborts.
        destroy(slot)
        if attempt:
            return {"error": True, "startup": first["startup"]}
        require(not END.wait(0.35))


def snapshot():
    destroy_many(slot for slot, (child, _) in seats.items() if slot in retiring or child.poll() is not None)
    return {"installed": image is not None, "running": sorted(seats)}


def process(msg):
    method = msg["op"]
    if method == "status":
        return snapshot()
    if method == "prepare":
        prepare()
        return snapshot()
    if method == "stopAll":
        destroy_many(seats)
        return snapshot()
    slot = msg["slot"]
    require(type(slot) is int and 1 <= slot <= 8)
    if method == "start":
        failure = start(slot)
        if failure is not None:
            return failure
        return snapshot()
    if method == "stop":
        destroy(slot)
        return snapshot()
    require(slot in seats and slot not in retiring and method in ("frame", "input"))
    child, _ = seats[slot]
    body = {"op": method}
    if method == "frame":
        require(type(msg["small"]) is bool)
        body["small"] = msg["small"]
    else:
        body["event"] = msg["event"]
    try:
        line = json.dumps(body, separators=(",", ":")).encode() + b"\n"
        require(len(line) < 4096 and child.stdin.write(line) == len(line))
        reply = wait_for_line(child, 6)
        if method == "input":
            require(reply in ({"ok": True}, {"ok": False}))
        else:
            require(set(reply) == {"jpeg"} and isinstance(reply["jpeg"], str))
            img = base64.b64decode(reply["jpeg"], validate=True)
            require(img.startswith(b"\xff\xd8") and img.endswith(b"\xff\xd9"))
        return reply
    except Exception:
        destroy(slot)
        raise


def serve():
    global image, recipe, tag, files, nonce
    # The Linux identity is checked before invoking Docker, including status.
    require(len(sys.argv) == 3 and os.getuid() == 1000)
    identity, nonce = sys.argv[1:]
    require(all(re.fullmatch(r"[a-f0-9]{32}", value) for value in (identity, nonce)))
    require(Path("/etc/eden-carbon-id").read_text().strip() == identity)
    sock = os.lstat(SOCKET)
    require(stat.S_ISSOCK(sock.st_mode) and sock.st_uid == 0)
    require(not os.path.ismount("/mnt/c"))
    os.umask(0o077)
    for signum in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
        signal.signal(signum, lambda *_: END.set())
    threading.Thread(target=receive, daemon=True).start()
    spec = MESSAGES.get(timeout=10)
    require(set(spec) == {"Dockerfile", "guest.py"})
    files = {k: spec[k].encode() for k in ("Dockerfile", "guest.py")}
    recipe = hashlib.sha256(b"\0".join(files.values())).hexdigest()
    tag = "eden/virtual-desk:" + recipe
    image = None
    with tempfile.TemporaryDirectory(prefix="eden-client-") as config:
        # No account credentials or Docker Desktop context, even when building.
        os.environ["DOCKER_CONFIG"] = config
        os.environ["DOCKER_BUILDKIT"] = "0"
        check_image()
        send(snapshot())
        try:
            while not END.is_set():
                try:
                    msg = MESSAGES.get(timeout=0.2)
                except queue.Empty:
                    continue
                try:
                    result = process(msg)
                except Exception:
                    result = {"error": True}
                send(result)
        finally:
            # One bounded group cleanup, with one final retry if the daemon
            # was starting to shut down or a removal could not be confirmed.
            attempts = 1 if retiring else 2
            for attempt in range(attempts):
                if not seats:
                    break
                try:
                    destroy_many(seats)
                except Exception:
                    if attempt + 1 == attempts:
                        raise


if __name__ == "__main__":
    try:
        serve()
    except Exception:
        sys.exit(1)
