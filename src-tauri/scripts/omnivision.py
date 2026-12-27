"""EDEN's one-shot, local OmniParser icon detector. Input is RGB bytes, never a path.

Weights: Microsoft OmniParser-v2.0/icon_detect_v3 (MIT), ONNX export by
hjc4869/OmniParser-v2.0-ONNX, revision fb003f610597ceb7acf111fe29c8289e4e3ee8e7.
The runtime includes no graph. EDEN verifies the selected graph independently.
"""

import hashlib
import math
import os
import re
import stat
import sys
from pathlib import Path

MODEL_SHA = "cd605c0633d50be46dba060a763840a065b00bcf9d7ab47e8753e91428109357"
MODEL_BYTES = 116_430_055
MODEL_NAME = "OmniParser-v2.0/icon_detect_v3"
CPU = "CPUExecutionProvider"
STRIDES = (8, 16, 32)
OUTPUTS = [name + str(s) for s in STRIDES for name in ("cls_s", "box_s")]
LIMIT_SIDE, LIMIT_PIXELS, LIMIT_BOXES = 1440, 1_440_000, 256
HEADER = re.compile(rb"EDEN-RGB8/1 ([1-9][0-9]{0,3}) ([1-9][0-9]{0,3}) ([a-f0-9]{64})\n")


class Invalid(Exception):
    """The argument must be a static, non-identifying error code."""


def require(condition, code):
    if not condition:
        raise Invalid(code)


def restrict_process():
    require(os.name == "nt" and sys.flags.isolated and sys.flags.no_site
            and sys.dont_write_bytecode and sys.maxsize > 2**32, "isolation")
    for key in ("OMP_NUM_THREADS", "OMP_THREAD_LIMIT", "OPENBLAS_NUM_THREADS",
                "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS", "BLIS_NUM_THREADS",
                "VECLIB_MAXIMUM_THREADS"):
        os.environ[key] = "1"
    os.environ["CUDA_VISIBLE_DEVICES"] = "-1"

    def forbid(event, args):
        if event.startswith("socket.") or event in ("subprocess.Popen", "os.system", "os.startfile"):
            # platform.uname() in dependencies tolerates a denied hostname query.
            raise PermissionError("isolation")

    sys.addaudithook(forbid)


def read_frame(stream):
    match = HEADER.fullmatch(stream.readline(128))
    require(match is not None, "frame")
    width, height, digest = match.groups()
    w, h = int(width), int(height)
    require(max(w, h) <= LIMIT_SIDE and w * h <= LIMIT_PIXELS, "dimensions")
    data = bytearray(w * h * 3)
    try:
        pos = 0
        with memoryview(data) as view:
            while pos < len(data):
                count = stream.readinto(view[pos:])
                require(count, "frame")
                pos += count
        require(stream.read(1) == b"", "frame")
        actual = hashlib.sha256(data).hexdigest()
        require(actual == digest.decode("ascii"), "input_hash")
        return w, h, actual, data
    except BaseException:
        data[:] = bytes(len(data))
        raise


def read_graph(filename):
    # Caller resolves the entry from EDEN's trusted local registry. Do not accept
    # network paths, redirects, alternate streams, symlinks or junctions.
    import ctypes
    raw = filename.replace("/", "\\")
    if raw.startswith("\\\\?\\"):
        raw = raw[4:]
    require(re.fullmatch(r"[a-zA-Z]:\\[^:]+", raw) and "\0" not in raw, "model_path")
    segments = raw[3:].split("\\")
    require(all(part and part[-1] not in ". " and not os.path.isreserved(part)
                for part in segments) and raw.lower().endswith(".onnx"), "model_path")
    drive_type = ctypes.WinDLL("kernel32", winmode=0x800).GetDriveTypeW
    drive_type.restype = ctypes.c_uint
    drive_type.argtypes = [ctypes.c_wchar_p]
    require(drive_type(raw[:3]) in (2, 3), "model_path")
    path = Path("\\\\?\\" + raw)
    for folder in reversed(path.parents):
        md = folder.lstat()
        require(stat.S_ISDIR(md.st_mode) and not (md.st_file_attributes &
                stat.FILE_ATTRIBUTE_REPARSE_POINT), "model_path")
    md = path.lstat()
    require(stat.S_ISREG(md.st_mode) and not (md.st_file_attributes &
            stat.FILE_ATTRIBUTE_REPARSE_POINT), "model_path")
    with path.open("rb") as stream:
        require(os.fstat(stream.fileno()).st_size == MODEL_BYTES, "model_size")
        graph = stream.read(MODEL_BYTES + 1)
    require(len(graph) == MODEL_BYTES, "model_size")
    require(hashlib.sha256(graph).hexdigest() == MODEL_SHA, "model_hash")
    return graph


def init_session(graph):
    import onnxruntime as ort
    ort.disable_telemetry_events()
    ort.set_default_logger_severity(4)
    import numpy as np
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1
    opts.inter_op_num_threads = 1
    opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
    opts.enable_cpu_mem_arena = False
    opts.enable_mem_pattern = False
    opts.enable_profiling = False
    opts.log_severity_level = 4
    for scope in ("intra_op", "inter_op"):
        opts.add_session_config_entry("session." + scope + ".allow_spinning", "0")
    # Use the very bytes that passed validation, never reopen the file via ORT.
    session = ort.InferenceSession(graph, sess_options=opts, providers=[CPU],
                                   enable_fallback=0, read_config_from_model=0)
    session.disable_fallback()
    require(session.get_providers() == [CPU], "provider")
    inputs = session.get_inputs()
    outputs = session.get_outputs()
    require(len(inputs) == 1 and inputs[0].name == "images" and
            inputs[0].type == "tensor(float)" and len(inputs[0].shape) == 4 and
            len(outputs) == len(OUTPUTS) and {o.name for o in outputs} == set(OUTPUTS) and
            all(o.type == "tensor(float)" for o in outputs), "model_contract")
    return np, session


def geometry(w, h):
    # Manifest uses a 2/3 long side and a 640 minimum. The input cap puts
    # the maximum long side at 960. Very narrow images still have one pixel.
    edge = max(w, h)
    target = max(640, round(edge * 2 / 3))
    rw, rh = max(1, round(w * target / edge)), max(1, round(h * target / edge))
    nw, nh = (rw + 31) // 32 * 32, (rh + 31) // 32 * 32
    return rw, rh, nw, nh, (nw - rw) // 2, (nh - rh) // 2


def encode(np, data, w, h):
    rw, rh, nw, nh, left, top = geometry(w, h)
    source = np.frombuffer(data, dtype=np.uint8).reshape(h, w, 3)
    tensor = np.full((1, 3, nh, nw), 114 / 255, dtype=np.float32)

    def axis(before, after):
        xy = (np.arange(after, dtype=np.float32) + 0.5) * (before / after) - 0.5
        xy = xy.clip(0, before - 1)
        low = xy.astype(np.int32)
        return low, np.minimum(low + 1, before - 1), (xy - low).astype(np.float32)

    x0, x1, dx = axis(w, rw)
    y0, y1, dy = axis(h, rh)
    dx = dx[None, :, None]

    def rows(y):
        a = source[y[:, None], x0[None, :]].astype(np.float32)
        b = source[y[:, None], x1[None, :]].astype(np.float32)
        return a + (b - a) * dx

    # Limit bilinear interpolation temporaries to a small strip.
    for start in range(0, rh, 24):
        end = min(start + 24, rh)
        a = rows(y0[start:end])
        b = rows(y1[start:end])
        rgb = a + (b - a) * dy[start:end, None, None]
        tensor[0, :, top + start:top + end, left:left + rw] = rgb.transpose(2, 0, 1) / 255
    return tensor


def suppress(np, candidates):
    if not candidates:
        return [], False
    left, top, right, bottom, scores = np.concatenate(candidates).T
    sizes = (right - left) * (bottom - top)
    order = np.argsort(-scores, kind="stable")
    boxes = []
    while len(order) and len(boxes) < LIMIT_BOXES:
        i = order[0]
        x, y = math.floor(left[i]), math.floor(top[i])
        boxes.append({"id": len(boxes) + 1, "x": x, "y": y,
                      "width": math.ceil(right[i]) - x, "height": math.ceil(bottom[i]) - y,
                      "score": round(float(scores[i]), 6)})
        rest = order[1:]
        dx = np.minimum(right[rest], right[i]) - np.maximum(left[rest], left[i])
        dy = np.minimum(bottom[rest], bottom[i]) - np.maximum(top[rest], top[i])
        inter = np.maximum(0, dx) * np.maximum(0, dy)
        order = rest[inter <= 0.1 * (sizes[i] + sizes[rest] - inter)]
    return boxes, bool(len(order))


def decode(np, tensors, w, h):
    require(len(tensors) == 6, "output_contract")
    rw, rh, nw, nh, px, py = geometry(w, h)
    candidates = []
    for i, stride in enumerate(STRIDES):
        logits, dist = tensors[2 * i:2 * i + 2]
        for arr, channels in ((logits, 1), (dist, 4)):
            require(arr.shape == (1, channels, nh // stride, nw // stride)
                    and arr.dtype == np.float32 and np.isfinite(arr).all(), "output_contract")
        logits = logits[0, 0]
        yy, xx = np.nonzero(logits > math.log(0.05 / 0.95))
        if not len(xx):
            continue
        scores = 1.0 / (1.0 + np.exp(-logits[yy, xx].astype(np.float64)))
        dl, dt, dr, db = dist[0][:, yy, xx].astype(np.float64)
        x0 = (((xx + 0.5 - dl) * stride - px) * w / rw).clip(0, w)
        y0 = (((yy + 0.5 - dt) * stride - py) * h / rh).clip(0, h)
        x1 = (((xx + 0.5 + dr) * stride - px) * w / rw).clip(0, w)
        y1 = (((yy + 0.5 + db) * stride - py) * h / rh).clip(0, h)
        valid = (x1 > x0) & (y1 > y0)
        if valid.any():
            candidates.append(np.column_stack((x0, y0, x1, y1, scores))[valid])
    return suppress(np, candidates)


def run(argv):
    require(len(argv) == 3 and argv[0] == "--model" and argv[2] in ("--inspect", "--detect"), "usage")
    restrict_process()
    data = tensor = None
    try:
        if argv[2] == "--detect":
            w, h, digest, data = read_frame(sys.stdin.buffer)
        try:
            graph = read_graph(argv[1])
        except OSError:
            raise Invalid("model_path") from None
        try:
            np, session = init_session(graph)
        except (ImportError, OSError):
            raise Invalid("dependencies") from None
        except Invalid:
            raise
        except Exception:
            raise Invalid("session") from None
        del graph
        result = {"ok": True, "schema": 1, "model": MODEL_NAME, "provider": CPU, "sha256": MODEL_SHA}
        if data is not None:
            tensor = encode(np, data, w, h)
            outputs = session.run(OUTPUTS, {"images": tensor})
            boxes, truncated = decode(np, outputs, w, h)
            result.update(width=w, height=h, inputSha256=digest, boxes=boxes, truncated=truncated)
        return result
    finally:
        if data is not None:
            data[:] = bytes(len(data))
        if tensor is not None:
            tensor.fill(0)


def main():
    import json
    try:
        result = run(sys.argv[1:])
    except Invalid as exc:
        result = {"ok": False, "schema": 1, "error": exc.args[0]}
    except MemoryError:
        result = {"ok": False, "schema": 1, "error": "memory"}
    except Exception:
        result = {"ok": False, "schema": 1, "error": "inference"}
    output = json.dumps(result, separators=(",", ":"), allow_nan=False).encode("ascii")
    sys.stdout.buffer.write(output + b"\n")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
