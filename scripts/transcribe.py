"""Decode one bounded in-memory recording at a time. Never log voice or transcripts."""
import io
import json
import os
import sys
from pathlib import Path

import av
import numpy as np
from faster_whisper import WhisperModel
from accelerator import Inference, whisper_openvino

LIMIT = int(os.getenv("LINGVA_AUDIO_MIB") or os.getenv("LINGVA_DOCUMENT_MIB", "20")) * 1024 * 1024


def transcribe(data, model, lang, progress=None):
    formats = {bytes.fromhex("1a45dfa3"): "matroska", b"RIFF": "wav", b"fLaC": "flac", b"OggS": "ogg"}
    fmt = formats.get(data[:4], "mov" if data[4:8] == b"ftyp" else "mp3")
    samples = []
    results = []
    offset = 0

    def flush(final=False):
        nonlocal offset, samples, lang
        signal = np.concatenate(samples)
        # Cut at the quietest 100 ms near the boundary and keep the tail.
        cut = len(signal)
        if not final:
            energies = np.mean(signal[-80000:].reshape(50, 1600) ** 2, axis=1)
            cut -= 80000 - int(np.argmin(energies)) * 1600 - 800
        samples = [] if final else [signal[cut:].copy()]
        result = recognize_part(signal[:cut], model, lang)
        if result.get("text"):
            if lang == "auto":
                lang = result["language"]
            for word in result.get("words", []):
                word["start"] += offset / 16000
                word["end"] += offset / 16000
            results.append(result)
        offset += cut

    length = 0

    def append(frame):
        nonlocal length
        length += frame.samples
        if length > int(os.getenv("LINGVA_AUDIO_MINUTES", "5")) * 60 * 16000:
            raise ValueError("Audio exceeds configured duration")
        samples.append(frame.to_ndarray().reshape(-1))
        if length - offset >= (60 if hasattr(model, "recognize") else 30) * 16000:
            flush()
            if progress:
                progress(min(99, int(stream.tell() * 100 / len(data))))

    stream = io.BytesIO(data)
    with av.open(stream, format=fmt, options={"protocol_whitelist": "pipe"}) as audio:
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
    flush(True)
    return {"text": " ".join(r["text"] for r in results), "language": lang,
            "words": [w for r in results for w in r.get("words", [])], "duration": length / 16000}


def recognize_part(signal, model, lang):
    signal -= signal.mean()
    peak = float(np.max(np.abs(signal)))
    if peak > 0.001:
        signal *= min(8.0, 0.92 / peak)
    if hasattr(model, "recognize"):
        result = model.recognize(signal, lang)
    else:
        result = model.run(lambda backend: recognize(signal, backend, lang))
    return result


def recognize(signal, model, lang):
    if hasattr(model, "generate"):
        from faster_whisper.vad import get_speech_timestamps, VadOptions
        spans = get_speech_timestamps(signal, VadOptions(min_silence_duration_ms=650, speech_pad_ms=450))
        if not spans:
            return {"text": "", "language": lang}
        params = {} if lang == "auto" else {"language": "<|" + lang + "|>"}
        cues = []
        detected = lang
        for span in spans:
            start, end = span["start"], span["end"]
            result = model.generate(signal[start:end], **params)
            if detected == "auto":
                detected = result.language.strip("<|>") or "auto"
            if str(result).strip():
                cues.append({"text": str(result).strip(), "start": start / 16000, "end": end / 16000})
        return {"text": " ".join(c["text"] for c in cues), "language": detected, "words": cues}
    segments, info = model.transcribe(
        signal, language=None if lang == "auto" else lang,
        beam_size=int(os.getenv("LINGVA_WHISPER_BEAM", "5")), condition_on_previous_text=False, vad_filter=True, word_timestamps=True,
        vad_parameters={"min_silence_duration_ms": 650, "speech_pad_ms": 450},
    )
    segments = list(segments)
    words = [{"text": w.word.strip(), "start": w.start, "end": w.end}
             for segment in segments for w in (segment.words or []) if w.word.strip()]
    return {"text": " ".join(segment.text.strip() for segment in segments).strip(), "words": words,
                      "language": info.language, "confidence": float(info.language_probability)}


def load(directory):
    if directory.startswith("tinyasr:"):
        from tiny_asr import TinyASR
        return TinyASR(directory[8:])
    if not (Path(directory) / "tokenizer.json").is_file():
        raise ValueError("Missing local model")
    ov = whisper_openvino(directory)
    intel = None
    if ov is not None:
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
            def progress(percent):
                print("progress " + str(percent), flush=True)
            print(json.dumps(transcribe(data, model, lang, progress)), flush=True)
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
