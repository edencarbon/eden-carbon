"""Embedded, isolated NOCA capability check. One synthetic request per child."""

import base64
import http.client
import json
import math
import os
import re
import select
import signal
import struct
import sys
import time
import zlib

LIMIT = 32768
FUNCTION = "eden_sample"
PATH = "/v1/chat/completions"
COLORS = (b"\xff\x00\x00", b"\x00\xff\x00", b"\x00\x00\xff", b"\xff\xff\x00")


def _block(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def _picture():
    # Four independently sampled swatches. No filename, metadata or answer
    # hints in the text, and repeated colors are separated by a dark border.
    squares = [n & 3 for n in os.urandom(4)]
    expected = "".join("RGBY"[n] for n in squares)
    gap = b"\x10\x10\x10" * 4
    row = b"".join(gap + COLORS[n] * 40 + gap for n in squares)
    margin = (b"\0" + gap * 48) * 12
    raw = margin + (b"\0" + row) * 40 + margin
    header = struct.pack(">IIBBBBB", 192, 64, 8, 2, 0, 0, 0)
    png = (b"\x89PNG\r\n\x1a\n" + _block(b"IHDR", header)
           + _block(b"IDAT", zlib.compress(raw)) + _block(b"IEND", b""))
    return expected, "data:image/png;base64," + base64.b64encode(png).decode("ascii")


def _payload(purpose, model):
    common = {"model": model, "temperature": 0, "stream": False, "n": 1}
    if purpose == "tool":
        expected = os.urandom(3).hex().upper()
        content = 'Call eden_sample once with code "' + expected + '". No other output.'
        common.update(max_tokens=64, tool_choice="auto", tools=[{
            "type": "function",
            "function": {
                "name": FUNCTION,
                "description": "Return one test code. This function is not executed.",
                "parameters": {
                    "type": "object",
                    "properties": {"code": {"type": "string"}},
                    "required": ["code"],
                    "additionalProperties": False,
                },
            },
        }])
    elif purpose == "vision":
        expected, image = _picture()
        content = [
            {"type": "text", "text": (
                "Identify the four squares from left to right. R = red, G = green, "
                "B = blue, Y = yellow. Colors can repeat. Reply with exactly "
                "four uppercase letters, without spaces or punctuation."
            )},
            {"type": "image_url", "image_url": {"url": image}},
        ]
        common.update(max_tokens=8)
    else:
        raise ValueError
    common["messages"] = [{"role": "user", "content": content}]
    data = json.dumps(common, separators=(",", ":"), allow_nan=False).encode("ascii")
    if len(data) > 4096:
        raise ValueError
    return expected, data


def _unique(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError
        result[key] = value
    return result


def _finite(value):
    number = float(value)
    if not math.isfinite(number):
        raise ValueError
    return number


def _object(text):
    result = json.loads(text, object_pairs_hook=_unique, parse_constant=_finite, parse_float=_finite)
    if not isinstance(result, dict):
        raise ValueError
    return result


def _outcome(data, purpose, model, expected):
    value = _object(data.decode("utf-8"))
    choices = value.get("choices")
    if (value.get("model") != model or not isinstance(choices, list)
            or len(choices) != 1 or not isinstance(choices[0], dict)):
        return "invalid"
    choice = choices[0]
    message = choice.get("message")
    if (type(choice.get("index")) is not int or choice["index"] != 0
            or not isinstance(message, dict) or message.get("role") != "assistant"
            or not isinstance(choice.get("finish_reason"), str)):
        return "invalid"
    if message.get("function_call") is not None or message.get("refusal") not in (None, ""):
        return "mismatch"
    calls = message.get("tool_calls")
    content = message.get("content")
    if purpose == "vision":
        if (choice["finish_reason"] == "stop" and calls in (None, [])
                and isinstance(content, str) and content.strip(" \r\n\t") == expected):
            return "pass"
        return "mismatch"
    if (purpose != "tool" or choice["finish_reason"] != "tool_calls" or content not in (None, "")
            or not isinstance(calls, list) or len(calls) != 1):
        return "mismatch"
    call = calls[0]
    if not isinstance(call, dict) or not isinstance(call.get("function"), dict):
        return "invalid"
    fn = call["function"]
    args = fn.get("arguments")
    if (call.get("type") != "function" or fn.get("name") != FUNCTION
            or not isinstance(call.get("id"), str) or not call["id"].strip()
            or len(call["id"]) > 256 or not isinstance(args, str) or len(args) > 256):
        return "mismatch"
    # Validation only. No dispatch, subsequent tool message, eval or replay.
    return "pass" if _object(args) == {"code": expected} else "mismatch"


def _read(reply, purpose, model, expected):
    if reply.status in (400, 415, 422):
        return "rejected"
    if reply.status != 200:
        return "invalid" if 300 <= reply.status < 400 else "unavailable"
    if reply.headers.defects:
        return "invalid"
    for name in ("Content-Type", "Content-Length", "Content-Encoding", "Transfer-Encoding"):
        if len(reply.headers.get_all(name, [])) > 1:
            return "invalid"
    kind = reply.getheader("Content-Type", "").split(";", 1)[0].strip().lower()
    coding = reply.getheader("Content-Encoding", "identity").lower()
    length = reply.getheader("Content-Length")
    transfer = reply.getheader("Transfer-Encoding")
    if kind != "application/json" or coding != "identity":
        return "invalid"
    if transfer is not None and (length is not None or transfer.lower() != "chunked"):
        return "invalid"
    if length is not None and (not re.fullmatch(r"[0-9]{1,6}", length) or int(length) > LIMIT):
        return "invalid"
    data = reply.read(LIMIT + 1)
    if not data or len(data) > LIMIT or (length is not None and len(data) != int(length)):
        return "invalid"
    return _outcome(data, purpose, model, expected)


def check(purpose, port, model, permitted):
    """Fixed loopback request. Never return server text, error details or image."""
    if (type(port) is not int or not 1024 <= port <= 65535 or port in (8080, 8090)
            or purpose not in ("tool", "vision") or not isinstance(model, str)
            or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}", model)
            or ".." in model):
        return "invalid"
    try:
        expected, data = _payload(purpose, model)
        # http.client uses no ambient proxy, cookie jar or redirect handler.
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=27)
        try:
            if not permitted():
                return "unavailable"
            conn.connect()
            if not permitted():
                return "unavailable"
            conn.request("POST", PATH, body=data, headers={
                "Content-Type": "application/json", "Accept": "application/json",
                "Connection": "close",
            })
            with conn.getresponse() as reply:
                return _read(reply, purpose, model, expected)
        finally:
            conn.close()
    except TimeoutError:
        return "timeout"
    except (ValueError, RecursionError, OverflowError, http.client.HTTPException):
        return "invalid"
    except Exception:
        return "unavailable"


def _main():
    # Reject direct invocation against a random system or login. The fixed,
    # root-owned installation marker is the only identity file we inspect.
    if (sys.platform != "linux" or len(sys.argv) != 5 or sys.argv[0] != "-c"
            or not sys.flags.isolated or not sys.flags.no_site or not sys.dont_write_bytecode
            or os.geteuid() != 1000 or not re.fullmatch(r"[0-9a-f]{32}", sys.argv[1])):
        return 2
    with open("/etc/eden-carbon-id", "rb") as marker:
        if marker.read(35).strip() != sys.argv[1].encode("ascii"):
            return 2
    packet = sys.stdin.buffer.readline(64)
    match = re.fullmatch(rb"([0-9a-f]{32}) ([0-9]{13})\n", packet)
    if not match:
        return 2
    nonce, cutoff = match.groups()
    remaining = min(28, int(cutoff) / 1000 - time.time())
    if remaining <= 0:
        return 2
    deadline = time.monotonic() + remaining

    def permitted():
        return time.monotonic() < deadline and not select.select([0], [], [], 0)[0]

    def expire(*_):
        if not permitted():
            raise TimeoutError

    # End even a slow trickle of bytes and notice a closed launcher pipe.
    signal.signal(signal.SIGALRM, expire)
    signal.setitimer(signal.ITIMER_REAL, 0.2, 0.2)
    try:
        status = check(sys.argv[2], int(sys.argv[3]), sys.argv[4], permitted)
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
    if status not in ("pass", "mismatch", "rejected", "invalid", "timeout", "unavailable"):
        return 2
    sys.stdout.buffer.write(nonce + b" " + status.encode("ascii") + b"\n")
    return 0


if __name__ == "__main__":
    try:
        code = _main()
    except Exception:
        code = 2
    sys.exit(code)
