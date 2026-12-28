"""Read one UTF-8 utterance on stdin and emit mono PCM16 at 24 kHz.

The supervisor locks an isolated embedded Python runtime and three pinned
data files for the lifetime of the worker. No plugin discovery, model fetch,
SSML, WAV cache or system audio device is used here.
"""
import ctypes as ct
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import unicodedata

GRAPH = "8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb"
VOCAB = "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34"
STYLES = {
    "if_sara": ("it", "409b69248798fcdc2542330c76953d230710f19b057e59cb82fdc3c4cf71265c"),
    "im_nicola": ("it", "bc578e510d52a96d6940d46f12e96d7b3df00905dbea075113226d100e6e1ab0"),
    "af_heart": ("en-us", "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b"),
    "am_michael": ("en-us", "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1"),
    "ef_dora": ("es", "f66ec66bd295acb18372e37008533a9a3228483ccd294e7538d5d9294ac9a532"),
    "em_alex": ("es", "27809e9eafdcbcfff90a3016c697568676531de2a2c39cee29c96c7bd6b83e95"),
    # This eSpeak distribution resolves the France voice by its file name.
    "ff_siwis": ("fr", "a35f5675ad08948e326ae75fd0ea16ba5d0042e4f76b5f3d1df77d0a48c54861"),
}
RATE = 24_000
VOICE_SAMPLES = 510
# Tied IPA sequences represented by one symbol in Kokoro's vocabulary.
IPA = dict(zip(("aɪ", "aʊ", "ɔɪ", "oʊ", "əʊ", "eɪ", "dʒ", "dz", "tʃ", "ts", "ss"),
               "IWYOQAʤʣʧʦS"))


def require(ok):
    if not ok:
        raise ValueError("invalid input")


def isolate():
    require(os.name == "nt" and sys.flags.isolated and sys.flags.no_site
            and sys.dont_write_bytecode and sys.maxsize > 2**32)
    for k in ("OMP_NUM_THREADS", "OMP_THREAD_LIMIT", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS",
              "NUMEXPR_NUM_THREADS", "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[k] = "1"
    os.environ["CUDA_VISIBLE_DEVICES"] = "-1"

    def forbid(event, args):
        if event.startswith("socket.") or event in ("subprocess.Popen", "os.system", "os.startfile"):
            raise PermissionError("offline")

    sys.addaudithook(forbid)


def verified(arg, size, expected):
    path = Path(arg)
    require(path.is_absolute() and not str(path).startswith("\\\\") and path.resolve(strict=True) == path)
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_size == size and
            not info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT)
    with path.open("rb") as f:
        require(hashlib.file_digest(f, "sha256").hexdigest() == expected)
    return path


def normal_text(text):
    text = unicodedata.normalize("NFC", text)
    text = text.translate(str.maketrans("’‘“”«»…–—", "''    .,,"))
    text = re.sub(r"[\x00-\x08\x0b-\x1f\x60*#\[\]<>_{}|~=]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    require(any(c.isalnum() for c in text))
    return text


def frontend(lang):
    # eSpeak receives an ASCII path relative to the locked working directory.
    root = Path(sys.executable).parent
    require(root == Path.cwd() == Path(__file__).parent)
    folder = b"site-packages/espeakng_loader"
    library = ct.CDLL(str(root / folder.decode("ascii") / "espeak-ng.dll"))
    library.espeak_Initialize.argtypes = [ct.c_int, ct.c_int, ct.c_char_p, ct.c_int]
    library.espeak_Initialize.restype = ct.c_int
    library.espeak_SetVoiceByName.argtypes = [ct.c_char_p]
    library.espeak_SetVoiceByName.restype = ct.c_int
    library.espeak_TextToPhonemes.argtypes = [ct.POINTER(ct.c_void_p), ct.c_int, ct.c_int]
    library.espeak_TextToPhonemes.restype = ct.c_char_p
    require(library.espeak_Initialize(2, 0, folder, 0x8000) > 0)
    require(library.espeak_SetVoiceByName(lang.encode("ascii")) == 0)
    return library


def phones(lib, text, lang):
    data = ct.create_string_buffer(text.encode("utf-8"))
    pointer = ct.c_void_p(ct.addressof(data))
    chunks = []
    # The IPA tie makes a multi-letter phoneme distinct from two adjacent
    # phonemes. The native API advances the pointer one clause at a time.
    mode = 2 | 0x80 | (ord("^") << 8)
    while pointer.value:
        old = pointer.value
        raw = lib.espeak_TextToPhonemes(ct.byref(pointer), 1, mode)
        require(raw is not None and len(chunks) < 64 and pointer.value != old)
        chunks.append(raw.decode("utf-8"))
    value = re.sub(r"\([a-z-]+\)", "", " ".join(chunks))
    for pair, symbol in IPA.items():
        value = value.replace("^".join(pair), symbol)
    value = value.replace("^", "").replace("g", "ɡ")
    if lang == "en-us":
        value = value.replace("ɜː", "ɜɹ").replace("ɾ", "T").replace("ʔ", "t").replace("ː", "")
    return value.strip()


def tokens(text, lang, vocab):
    lib = frontend(lang)
    # Punctuation is lost by the IPA converter. Preserve it for prosody.
    pieces = re.split(r"((?<!\d)[,.:;!?]+|[,.:;!?]+(?!\d))", text)
    out = []
    for pos, part in enumerate(pieces):
        if pos % 2:
            if out:
                out[-1] += part[-1]
        elif part.strip():
            out.append(phones(lib, part.strip(), lang))
    seq = [vocab[c] for c in " ".join(out).strip() if c in vocab]
    require(1 <= len(seq) <= 1650 and any(t != vocab[" "] for t in seq))
    # Bound the CPU allocator. Split on a clause or word and avoid a tiny
    # trailing block. Extremely long unbroken words are rejected.
    breaks = {vocab[c] for c in ".?!;,"}
    while len(seq) > 230:
        end = next((i + 1 for i in range(209, 99, -1) if seq[i] in breaks), 0)
        if not end:
            end = next((i for i in range(209, 39, -1) if seq[i] == vocab[" "]), 0)
        require(end > 0)
        yield seq[:end]
        seq = seq[end:]
        while seq and seq[0] == vocab[" "]:
            seq = seq[1:]
    if seq:
        yield seq


def render(graph, style_path, batches, speed):
    import numpy as np
    import onnxruntime as ort
    ort.disable_telemetry_events()
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = opt.inter_op_num_threads = 1
    opt.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    opt.enable_cpu_mem_arena = False
    opt.enable_mem_pattern = False
    opt.log_severity_level = 3
    opt.add_session_config_entry("session.intra_op.allow_spinning", "0")
    opt.add_session_config_entry("session.inter_op.allow_spinning", "0")
    session = ort.InferenceSession(str(graph), sess_options=opt, providers=["CPUExecutionProvider"])
    session.disable_fallback()
    require(session.get_providers() == ["CPUExecutionProvider"])
    require({v.name for v in session.get_inputs()} == {"input_ids", "style", "speed"})
    styles = np.fromfile(style_path, dtype="<f4").reshape(VOICE_SAMPLES, 256)
    result = []
    length = 0
    for ids in batches:
        inputs = {
            "input_ids": np.asarray([[0, *ids, 0]], dtype=np.int64),
            "style": styles[len(ids) - 1:len(ids)],
            "speed": np.asarray([speed], dtype=np.float32),
        }
        wave = session.run(None, inputs)[0].reshape(-1).copy()
        length += wave.size
        require(0 < wave.size and length <= 90 * RATE and np.isfinite(wave).all())
        # Soften the edges only, leaving the model's cadence intact.
        n = min(96, wave.size // 2)
        if n:
            window = np.linspace(0, 1, n, dtype=np.float32)
            wave[:n] *= window
            wave[-n:] *= window[::-1]
        result.append(wave)
    require(result)
    audio = np.concatenate(result)
    peak = float(np.max(np.abs(audio)))
    require(peak > 0.0001)
    return np.rint(audio * (30_500 / max(peak, 0.62))).astype("<i2").tobytes()


def main():
    isolate()
    require(len(sys.argv) == 6)
    key, rate, model_file, vocab_file, voice_file = sys.argv[1:]
    require(key in STYLES and rate in {str(i) for i in range(-4, 5)})
    frame = sys.stdin.buffer.read(1521)
    require(0 < len(frame) <= 1520)
    original = frame.decode("utf-8")
    require(len(original) <= 380 and "\x00" not in original)
    text = normal_text(original)
    lang, voice_hash = STYLES[key]
    graph = verified(model_file, 325_532_232, GRAPH)
    table = verified(vocab_file, 3497, VOCAB)
    style = verified(voice_file, VOICE_SAMPLES * 256 * 4, voice_hash)
    vocab = json.loads(table.read_text("utf-8"))["model"]["vocab"]
    groups = list(tokens(text, lang, vocab))
    audio = render(graph, style, groups, 1.0 + int(rate) * 0.065)
    sys.stdout.buffer.write(audio)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Never pass file names, private text or generated audio into logs.
        sys.exit(1)
