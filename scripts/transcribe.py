"""Decode one bounded in-memory recording at a time. Never log voice or transcripts."""
import io
import json
import os
import sys
from pathlib import Path

import av
import numpy as np
from faster_whisper import WhisperModel
from accelerator import Inference

LIMIT = int(os.getenv("LINGVA_DOCUMENT_MIB", "20")) * 1024 * 1024


def transcribe(data, model, lang):
    formats = {bytes.fromhex("1a45dfa3"): "matroska", b"RIFF": "wav", b"fLaC": "flac", b"OggS": "ogg"}
    fmt = formats.get(data[:4], "mov" if data[4:8] == b"ftyp" else "mp3")
    samples = []
    length = 0

    def append(frame):
        nonlocal length
        length += frame.samples
        if length > 300 * 16000:
            raise ValueError("Audio exceeds five minutes")
        samples.append(frame.to_ndarray().reshape(-1))

    with av.open(io.BytesIO(data), format=fmt, options={"protocol_whitelist": "pipe"}) as audio:
        if len(audio.streams.audio) != 1:
            raise ValueError("Expected one audio track")
        resampler = av.AudioResampler(format="flt", layout="mono", rate=16000)
        for frame in audio.decode(audio=0):
            for converted in resampler.resample(frame):
                append(converted)
        for converted in resampler.resample(None):
            append(converted)

    if not samples:
        raise ValueError("No samples")
    signal = np.concatenate(samples)
    signal -= signal.mean()
    peak = float(np.max(np.abs(signal)))
    if peak > 0.001:
        signal *= min(8.0, 0.92 / peak)
    return model.run(lambda backend: recognize(signal, backend, lang))


def recognize(signal, model, lang):
    if hasattr(model, "generate"):
        from faster_whisper.vad import get_speech_timestamps, VadOptions
        spans = get_speech_timestamps(signal, VadOptions(min_silence_duration_ms=650, speech_pad_ms=450))
        if not spans:
            return {"text": "", "language": lang}
        speech = np.concatenate([signal[s["start"]:s["end"]] for s in spans])
        params = {} if lang == "auto" else {"language": "<|" + lang + "|>"}
        result = model.generate(speech, **params)
        detected = result.language.strip("<|>") if lang == "auto" else lang
        return {"text": str(result).strip(), "language": detected or "auto"}
    segments, info = model.transcribe(
        signal, language=None if lang == "auto" else lang,
        beam_size=int(os.getenv("LINGVA_WHISPER_BEAM", "5")), condition_on_previous_text=False, vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 650, "speech_pad_ms": 450},
    )
    return {"text": " ".join(segment.text.strip() for segment in segments).strip(),
                      "language": info.language, "confidence": float(info.language_probability)}


def load(directory):
    if not (Path(directory) / "tokenizer.json").is_file():
        raise ValueError("Missing local model")
    ov = Path("/home/libretranslate/.local/share/openvino-turbo")
    if not ov.is_dir():
        ov = Path("/models/openvino-turbo")
    intel = None
    if (os.getenv("LINGVA_OPENVINO") == "1" and Path(directory).name == "turbo"
            and (ov / "openvino_encoder_model.xml").is_file()):
        def intel():
            import openvino_genai
            return openvino_genai.WhisperPipeline(str(ov), "GPU",
                                                  CACHE_DIR="/home/libretranslate/.local/cache/lingva-ov-compiled")
    def factory(**device):
        return WhisperModel(directory, **device,
                        cpu_threads=max(1, int(os.getenv("LINGVA_WHISPER_THREADS", "2"))),
                        local_files_only=True)
    return Inference("Whisper", factory, lambda: factory(device="cpu", compute_type="int8"), intel)


def serve(model):
    # One length-prefixed request per turn. Node owns the idle timer and queue.
    stream = sys.stdin.buffer
    while header := stream.readline(64):
        lang, size = header.decode("ascii").split()
        size = int(size)
        if lang not in ("auto", "en", "fr", "it", "es", "de", "pt", "ja", "ko", "zh") or not 0 < size <= LIMIT:
            return
        data = stream.read(size)
        if len(data) != size:
            return
        try:
            print(json.dumps(transcribe(data, model, lang)), flush=True)
        except Exception:
            print("null", flush=True)
        finally:
            del data


if __name__ == "__main__":
    model = load(sys.argv[1])
    if "--worker" in sys.argv:
        serve(model)
    else:
        data = sys.stdin.buffer.read(LIMIT + 1)
        if len(data) > LIMIT:
            sys.exit("Oversized input")
        print(json.dumps(transcribe(data, model, sys.argv[2] if len(sys.argv) > 2 else "auto")))
