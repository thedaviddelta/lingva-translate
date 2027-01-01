import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import voice_catalog as voices
import nllb_packages


class LocalCatalog(unittest.TestCase):
    def test_translation_and_speech_recognition(self):
        manifest = Path(voices.__file__).with_name("whisper-models.json")
        self.assertEqual(set(json.loads(manifest.read_text())), {"turbo", "tinyasr"})
        self.assertEqual(set(nllb_packages.PACKAGES), {"3.3b"})

    def test_two_distinct_piper_speakers_per_language(self):
        self.assertEqual(set(voices.PAIRS), set("fr de en it es pt ja ko zh".split()))
        models = set()
        for lang, pair in voices.PAIRS.items():
            self.assertEqual(len(pair), 2)
            self.assertNotEqual(*pair)
            for name in pair:
                self.assertTrue(name.startswith(lang + "_"))
                models.add(name.split(":")[0])
        self.assertEqual(models, set(voices.MODELS))

    def test_retired_selection_falls_back_to_installed_voice(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(voices, "ROOT", Path(folder)), \
                patch.object(voices, "BUNDLED", Path(folder)):
            (voices.ROOT / "fr.txt").write_text("fr_FR-tom-medium")
            self.assertIsNone(voices.selected("fr"))
            for ext in (".onnx", ".onnx.json"):
                (voices.ROOT / ("fr_FR-upmc-medium" + ext)).touch()
            self.assertEqual(voices.selected("fr"), "fr_FR-upmc-medium:1")
