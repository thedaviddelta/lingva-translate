"""Local Piper worker. Serialize inference to bound memory and CPU use."""
import json
import os
import time
import socketserver
import subprocess
from functools import lru_cache
from pathlib import Path

import onnxruntime as ort
from piper_tts import PiperVoice, SynthesisConfig
from piper_tts.config import PiperConfig

from voice_catalog import PAIRS, selected, model_path
from accelerator import report
SOCKET = Path("/tmp/lingva-piper.sock")


class KoreanSession:
    """SNAP expects one part-of-speech token per phoneme. Use the neutral tag."""
    def __init__(self, session):
        self.session = session

    def run(self, outputs, inputs, *args):
        import numpy as np
        return self.session.run(outputs, {**inputs, "pos": np.zeros_like(inputs["input"])}, *args)

    def __getattr__(self, name):
        return getattr(self.session, name)


@lru_cache(maxsize=2)
def voice(model):
    config = PiperConfig.from_dict(json.loads(model.with_suffix(".onnx.json").read_text()))
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    options.enable_cpu_mem_arena = False
    providers = ort.get_available_providers() if os.getenv("LINGVA_OPENVINO") != "0" else []
    def create(provider):
        names = [provider] if provider == "CPUExecutionProvider" else [provider, "CPUExecutionProvider"]
        return ort.InferenceSession(str(model), sess_options=options, providers=names)

    class Session:
        def __init__(self):
            for name in ("MIGraphXExecutionProvider", "ROCMExecutionProvider", "CUDAExecutionProvider"):
                if name in providers:
                    try:
                        self.inner = create(name)
                        break
                    except Exception:
                        report("Piper", "GPU initialization failed")
            else:
                self.inner = create("CPUExecutionProvider")
            report("Piper", self.inner.get_providers()[0])

        def run(self, *args, **kwargs):
            try:
                return self.inner.run(*args, **kwargs)
            except Exception:
                if self.inner.get_providers()[0] == "CPUExecutionProvider":
                    raise
            self.inner = create("CPUExecutionProvider")
            report("Piper", "CPU")
            return self.inner.run(*args, **kwargs)

        def __getattr__(self, attr):
            return getattr(self.inner, attr)

    session = Session()
    if model.name.startswith("ko_KR-snap"):
        session = KoreanSession(session)
    speaker = PiperVoice(session=session, config=config)
    if model.name.startswith("zh_CN"):
        # Keep inference offline. Piper normally downloads g2pW on first use.
        from piper_tts.phonemize_chinese import ChinesePhonemizer, RbnfEngine
        from pypinyin import lazy_pinyin, Style

        class Mandarin(ChinesePhonemizer):
            def __init__(self):
                self.number_engine = RbnfEngine.for_language("zh")

            def g2p(self, sentence):
                syllables = lazy_pinyin(sentence, style=Style.TONE3, neutral_tone_with_five=True,
                                        errors=lambda chars: list(chars))
                return [[s if s and s[-1] in "12345" else None for s in syllables]]

        speaker._chinese_phonemizer = Mandarin()
    return speaker


def synthesize(lang, text, slow):
    name = selected(lang)
    if not name:
        return b""
    speaker = voice(model_path(name))
    if name.startswith("ko_KR-snap"):
        from jamo import h2j, j2hcj
        text = j2hcj(h2j(text))
    speaker_id = int(name.split(":")[1]) if ":" in name else 0
    config = SynthesisConfig(speaker_id=speaker_id, length_scale=1.28 if slow else 1.0, sentence_silence=0.16, volume=0.9)
    pcm = bytearray()
    for chunk in speaker.synthesize(text, config):
        pcm.extend(chunk.audio_int16_bytes)
        if len(pcm) > 2 * 1024 * 1024:
            return b""
    if not pcm:
        return b""
    return subprocess.run(
        ["lame", "--quiet", "-r", "-s", str(speaker.config.sample_rate / 1000),
         "--bitwidth", "16", "-m", "m", "-b", "80", "-", "-"],
        input=bytes(pcm), check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=5,
    ).stdout


class LocalServer(socketserver.UnixStreamServer):
    last_use = 0

    def service_actions(self):
        if time.monotonic() - self.last_use > 120 and voice.cache_info().currsize:
            voice.cache_clear()


class Speech(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(3)
        try:
            request = json.loads(self.rfile.readline(4096))
            lang, text = request["lang"], request["text"]
            if lang in PAIRS and 0 < len(text) <= 200:
                self.wfile.write(synthesize(lang, text, request.get("slow") is True))
        except Exception as exc:
            # Never include the requested text or model paths in logs.
            print("Local speech unavailable:", type(exc).__name__, flush=True)
        finally:
            self.server.last_use = time.monotonic()


if __name__ == "__main__":
    os.umask(0o077)
    SOCKET.unlink(missing_ok=True)
    with LocalServer(str(SOCKET), Speech) as server:
        server.serve_forever(poll_interval=5)
