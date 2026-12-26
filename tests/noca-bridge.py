"""Static bridge contract with opt-in ephemeral loopback. Never starts WSL or NOCA."""

import http.client
import http.server
import importlib.util
import io
import json
from pathlib import Path
import select
import socket
import socketserver
import sys
import threading
import types
import unittest
from unittest import mock

if __name__ == "__main__" and not (sys.flags.isolated and sys.flags.no_site and sys.dont_write_bytecode):
    raise SystemExit("Use Python -I -S -B")

SPEC = importlib.util.spec_from_file_location(
    "eden_private_relay", Path(__file__).resolve().parents[1] / "src-tauri/scripts/noca_bridge.py"
)
relay = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(relay)
LOOPBACK = sys.argv[1:] == ["--loopback"]

NONCE = "a" * 32
MODEL = "fixture/only:1"
AUTH = "Bearer synthetic-test-only"
REPLY = {"model": MODEL, "choices": [{"index": 0, "finish_reason": "stop",
                                     "message": {"role": "assistant", "content": "RYGB"}}]}


def sample(slot=0):
    body = {"model": MODEL, "user": NONCE, "n": 1, "temperature": 0, "stream": False,
            "max_tokens": 192, "reasoning_effort": "none", "reasoning_budget": 0,
            "messages": [{"role": "user", "content": "Synthetic transport sample"}]}
    return relay._Slot({"nonce": NONCE, "body": body, "slot": slot}, MODEL)


def plan_packet():
    return {"op": "plan", "nonce": NONCE, "body": {
        "model": MODEL, "user": NONCE, "n": 1, "temperature": 0, "stream": False,
        "max_tokens": 768, "reasoning_effort": "none", "reasoning_budget": 0,
        "messages": [{"role": "system", "content": "Suggest a small plan."},
                     {"role": "user", "content": "Controlla la leggibilità."}]}}


class Offline(unittest.TestCase):
    def invoke(self, slot, body=None, auth=AUTH, path=relay.PATH, headers=""):
        raw = relay._encode(body if body is not None else slot.expected)
        lines = (f"Authorization: {auth}\r\nContent-Type: application/json\r\n"
                 f"Content-Length: {len(raw)}\r\n{headers}\r\n")
        handler = object.__new__(relay._Handler)
        handler.path = path
        handler.headers = http.client.parse_headers(io.BytesIO(lines.encode("ascii")))
        handler.rfile = io.BytesIO(raw)
        handler.server = types.SimpleNamespace(pending=slot, authorization=AUTH.encode("ascii"))
        statuses = []
        handler._reply = lambda n, _: statuses.append(n)
        with mock.patch.object(relay, "_emit") as emit, \
                mock.patch.object(relay, "_receive", return_value={"nonce": NONCE, "reply": REPLY}):
            handler.do_POST()
            self.assertEqual(len(statuses), 1)
            if statuses == [200]:
                emit.assert_called_once_with("routed", NONCE)
            else:
                emit.assert_not_called()
        return statuses[0]

    def test_only_one_reviewed_text_plan_on_the_planning_alias(self):
        plan = relay._Plan(plan_packet(), MODEL, None)
        self.assertEqual(plan.alias, "noca/planning")
        self.assertEqual(relay._decode(relay._encode(plan.expected)), plan.expected)
        for key, value in [("model", "other"), ("max_tokens", 192), ("stream", True),
                           ("tools", []), ("temperature", False), ("messages", []),
                           ("tool_choice", "auto"), ("reasoning_budget", 1)]:
            packet = plan_packet()
            packet["body"][key] = value
            with self.assertRaises(ValueError):
                relay._Plan(packet, MODEL, None)
        for message in [{"role": "user", "content": [{"type": "image_url"}]},
                        {"role": "assistant", "content": "other"},
                        {"role": "user", "content": "x", "tool_calls": []},
                        {"role": "user", "content": "é" * 513}]:
            packet = plan_packet()
            packet["body"]["messages"][1] = message
            with self.assertRaises(ValueError):
                relay._Plan(packet, MODEL, None)
        other = plan_packet()["body"]
        other["messages"][1]["content"] = "Changed goal"
        self.assertEqual(self.invoke(plan, other), 403)
        self.assertFalse(plan.claimed)
        self.assertEqual(self.invoke(plan), 200)
        self.assertEqual(self.invoke(plan), 403)
        with self.assertRaises(ValueError):
            relay._Plan({**plan_packet(), "slot": 0}, MODEL, None)
        with self.assertRaises(ValueError):
            relay._Slot({**plan_packet(), "slot": 0}, MODEL)

    def test_socket_proof_requires_the_reverse_established_stream(self):
        local = "0100007F:1F9A"
        peer = "0100007F:C58D"
        row = f"1: {local} {peer} 01 0:0 00:0 0 1000 0 352655 1 0"
        self.assertEqual(relay._stream_inode([row], local, peer), "352655")
        self.assertIsNone(relay._stream_inode([row], peer, local))
        for bad in [row.replace(" 01 ", " 0A "), row.replace("352655", "0"),
                    row.replace("C58D", "C58E"), row.replace("1F9A", "1F99")]:
            self.assertIsNone(relay._stream_inode([bad], local, peer))
        process = types.SimpleNamespace(pid=888, poll=lambda: None)
        directory = mock.MagicMock()
        directory.__enter__.return_value = [types.SimpleNamespace(path="mock-fd")]
        with mock.patch("builtins.open", mock.mock_open(read_data=row)), \
                mock.patch.object(relay.os, "scandir", return_value=directory), \
                mock.patch.object(relay.os, "readlink", return_value="socket:[352655]"):
            self.assertTrue(relay._router_owns(process, int("C58D", 16)))
        with mock.patch("builtins.open", mock.mock_open(read_data=row)), \
                mock.patch.object(relay.os, "scandir", return_value=directory), \
                mock.patch.object(relay.os, "readlink", return_value="socket:[57]"):
            self.assertFalse(relay._router_owns(process, int("C58D", 16)))

    def test_plan_never_sends_plaintext_before_socket_approval(self):
        slot = relay._Plan(plan_packet(), MODEL, types.SimpleNamespace(poll=lambda: 1))
        with mock.patch.object(relay.http.client, "HTTPConnection") as factory:
            conn = factory.return_value
            conn.sock.getsockname.return_value = (relay.HOST, 30001)
            conn.sock.getpeername.return_value = (relay.HOST, relay.ROUTER)
            slot._send()
            conn.connect.assert_called_once_with()
            self.assertEqual(conn.auto_open, 0)
            conn.request.assert_not_called()
            self.assertIsNone(slot.result)

    def test_exact_slot_nonce_route_and_one_claim(self):
        for slot_no in range(3):
            slot = sample(slot_no)
            self.assertEqual(slot.alias, "noca/planning" if slot_no == 0 else "noca/general")
            self.assertEqual(self.invoke(slot), 200)
            self.assertTrue(slot.claimed)
            self.assertEqual(self.invoke(slot), 403)

    def test_arbitrary_requests_and_unknown_aliases_are_never_passed_to_windows(self):
        slot = sample()
        for bad in [
            {"auth": "Bearer different"}, {"path": "/v1/models"}, {"path": relay.PATH + "?x=1"},
            {"headers": "Authorization: another\r\n"},
            {"headers": "Transfer-Encoding: chunked\r\n"},
            {"headers": "Content-Encoding: gzip\r\n"},
            {"headers": "Content-Length: 40\r\n"},
        ]:
            self.assertEqual(self.invoke(slot, **bad), 403)
        for key, value in [("model", "other"), ("user", "b" * 32), ("n", 2),
                           ("max_tokens", 128), ("stream", True), ("tools", []), ("messages", [])]:
            self.assertEqual(self.invoke(slot, {**slot.expected, key: value}), 403)
        self.assertFalse(slot.claimed)
        with self.assertRaises(ValueError):
            relay._decode(b'{"model":"wrong","model":"fixture"}')
        with self.assertRaises(ValueError):
            sample(3)


@unittest.skipUnless(LOOPBACK, "Opt in with --loopback")
class Loopback(unittest.TestCase):
    def roundtrip(self, n, tamper=False):
        slot = (relay._Plan(plan_packet(), MODEL, types.SimpleNamespace(poll=lambda: None))
                if n == "plan" else sample(n))
        acks = []
        calls = []
        failures = []
        test = self

        class Server(socketserver.TCPServer):
            def handle_error(self, *_):
                failures.append(sys.exc_info()[1])

        class Router(http.server.BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_POST(self):
                self.connection.settimeout(2)
                test.assertEqual(self.path, relay.PATH)
                test.assertIsNone(self.headers.get("Authorization"))
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                test.assertEqual(body["model"], slot.alias)
                body["model"] = "other" if tamper else MODEL
                conn = http.client.HTTPConnection(*provider.server_address, timeout=2)
                try:
                    conn.request("POST", relay.PATH, relay._encode(body), {
                        "Authorization": AUTH, "Content-Type": "application/json",
                    })
                    with conn.getresponse() as response:
                        data = response.read(8193)
                        self.send_response(response.status)
                        self.send_header("Content-Type", "application/json")
                        self.send_header("Content-Length", str(len(data)))
                        self.end_headers()
                        self.wfile.write(data)
                finally:
                    conn.close()

        real_connect = socket.socket.connect
        real_select = select.select

        def limited(sock, target):
            calls.append(target)
            expected = [router.server_address, provider.server_address]
            if calls != expected[:len(calls)]:
                raise OSError("Only the two synthetic ephemeral listeners are allowed")
            return real_connect(sock, target)

        def select_stdin(read, write, error, timeout):
            if read == [0]:
                return ([], [], [])
            return real_select(read, write, error, timeout)

        with relay._Relay("synthetic-test-only") as provider, Server((relay.HOST, 0), Router) as router:
            router.timeout = 3
            for host, port in (router.server_address, provider.server_address):
                self.assertEqual(host, "127.0.0.1")
                self.assertNotIn(port, [8080, 8082, 8090])
            worker = threading.Thread(target=router.handle_request, daemon=True)
            with mock.patch.object(relay, "ROUTER", router.server_address[1]), \
                    mock.patch.object(relay, "_router_owns", return_value=True), \
                    mock.patch.object(socket.socket, "connect", limited), \
                    mock.patch.object(relay.select, "select", select_stdin), \
                    mock.patch.object(relay, "_emit", lambda *args: acks.append(args)), \
                    mock.patch.object(relay, "_receive", return_value={"nonce": NONCE, "reply": REPLY}):
                worker.start()
                try:
                    if tamper:
                        with self.assertRaises(ValueError):
                            slot.run(provider)
                    else:
                        slot.run(provider)
                finally:
                    worker.join(4)
            self.assertFalse(worker.is_alive())
            self.assertEqual(failures, [])
            self.assertIsNone(provider.pending)
            self.assertEqual(calls, [router.server_address, provider.server_address])
            self.assertEqual(acks, [] if tamper else [("routed", NONCE), ("delivered", NONCE)])

    def test_both_aliases_and_wrong_rewrite(self):
        for slot in (0, 1, 2):
            self.roundtrip(slot)
        self.roundtrip(0, True)
        self.roundtrip("plan")
        self.roundtrip("plan", True)


if __name__ == "__main__":
    if len(sys.argv) > 1 and not LOOPBACK:
        raise SystemExit("Only the optional --loopback flag is accepted")
    unittest.main(argv=[sys.argv[0]], verbosity=2)
