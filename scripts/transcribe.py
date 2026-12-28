"""Decode only supported in-memory audio, then run a local Whisper model."""
import io
import sys
from pathlib import Path

import av
import numpy as np
from faster_whisper import WhisperModel

model_dir = Path(sys.argv[1])
if not model_dir.is_dir() or not (model_dir / "tokenizer.json").is_file():
    sys.exit("Missing local model or tokenizer")

data = sys.stdin.buffer.read(16 * 1024 * 1024 + 1)
if len(data) > 16 * 1024 * 1024:
    sys.exit("Oversized input")
formats = {bytes.fromhex("1a45dfa3"): "matroska", b"RIFF": "wav", b"fLaC": "flac", b"OggS": "ogg"}
fmt = formats.get(data[:4], "mov" if data[4:8] == b"ftyp" else "mp3")
samples = []
length = 0


def append(frame):
    global length
    length += frame.samples
    if length > 300 * 16000:
        sys.exit("Audio exceeds five minutes")
    samples.append(frame.to_ndarray().reshape(-1))


with av.open(io.BytesIO(data), format=fmt, options={"protocol_whitelist": "pipe"}) as audio:
    if len(audio.streams.audio) != 1:
        sys.exit("Expected one audio track")
    resampler = av.AudioResampler(format="flt", layout="mono", rate=16000)
    for frame in audio.decode(audio=0):
        for converted in resampler.resample(frame):
            append(converted)
    for converted in resampler.resample(None):
        append(converted)

if not samples:
    sys.exit("No samples")
model = WhisperModel(str(model_dir), device="cpu", compute_type="int8",
                     cpu_threads=2, local_files_only=True)
lang = sys.argv[2] if len(sys.argv) > 2 else "auto"
segments, _ = model.transcribe(np.concatenate(samples), vad_filter=True,
                               language=None if lang == "auto" else lang)
print(" ".join(segment.text.strip() for segment in segments))
