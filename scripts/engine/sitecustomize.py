"""Prevent the local Argos worker from logging translated text at INFO level."""
import logging
import os
import sys
from functools import partial

logging.getLogger("argostranslate.utils").disabled = True

# In a CPU-limited container MiniSBD otherwise creates an ONNX pool sized to
# the whole host. Limit the sentence detector, not the translation beam.
if (os.environ.get("LINGVA_SBD_THREADS") and sys.prefix == "/app/venv"
        and os.environ.get("ARGOS_CHUNK_TYPE") == "MINISBD"):
    import minisbd
    minisbd.SBDetect = partial(minisbd.SBDetect, max_threads=int(os.environ["LINGVA_SBD_THREADS"]))

if sys.prefix == "/app/venv" and os.getenv("LINGVA_MANAGED") == "1":
    import ctranslate2
    from accelerator import translator
    # This interpreter is dedicated to Argos. Defer device probing until after fork.
    ctranslate2.Translator = partial(translator, ctranslate2.Translator, "Argos")
