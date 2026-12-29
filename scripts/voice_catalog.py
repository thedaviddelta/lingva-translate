"""Pinned Piper models. Multiple speakers can share one downloaded file."""
import json
from pathlib import Path

ROOT = Path("/home/libretranslate/.local/share/lingva-voices")
BUNDLED = Path("/models/piper")
MODELS = json.loads(Path(__file__).with_name("voices.json").read_text())
# Female and male speaker, respectively. A suffix selects a multi-speaker ID.
PAIRS = {
    "fr": ("fr_FR-siwis-medium", "fr_FR-tom-medium"),
    "en": ("en_US-ljspeech-high", "en_US-ryan-medium"),
    "de": ("de_DE-kerstin-medium", "de_DE-thorsten-medium"),
    "it": ("it_IT-paola-medium", "it_IT-riccardo-x_low"),
    "pt": ("pt_BR-helena-medium", "pt_BR-faber-medium"),
    "zh": ("zh_CN-xiao_ya-medium", "zh_CN-chaowen-medium"),
    "ko": ("ko_KR-kss-medium", "ko_KR-snap-medium"),
    "ja": ("ja_JP-hi_fi_captain-medium:0", "ja_JP-hi_fi_captain-medium:1"),
    "es": ("es_ES-sharvard-medium:1", "es_ES-sharvard-medium:0"),
}


def model_path(name):
    key = name.split(":")[0]
    path = ROOT / (key + ".onnx")
    legacy = BUNDLED / path.name
    return legacy if not path.exists() and legacy.is_file() else path


def installed(name):
    path = model_path(name)
    return path.is_file() and path.with_suffix(".onnx.json").is_file()


def selected(lang):
    path = ROOT / (lang + ".txt")
    try:
        name = path.read_text()
    except FileNotFoundError:
        name = ""
    if name in PAIRS[lang] and installed(name):
        return name
    return next((n for n in PAIRS[lang] if installed(n)), None)
