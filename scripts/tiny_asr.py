"""Single-worker binding for TinyASR C API v11, local packs only."""
import ctypes as c
import gzip
import json
import os
from pathlib import Path

P, S, N, I = c.c_void_p, c.c_char_p, c.c_size_t, c.c_uint32


class TinyASR:
    def __init__(self, directory):
        self.root = Path(directory)
        self.lib = lib = c.CDLL(os.getenv("LINGVA_TINYASR_LIB", "/usr/local/lib/libtinyasr.so"))

        def bind(name, result, *args):
            fn = getattr(lib, name)
            fn.argtypes, fn.restype = args, result

        bind("tinyasr_version", I)
        if lib.tinyasr_version() != 11:
            raise ValueError("Incompatible TinyASR library")
        bind("tinylid_load", P, S, N)
        bind("tinylid_set_vad", c.c_int, P, S, N)
        bind("tinylid_detect", c.c_int, P, P, N, S, S, N, P)
        bind("tinyasr_load", P, S, N, S, N, S, N)
        bind("tinyasr_free", None, P)
        bind("tinyasr_set_threads", None, P, I)
        bind("tinyasr_file_new", P, P, S, I, S, N)
        bind("tinyasr_file_push", None, P, P, N)
        bind("tinyasr_file_finish", None, P)
        bind("tinyasr_file_next", S, P)
        bind("tinyasr_file_free", None, P)
        # Load multilingual entries first so dedicated models take priority.
        self.packs = {lang: path for path in sorted(self.root.glob("*.tzf.gz"), key=lambda p: -p.name.count("-"))
                      for lang in path.name.split(".")[0].split("-")}
        self.vad = gzip.decompress((self.root / "silero_vad.onnx.gz").read_bytes())
        lid = gzip.decompress((self.root / "tinylid.bin.gz").read_bytes())
        self.lid = lib.tinylid_load(lid, len(lid))
        if not self.lid or lib.tinylid_set_vad(self.lid, self.vad, len(self.vad)) != 0:
            raise ValueError("Missing language detector")
        self.pack = self.model = None

    def recognize(self, audio, lang):
        lib = self.lib
        if lang == "auto":
            code = c.create_string_buffer(32)
            confidence = c.c_float()
            ok = lib.tinylid_detect(self.lid, audio.ctypes.data, min(len(audio), 960000),
                                    ",".join(self.packs).encode(), code, len(code), c.byref(confidence))
            if ok != 1:
                return {"text": "", "language": lang}
            lang = code.value.decode()
        pack = self.packs[lang]
        error = c.create_string_buffer(512)
        if pack != self.pack:
            lib.tinyasr_free(self.model)
            self.pack = self.model = None
            raw = gzip.decompress(pack.read_bytes())
            self.model = lib.tinyasr_load(raw, len(raw), self.vad, len(self.vad), error, len(error))
            if not self.model:
                raise ValueError(error.value)
            self.pack = pack
            lib.tinyasr_set_threads(self.model, max(1, int(os.getenv("LINGVA_WHISPER_THREADS", "2"))))
        session = lib.tinyasr_file_new(self.model, lang.encode(), 4, error, len(error))
        if not session:
            raise ValueError(error.value)
        words = []

        def drain():
            while chunk := lib.tinyasr_file_next(session):
                words.extend(json.loads(chunk))

        try:
            for start in range(0, len(audio), 160000):
                part = audio[start:start + 160000]
                lib.tinyasr_file_push(session, part.ctypes.data, len(part))
                drain()
            lib.tinyasr_file_finish(session)
            drain()
        finally:
            lib.tinyasr_file_free(session)
        if lang in ("zh", "ja"):
            for word in words:
                word["join"] = True
        text = "".join(("" if w.get("join") else " ") + w["text"] for w in words)
        return {"text": text.strip(), "language": lang, "words": words}
