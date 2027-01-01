"""Loopback-only translation worker. No request logs or on-disk translation cache."""
import json
import time
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock
from pathlib import Path

import nllb_packages as packages
import ctranslate2
from accelerator import translator
import sentencepiece
from langdetect import detect, DetectorFactory

DetectorFactory.seed = 0
codes = json.loads((Path(__file__).resolve().parents[1] / "utils/nllbLanguages.json").read_text())
model = sp = loaded = None
last_use = 0


def load(version, folder):
    global model, sp, loaded
    if version == loaded:
        return
    model = sp = loaded = None
    tokenizer = sentencepiece.SentencePieceProcessor(model_file=str(folder / "sentencepiece.bpe.model"))
    model = translator(ctranslate2.Translator, "NLLB", str(folder), device="cpu", compute_type="int8", intra_threads=3)
    sp, loaded = tokenizer, version


# Keep inventory requests responsive while serializing CPU and memory use.
inference = Lock()


class LocalServer(ThreadingHTTPServer):
    def service_actions(self):
        global model, sp, loaded
        if inference.acquire(blocking=False):
            try:
                if loaded and (time.monotonic() - last_use > 90 or not packages.location(loaded)):
                    model = sp = loaded = None
            finally:
                inference.release()


# Keep exact separators for subtitle timing lines, dialogue and paragraphs.
_BOUNDARY = re.compile(r"""(?P<stop>[.!?…。！？؟।॥]+)(?P<close>(?:[ \u00a0\u202f]*»)?["'”’»」』）)\]]*)(?P<gap>[^\S\r\n]*)|[\r\n]+""")
_SHORT = re.compile(r"""(?:\b(?:mr|mrs|ms|dr|prof|sr|jr|st|mme|mlle|m|me|pr|p|fig|no|vs|e\.g|i\.e)|(?<![./])\b(?-i:[A-ZÀ-ÖØ-Þ])|(?<!/)\b(?:[A-Za-z]\.)+[A-Za-z])$""", re.I)


def sentences(text):
    start = 0
    for m in _BOUNDARY.finditer(text):
        end = m.end()
        if m["stop"] is None:
            if start < m.start():
                yield text[start:m.start()]
            yield m.group()
            start = end
            continue
        if end == len(text) or text[end] in "\r\n":
            continue
        if not m["gap"] and not any(c in m["stop"] for c in "。！？।॥"):
            continue
        if m["stop"] == "." and _SHORT.search(text[max(start, m.start()-32):m.start()]):
            continue
        if text[end].islower() and (m["close"] or m["stop"].startswith(("…", ".."))):
            continue
        yield text[start:end]
        start = end
        dash = re.match(r"[—–-][^\S\r\n]+", text[end:end+32])
        if dash:
            yield dash.group()
            start += len(dash.group())
    if start < len(text):
        yield text[start:]


def split_translate(value, source, target):
    if len(value) < 2:
        raise ValueError("Output exceeds token limit")
    mid = len(value) // 2
    boundaries = [m.end() for m in re.finditer(r"[,;:!?，。！？]\s*|\s+", value)
                  if mid // 2 < m.end() < len(value) and m.end() <= mid + mid // 2]
    cut = min(boundaries, key=lambda n: abs(n - mid)) if boundaries else mid
    return translate(value[:cut], source, target) + translate(value[cut:], source, target)


# NLLB can drop the day in expressions such as "demain matin". Only consider
# an alternative when the rest of the English sentence is identical.
_TOMORROW_MORNING = {
    "fr": r"(?<!après-)(?<!après )\bdemain matin\b",
    "de": r"\bmorgen (?:früh|vormittag)\b",
    "it": r"\bdomani mattina\b",
    "es": r"(?<!pasado )\bmañana por la mañana\b",
    "pt": r"(?<!depois de )\bamanhã de manhã\b",
    "zh": r"明天早上|明早",
    "ja": r"明日の朝",
    "ko": r"내일 아침",
}


def preserve_morning(best, alternate):
    if re.search(r"\b(?:tomorrow|yesterday|today)\b", best, re.I):
        return best
    expected, count = re.subn(r"\bin the morning\b", "tomorrow morning", best, flags=re.I)
    return alternate if count == 1 and alternate.casefold() == expected.casefold() else best


def translate(text, source, target):
    if not text.strip() or not any(c.isalpha() for c in text):
        return text
    value = text.strip()
    # Split the original string before inference, never truncate token sequences.
    tokens = sp.encode(value, out_type=str)
    if len(tokens) > 400:
        result = split_translate(value, source, target)
    else:
        pattern = _TOMORROW_MORNING.get(source)
        compare = target == "en" and pattern and re.search(pattern, value, re.I)
        candidates = model.translate_batch(
            [[codes[source], *tokens, "</s>"]], target_prefix=[[codes[target]]],
            beam_size=4, num_hypotheses=2 if compare else 1,
            max_input_length=512, max_decoding_length=512)[0].hypotheses
        output = candidates[0]
        result = split_translate(value, source, target) if len(output) >= 511 else sp.decode(output[1:]).strip()
        if compare and len(candidates) > 1 and max(map(len, candidates)) < 511:
            result = preserve_morning(result, sp.decode(candidates[1][1:]).strip())
        if not result:
            raise ValueError()
    return text.replace(value, result, 1)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, data):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.reply(200, {"languages": len(codes), "versions": [v for v in packages.PACKAGES if packages.location(v)]})

    def do_POST(self):
        with inference:
            self.translate_request()

    def translate_request(self):
        global last_use
        try:
            n = int(self.headers["Content-Length"])
            if not 0 < n <= 1048576:
                raise ValueError()
            data = json.loads(self.rfile.read(n))
            text, src, dst = data["text"], data["source"], data["target"]
            if src == "auto":
                code = detect(text[:5000])
                src = {"zh-cn": "zh", "zh-tw": "zh_HANT", "he": "iw", "tl": "tl"}.get(code, code)
            if src not in codes or dst not in codes:
                raise ValueError()
            version = data.get("version", "3.3b")
            with packages.locked(version) as folder:
                load(version, folder)
                result = text if src == dst else "".join(translate(line, src, dst) for line in sentences(text))
        except Exception:
            return self.reply(422, {})
        finally:
            last_use = time.monotonic()
        self.reply(200, {"translation": result, "info": {"detectedSource": src, "definitions": [], "examples": [], "similar": [], "extraTranslations": []}, "audio": {}})


if __name__ == "__main__":
    LocalServer(("127.0.0.1", 5078), Handler).serve_forever(poll_interval=5)
