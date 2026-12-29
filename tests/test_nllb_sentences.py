"""Run with python tests/test_nllb_sentences.py. No model files required."""
import importlib.util
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

path = Path(__file__).resolve().parents[1] / "scripts" / "nllb.py"
spec = importlib.util.spec_from_file_location("worker", path)
worker = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {name: MagicMock() for name in ("ctranslate2", "sentencepiece", "langdetect")}), \
        patch("http.server.ThreadingHTTPServer", MagicMock()):
    with patch.object(sys, "path", [str(path.parent), *sys.path]):
        spec.loader.exec_module(worker)


class Sentences(unittest.TestCase):
    def test_boundaries(self):
        for parts in [
            ["Dr. Smith paid $1,250.50. ", "He left."],
            ["Le train arrive à 8 h 30. ", "Ana attend."],
            ["See https://example.com/a.b. ", "Then go."],
            ["« Bonjour ! » ", "Il partit."],
            ["“Don't move,” she whispered. ", "“Who's there?”"],
            ["“Why?” she asked. ", "He shrugged."],
            ["今日は晴れ。", "明日は？", "雨！"],
            ["안녕하세요. ", "반갑습니다."],
            ["  Wait...  ", "Next! ", "— ", "Really?"],
            ["One.", "\r\n\r\n", "Two.", "\n"],
            ["A train to the U.S. arrives at 3.14 pm."],
            ["No final punctuation"],
            []
        ]:
            with self.subTest(parts=parts):
                self.assertEqual(list(worker.sentences("".join(parts))), parts)


if __name__ == "__main__":
    unittest.main()
