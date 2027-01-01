"""Offline Qwen3-TTS worker. One JSON request per line, one MP3 response."""
import base64
import contextlib
import json
import os
import sys

output = sys.stdout
with contextlib.redirect_stdout(sys.stderr):
    import torch
    import lameenc
    import numpy as np
    from qwen_tts import Qwen3TTSModel

    torch.set_num_threads(int(os.getenv("LINGVA_TTS_THREADS", "4")))
    device = os.getenv("LINGVA_QWEN_DEVICE", "cpu")
    model = Qwen3TTSModel.from_pretrained(
        os.environ["LINGVA_QWEN_MODEL"], device_map=device,
        dtype=torch.float32 if device == "cpu" else torch.bfloat16,
        attn_implementation="sdpa", local_files_only=True)
    languages = dict(fr="French", en="English", de="German", es="Spanish",
                     it="Italian", pt="Portuguese", ja="Japanese", ko="Korean",
                     zh="Chinese", ru="Russian")

    for line in sys.stdin:
        try:
            request = json.loads(line)
            audio, rate = model.generate_custom_voice(
                text=request["text"], language=languages[request["lang"]],
                speaker=request["speaker"], max_new_tokens=1536)
            pcm = (np.clip(audio[0], -1, 1) * 32767).astype("<i2").tobytes()
            encoder = lameenc.Encoder()
            encoder.set_channels(1)
            encoder.set_in_sample_rate(rate)
            encoder.set_bit_rate(96)
            encoded = encoder.encode(pcm) + encoder.flush()
            print(base64.b64encode(encoded).decode(), file=output, flush=True)
        except Exception as error:
            print(type(error).__name__, file=sys.stderr)
            print("", file=output, flush=True)
