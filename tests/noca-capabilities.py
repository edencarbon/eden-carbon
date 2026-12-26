"""Synthetic NOCA checks. Only --loopback binds a temporary 127.0.0.1 socket."""

import base64
import contextlib
import http.server
import importlib.util
import io
import json
from pathlib import Path
import re
import socket
import socketserver
import struct
import sys
import threading
import unittest
from unittest import mock
import zlib


if __name__ == "__main__" and not (sys.flags.isolated and sys.flags.no_site and sys.dont_write_bytecode):
    raise SystemExit("Use Python -I -S -B")


SOURCE = Path(__file__).resolve().parents[1] / "src-tauri/scripts/noca_capabilities.py"
SPEC = importlib.util.spec_from_file_location("eden_noca_fixture", SOURCE)
probe = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(probe)

MODEL = "fixture/local:synthetic"
LOOPBACK = sys.argv[1:] == ["--loopback"]
PRIVATE = "SYNTHETIC_REPLY_MUST_NOT_ESCAPE"


def tool(code):
    return {
        "id": "test-call", "type": "function",
        "function": {"name": "eden_sample", "arguments": json.dumps({"code": code})},
    }


def completion(calls=None, text=None):
    return {"model": MODEL, "choices": [{
        "index": 0, "finish_reason": "tool_calls" if calls else "stop",
        "message": {"role": "assistant", "tool_calls": calls, "content": text},
    }]}


def encoded(obj):
    return json.dumps(obj).encode("utf-8")


def inspect_request(test, data):
    """Derive the answer only from the actual synthetic HTTP request."""
    test.assertLess(len(data), 4097)
    body = json.loads(data)
    test.assertEqual(body["model"], MODEL)
    test.assertEqual(body["n"], 1)
    test.assertIs(body["stream"], False)
    test.assertEqual(body["temperature"], 0)
    test.assertEqual(len(body["messages"]), 1)
    test.assertEqual(body["messages"][0]["role"], "user")
    content = body["messages"][0]["content"]
    keys = {"model", "temperature", "stream", "n", "messages", "max_tokens"}
    if isinstance(content, str):
        test.assertEqual(set(body), keys | {"tools", "tool_choice"})
        test.assertEqual(body["max_tokens"], 64)
        test.assertEqual(body["tool_choice"], "auto")
        test.assertEqual(len(body["tools"]), 1)
        spec = body["tools"][0]
        test.assertEqual(spec["type"], "function")
        test.assertEqual(spec["function"]["name"], "eden_sample")
        test.assertEqual(spec["function"]["parameters"]["required"], ["code"])
        found = re.fullmatch(r'Call eden_sample once with code "([A-F0-9]{6})"\. No other output\.', content)
        test.assertIsNotNone(found)
        return "tool", found[1]
    test.assertEqual(set(body), keys)
    test.assertEqual(body["max_tokens"], 8)
    test.assertEqual([x["type"] for x in content], ["text", "image_url"])
    test.assertEqual(set(content[1]["image_url"]), {"url"})
    prefix, data = content[1]["image_url"]["url"].split(",", 1)
    test.assertEqual(prefix, "data:image/png;base64")
    png = base64.b64decode(data, validate=True)
    test.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")
    offset = 8
    for kind in (b"IHDR", b"IDAT", b"IEND"):
        size = struct.unpack_from(">I", png, offset)[0]
        test.assertEqual(png[offset+4:offset+8], kind)
        section = png[offset+8:offset+8+size]
        check = struct.unpack_from(">I", png, offset+8+size)[0]
        test.assertEqual(zlib.crc32(kind + section), check)
        if kind == b"IHDR":
            test.assertEqual(struct.unpack(">IIBBBBB", section), (192, 64, 8, 2, 0, 0, 0))
        elif kind == b"IDAT":
            pixels = zlib.decompress(section)
        offset += 12 + size
    test.assertEqual(len(png), offset)
    stride = 192 * 3 + 1
    test.assertEqual(len(pixels), 64 * stride)
    test.assertEqual(pixels[::stride], bytes(64))
    mapping = {b"\xff\0\0": "R", b"\0\xff\0": "G", b"\0\0\xff": "B", b"\xff\xff\0": "Y"}
    colors = ""
    for x in (24, 72, 120, 168):
        start = stride * 32 + 1 + x * 3
        colors += mapping[pixels[start:start+3]]
    return "vision", colors


class Offline(unittest.TestCase):
    def test_exact_arguments_only_and_no_action(self):
        ans = "10ABCD"
        def inspect(result):
            return probe._outcome(encoded(result), "tool", MODEL, ans)
        self.assertEqual(inspect(completion([tool(ans)])), "pass")
        for value in [
            completion([tool("000000")]), completion([tool(ans), tool(ans)]),
            completion(text=ans), completion([tool(ans)], PRIVATE),
        ]:
            self.assertNotEqual(inspect(value), "pass")
        for changed in [
            {"name": "anything_else"}, {"arguments": {"code": ans}},
            {"arguments": json.dumps({"code": ans, "extra": PRIVATE})},
            {"arguments": json.dumps({"code": ans.lower()})},
        ]:
            call = tool(ans)
            call["function"].update(changed)
            self.assertNotEqual(inspect(completion([call])), "pass")
        duplicate = tool(ans)
        duplicate["function"]["arguments"] = '{"code":"wrong","code":"10ABCD"}'
        with self.assertRaises(ValueError):
            inspect(completion([duplicate]))
        for data in [b"{}", b'{"value":NaN}', b'{"duplicate":1,"duplicate":1}', b'{"x":1e999}']:
            if data == b"{}":
                self.assertEqual(probe._outcome(data, "tool", MODEL, ans), "invalid")
            else:
                with self.assertRaises(ValueError):
                    probe._outcome(data, "tool", MODEL, ans)

    def test_picture_and_tool_prompts_are_self_contained_and_bounded(self):
        for purpose in ("tool", "vision"):
            expected, data = probe._payload(purpose, MODEL)
            self.assertEqual(inspect_request(self, data), (purpose, expected))
        answer = "RYGB"
        for text, expected in [
            (answer, "pass"), (" RYGB\n", "pass"), ("RYGB.", "mismatch"),
            ("R Y G B", "mismatch"), ("RGYB", "mismatch"), ("rygb", "mismatch"),
        ]:
            self.assertEqual(probe._outcome(encoded(completion(text=text)), "vision", MODEL, answer), expected)
        obj = completion(text=answer)
        obj["model"] = "unexpected"
        self.assertEqual(probe._outcome(encoded(obj), "vision", MODEL, answer), "invalid")
        for field, value in (("index", False), ("index", 1), ("message", [])):
            obj = completion(text=answer)
            obj["choices"][0][field] = value
            self.assertEqual(probe._outcome(encoded(obj), "vision", MODEL, answer), "invalid")
        deceptive = completion([tool(answer)], answer)
        deceptive["choices"][0]["finish_reason"] = "stop"
        self.assertNotEqual(probe._outcome(encoded(deceptive), "vision", MODEL, answer), "pass")

    def test_invalid_input_and_preflight_revocation_never_connect(self):
        with mock.patch.object(probe.http.client.HTTPConnection, "connect") as connect:
            for port in (True, 80, 1023, 8080, 8090, 65536, "8081"):
                self.assertEqual(probe.check("tool", port, MODEL, lambda: True), "invalid")
            for model in ("", "-opt", "../name", "a" * 161, "name\nother", "x y", "$special"):
                self.assertEqual(probe.check("tool", 8081, model, lambda: True), "invalid")
            self.assertEqual(probe.check("other", 8081, MODEL, lambda: True), "invalid")
            self.assertEqual(probe.check("tool", 8081, MODEL, lambda: False), "unavailable")
            connect.assert_not_called()
        with mock.patch.object(probe.http.client.HTTPConnection, "connect"), \
                mock.patch.object(probe.http.client.HTTPConnection, "request") as post:
            permit = iter([True, False])
            self.assertEqual(probe.check("tool", 8081, MODEL, lambda: next(permit)), "unavailable")
            post.assert_not_called()

    def test_disconnect_timeout_and_errors_do_not_leak_payloads(self):
        for exception, outcome in ((TimeoutError(PRIVATE), "timeout"), (OSError(PRIVATE), "unavailable")):
            with mock.patch.object(probe.http.client.HTTPConnection, "connect", side_effect=exception) as connect:
                self.assertEqual(probe.check("vision", 8081, MODEL, lambda: True), outcome)
                connect.assert_called_once_with()


@unittest.skipUnless(LOOPBACK, "Opt in with --loopback")
class Loopback(unittest.TestCase):
    def exchange(self, purpose, case, outcome):
        requests = []
        failures = []
        test = self

        class Server(socketserver.TCPServer):
            # TCPServer avoids HTTPServer's reverse hostname lookup.
            def handle_error(self, *_):
                failures.append(sys.exc_info()[1])

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_POST(self):
                self.connection.settimeout(2)
                requests.append(self.path)
                test.assertEqual(self.path, "/v1/chat/completions")
                test.assertEqual(self.headers["Host"], "127.0.0.1:" + str(port))
                test.assertEqual(self.headers["Content-Type"], "application/json")
                test.assertEqual(self.headers["Accept"], "application/json")
                test.assertFalse(set(h.lower() for h in self.headers) -
                                 {"host","content-length","content-type","accept","accept-encoding","connection"})
                length = int(self.headers["Content-Length"])
                test.assertTrue(1 <= length <= 4096)
                role, ans = inspect_request(test, self.rfile.read(length))
                test.assertEqual(role, purpose)
                if case == "wrong":
                    ans = "incorrect"
                result = completion([tool(ans)]) if role == "tool" else completion(text=ans)
                if case == "extra":
                    result["choices"][0]["message"]["tool_calls"].append(tool("wrong"))
                if case == "different":
                    result["model"] = "unknown"
                result["unused"] = PRIVATE
                data = encoded(result)
                if case == "broken":
                    data = PRIVATE.encode("ascii")
                if case == "large":
                    data = b" " * 32769 + data
                if case == "duplicate":
                    data = b'{"model":"other",' + data[1:]
                self.send_response({"redirect":307, "reject":422, "auth":401, "busy":429}.get(case,200))
                self.send_header("Content-Type","text/html" if case == "html" else "application/json; charset=utf-8")
                if case == "redirect":
                    self.send_header("Location", "http://127.0.0.1:" + str(port) + "/never-follow")
                if case == "gzip":
                    self.send_header("Content-Encoding","gzip")
                if case == "smuggled":
                    self.send_header("Content-Length", str(len(data)))
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                with contextlib.suppress(BrokenPipeError, ConnectionResetError):
                    self.wfile.write(data)

        # No configurable destination, server program, key or live model.
        with Server(("127.0.0.1", 0), Handler) as server:
            server.timeout = 3
            port = server.server_address[1]
            self.assertNotIn(port, [8080, 8090])
            self.assertGreaterEqual(port, 1024)
            connect = socket.socket.connect
            addresses = []

            def restricted(sock, target):
                addresses.append(target)
                if addresses != [server.server_address]:
                    raise OSError("Only the ephemeral fixture is allowed")
                return connect(sock, target)

            worker = threading.Thread(target=server.handle_request, daemon=True)
            out = io.StringIO()
            worker.start()
            try:
                with mock.patch.object(socket.socket, "connect", restricted), \
                        contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
                    result = probe.check(purpose, port, MODEL, lambda: True)
            finally:
                worker.join(4)
            self.assertFalse(worker.is_alive())
            self.assertEqual(out.getvalue(), "")
            self.assertEqual(failures, [])
            self.assertEqual(addresses, [server.server_address])
            self.assertEqual(requests, ["/v1/chat/completions"])
            self.assertEqual(result, outcome)

    def test_real_wire_format_both_synthetic_questions(self):
        for purpose in ("tool", "vision"):
            for case, outcome in [("good","pass"), ("wrong","mismatch")]:
                with self.subTest(purpose=purpose, case=case):
                    self.exchange(purpose, case, outcome)

    def test_no_retry_redirect_or_raw_reply(self):
        for case, outcome in [
            ("extra","mismatch"), ("reject","rejected"), ("auth","unavailable"),
            ("busy","unavailable"), ("html","invalid"), ("redirect","invalid"),
            ("gzip","invalid"), ("smuggled","invalid"), ("duplicate","invalid"),
            ("broken","invalid"), ("large","invalid"), ("different","invalid"),
        ]:
            with self.subTest(case=case):
                self.exchange("tool", case, outcome)


if __name__ == "__main__":
    if len(sys.argv) > 1 and not LOOPBACK:
        raise SystemExit("Only the optional --loopback flag is accepted")
    unittest.main(argv=[sys.argv[0]], verbosity=2)
