"""One foreground NOCA router with synthetic checks and reviewed text plans.

No Windows credential or Windows address enters this interpreter. Its only
outbound HTTP destination is the local NOCA router, never a sandbox target.
"""

import contextlib
import hmac
import http.client
import http.server
import json
import os
import re
import select
import socket
import socketserver
import subprocess
import sys
import tempfile
import threading
import time

HOST = "127.0.0.1"
ROUTER = 8090
PATH = "/v1/chat/completions"
CLI = "/usr/local/bin/noca"
ALIASES = ("noca/planning", "noca/general")
LIMIT = 8192


def _unique(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError
        result[key] = value
    return result


def _invalid(_):
    raise ValueError


def _decode(data):
    value = json.loads(data.decode("utf-8"), object_pairs_hook=_unique, parse_constant=_invalid)
    if not isinstance(value, dict):
        raise ValueError
    return value


def _encode(data):
    return json.dumps(data, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")


def _receive(seconds):
    if not select.select([0], [], [], seconds)[0]:
        raise TimeoutError
    packet = sys.stdin.buffer.readline(LIMIT + 1)
    if not packet.endswith(b"\n") or len(packet) > LIMIT:
        raise EOFError
    return _decode(packet)


def _emit(word, nonce):
    if not re.fullmatch(r"[a-f0-9]{32}", nonce):
        raise ValueError
    sys.stdout.buffer.write((word + " " + nonce + "\n").encode("ascii"))
    sys.stdout.buffer.flush()


def _cli(env, *args, timeout=5):
    result = subprocess.run(
        [CLI, *args], env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, timeout=timeout, check=True,
    )
    if len(result.stdout) > 65536:
        raise ValueError
    return result.stdout


def _healthy(env, process):
    if process.poll() is not None:
        return False
    try:
        state = _decode(_cli(env, "router", "status", "-o", "json", timeout=3))
        return (state["healthy"] is True and state["listen"] == "127.0.0.1:8090"
                and state["routes"] == 2 and state["providers"] == 1)
    except Exception:
        return False


@contextlib.contextmanager
def _router(home, model, secret, port):
    # The ordinary router and its configuration are never stopped or edited.
    # Require a free port, then own one foreground process and a transient HOME.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as check:
        check.bind((HOST, ROUTER))
    env = {
        "HOME": home, "PATH": "/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C",
        "XDG_RUNTIME_DIR": "/run/user/1000",
        "DBUS_SESSION_BUS_ADDRESS": "unix:path=/run/user/1000/bus",
        "DOCKER_HOST": "unix:///run/eden-docker.sock",
        "EDEN_NOCA_TRANSIENT": secret,
    }
    _cli(env, "router", "provider", "create", "--name", "eden-synthetic",
         "--type", "local", "--base-url", "http://127.0.0.1:" + str(port),
         "--api-key-env", "EDEN_NOCA_TRANSIENT")
    for alias in ALIASES:
        _cli(env, "router", "route", "add", "--alias", alias, "--provider", "eden-synthetic",
             "--model", model, "--capability", "chat", "--timeout", "29")
    routes = _decode(_cli(env, "router", "route", "list", "-o", "json"))["routes"]
    if (len(routes) != 2 or {row["alias"] for row in routes} != set(ALIASES)
            or any(row["provider"] != "eden-synthetic" or row["capability"] != "chat"
                   or row["model"] != model for row in routes)):
        raise ValueError
    process = subprocess.Popen(
        [CLI, "router", "start", "--foreground"], env=env,
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        end = time.monotonic() + 10
        while not _healthy(env, process):
            if time.monotonic() > end or process.poll() is not None:
                raise RuntimeError
            time.sleep(0.25)
        yield env, process
    finally:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=2)


class _Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send_error(self, *_args, **_kwargs):
        self._reply(403, {})

    def _reply(self, status, value):
        data = _encode(value)
        self.send_response_only(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Connection", "close")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        relay = self.server
        slot = relay.pending
        auth = self.headers.get("Authorization", "")
        if (not slot or slot.claimed or self.path != PATH or self.headers.defects
                or self.headers.get("Transfer-Encoding") is not None
                or self.headers.get("Content-Encoding") is not None
                or len(self.headers.get_all("Authorization", [])) != 1
                or len(self.headers.get_all("Content-Length", [])) != 1
                or not hmac.compare_digest(auth.encode("latin-1"), relay.authorization)
                or self.headers.get_content_type() != "application/json"):
            return self._reply(403, {})
        length = self.headers.get("Content-Length", "")
        if not re.fullmatch(r"[0-9]{1,4}", length) or not 1 <= int(length) <= LIMIT:
            return self._reply(403, {})
        data = self.rfile.read(int(length))
        body = _decode(data)
        # Compare *after* NOCA has replaced the alias. Reject arbitrary input,
        # forged tool schemas, mismatched text, missing nonce and extra parameters.
        if (len(data) != int(length) or body != slot.expected
                or body.get("user") != slot.nonce or body.get("stream") is not False):
            return self._reply(403, {})
        slot.claimed = True
        _emit("routed", slot.nonce)
        answer = _receive(26)
        if answer.get("nonce") != slot.nonce:
            raise ValueError
        # The launcher emits a minimal checked projection on success. A
        # rejection carries no error text or untrusted response body.
        if answer.get("reject") is True:
            slot.rejected = True
            return self._reply(422, {})
        reply = answer["reply"]
        if not isinstance(reply, dict) or reply["model"] != slot.expected["model"]:
            raise ValueError
        slot.reply = reply
        self._reply(200, reply)


class _Relay(socketserver.TCPServer):
    pending = None

    def __init__(self, secret):
        self.authorization = ("Bearer " + secret).encode("ascii")
        super().__init__((HOST, 0), _Handler)
        self.timeout = 0.1

    def get_request(self):
        conn, peer = super().get_request()
        conn.settimeout(1.0)
        return conn, peer

    def handle_error(self, *_):
        # No client address, request data, auth, exception or trace output.
        pass


class _Slot:
    def __init__(self, packet, model):
        self.nonce = packet["nonce"]
        self.expected = packet["body"]
        self.claimed = self.rejected = False
        self.reply = self.result = None
        slot = packet["slot"]
        if (type(slot) is not int or slot not in (0, 1, 2)
                or not re.fullmatch(r"[a-f0-9]{32}", self.nonce)
                or self.expected.get("model") != model or self.expected.get("user") != self.nonce
                or self.expected.get("max_tokens") != 192
                or self.expected.get("reasoning_effort") != "none"
                or self.expected.get("reasoning_budget") != 0
                or self.expected.get("stream") is not False or self.expected.get("n") != 1):
            raise ValueError
        self.alias = ALIASES[0 if slot == 0 else 1]

    def _admit(self, conn):
        # The original synthetic transport carries no user input.
        pass

    def _send(self):
        conn = http.client.HTTPConnection(HOST, ROUTER, timeout=28)
        try:
            self._admit(conn)
            body = {**self.expected, "model": self.alias}
            conn.request("POST", PATH, _encode(body), {
                "Accept": "application/json", "Content-Type": "application/json", "Connection": "close",
            })
            with conn.getresponse() as response:
                if self.rejected and response.status >= 400:
                    self.result = "rejected"
                elif (response.status == 200 and self.reply is not None
                      and response.headers.get_content_type() == "application/json"
                      and not response.headers.get("Content-Encoding")):
                    data = response.read(LIMIT + 1)
                    if len(data) > LIMIT:
                        raise ValueError
                    value = _decode(data)
                    if (value.get("model") in (self.alias, self.expected["model"])
                            and value.get("choices") == self.reply["choices"]):
                        self.result = "delivered"
        except Exception:
            self.result = None
        finally:
            conn.close()

    def run(self, relay):
        end = time.monotonic() + 29
        relay.pending = self
        worker = threading.Thread(target=self._send, daemon=True)
        worker.start()
        try:
            while worker.is_alive():
                if time.monotonic() >= end or select.select([0], [], [], 0)[0]:
                    raise TimeoutError
                relay.handle_request()
        finally:
            relay.pending = None
        if not self.claimed or not self.result:
            raise ValueError
        _emit(self.result, self.nonce)


def _stream_inode(rows, server, client):
    # The kernel exposes both sides of the TCP session. Only the server
    # side of this exact established connection belongs to the router.
    for count, row in enumerate(rows):
        if count > 32768 or len(row) > 1024:
            raise ValueError
        fields = row.split()
        if (len(fields) >= 10 and fields[1:4] == [server, client, "01"]
                and fields[9].isdigit() and fields[9] != "0"):
            return fields[9]
    return None


def _router_owns(process, port):
    if process.poll() is not None:
        return False
    root = f"/proc/{process.pid}"
    inode = None
    for table, prefix in (("tcp", "0100007F"), ("tcp6", "0000000000000000FFFF00000100007F")):
        try:
            with open(f"{root}/net/{table}", "rt", encoding="ascii") as rows:
                inode = _stream_inode(rows, f"{prefix}:{ROUTER:04X}", f"{prefix}:{port:04X}")
        except FileNotFoundError:
            continue
        if inode:
            break
    if not inode:
        return False
    expected = f"socket:[{inode}]"
    with os.scandir(root + "/fd") as files:
        for count, item in enumerate(files):
            if count > 4096:
                return False
            try:
                if os.readlink(item.path) == expected:
                    return process.poll() is None
            except FileNotFoundError:
                continue
    return False


class _Plan(_Slot):
    def __init__(self, packet, model, process):
        # Separate from tool and image samples. The native caller is the
        # only author of a text request and receives no arbitrary JSON.
        self.process = process
        self.nonce = packet["nonce"]
        self.expected = body = packet["body"]
        self.claimed = self.rejected = False
        self.reply = self.result = None
        self.alias = ALIASES[0]
        if (set(packet) != {"op", "nonce", "body"} or packet["op"] != "plan"
                or not isinstance(self.nonce, str) or not re.fullmatch(r"[a-f0-9]{32}", self.nonce)
                or not isinstance(body, dict)
                or set(body) != {"model", "user", "temperature", "stream", "n", "reasoning_effort",
                                 "reasoning_budget", "max_tokens", "messages"}
                or body["model"] != model or body["user"] != self.nonce
                or body["reasoning_effort"] != "none" or body["stream"] is not False
                or any(type(body[k]) is not int or body[k] != expected for k, expected in
                       (("temperature", 0), ("n", 1), ("reasoning_budget", 0), ("max_tokens", 768)))
                or not isinstance(body["messages"], list) or len(body["messages"]) != 2):
            raise ValueError
        for message, role in zip(body["messages"], ("system", "user")):
            if (not isinstance(message, dict) or set(message) != {"role", "content"}
                    or message["role"] != role or not isinstance(message["content"], str)
                    or not message["content"].strip() or len(message["content"].encode("utf-8")) > 1024):
                raise ValueError

    def _admit(self, conn):
        # Check the *accepted* socket of the foreground process before
        # sending any HTTP bytes. Never reopen on a different listener.
        conn.connect()
        conn.auto_open = 0
        local, peer = conn.sock.getsockname(), conn.sock.getpeername()
        if local[0] != HOST or peer != (HOST, ROUTER):
            raise ValueError
        end = time.monotonic() + 1
        while self.process.poll() is None and time.monotonic() < end:
            if _router_owns(self.process, local[1]):
                return
            time.sleep(0.015)
        raise ValueError


def _main():
    if (sys.platform != "linux" or len(sys.argv) != 3 or sys.argv[0] != "-c"
            or os.geteuid() != 1000 or not sys.flags.isolated or not sys.flags.no_site
            or not sys.dont_write_bytecode or not re.fullmatch(r"[a-f0-9]{32}", sys.argv[1])
            or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}", sys.argv[2])
            or ".." in sys.argv[2]):
        return 2
    with open("/etc/eden-carbon-id", "rb") as marker:
        if marker.read(35).strip() != sys.argv[1].encode("ascii"):
            return 2
    os.umask(0o077)
    first = _receive(5)
    if first.get("op") != "start":
        return 2
    secret = os.urandom(32).hex()
    model = sys.argv[2]
    with tempfile.TemporaryDirectory(prefix="eden-check-", dir="/run/user/1000") as home, \
            _Relay(secret) as relay, _router(home, model, secret, relay.server_address[1]) as (env, process):
        _emit("ready", first["nonce"])
        while process.poll() is None:
            ready = select.select([0, relay], [], [], 0.5)[0]
            if relay in ready:
                # Close queued clients when no particular request is armed.
                conn, _ = relay.get_request()
                conn.close()
            if 0 not in ready:
                continue
            packet = _receive(1)
            if packet.get("op") == "stop":
                return 0
            if packet.get("op") == "sample":
                _Slot(packet, model).run(relay)
            elif packet.get("op") == "plan":
                _Plan(packet, model, process).run(relay)
            elif packet.get("op") == "fixed":
                # Uses only the installed sandbox and the fixed probe route.
                # Never create a target or send model data in this operation.
                ok = False
                try:
                    output = _cli(env, "--config", "/home/eden/.noca/config.yaml",
                                  "router", "probe", "eden-carbon", timeout=45)
                    ok = (b"OK: sandbox -> host-local router -> probe response received" in output
                          and _healthy(env, process))
                except Exception:
                    pass
                _emit("verified" if ok else "unverified", packet["nonce"])
            else:
                return 2
    return 2


if __name__ == "__main__":
    try:
        code = _main()
    except Exception:
        code = 2
    sys.exit(code)
