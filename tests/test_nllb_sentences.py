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
    def test_explicit_day_in_english(self):
        with patch.object(worker, "sp") as sp, patch.object(worker, "model") as model:
            sp.encode.return_value = ["input"]
            sp.decode.side_effect = lambda tokens: tokens[0]
            best = "We meet in the morning."
            alternate = "We meet tomorrow morning."
            model.translate_batch.return_value = [MagicMock(hypotheses=[
                ["eng_Latn", best], ["eng_Latn", alternate]])]
            for lang, text in [("fr", "Demain matin"), ("de", "morgen früh"),
                               ("ja", "明日の朝"), ("es", "mañana por la mañana")]:
                self.assertEqual(worker.translate(text, lang, "en"), alternate)
            for lang, text in [("fr", "Après-demain matin"), ("de", "Guten Morgen"),
                               ("es", "por la mañana"), ("pt", "depois de amanhã de manhã")]:
                self.assertEqual(worker.translate(text, lang, "en"), best)
                self.assertEqual(model.translate_batch.call_args.kwargs["num_hypotheses"], 1)
            self.assertEqual(worker.preserve_morning(best, "They meet tomorrow morning."), best)
            self.assertEqual(worker.preserve_morning(best, "We meet tomorrow."), best)

    def test_split_preserves_text_and_terminates(self):
        for text in ("Bonjour tout le monde", "你好，世界！", "a" * 800):
            with patch.object(worker, "translate", side_effect=lambda part, *_: part) as translate:
                self.assertEqual(worker.split_translate(text, "fr", "en"), text)
                self.assertEqual(translate.call_count, 2)
                self.assertTrue(all(0 < len(c.args[0]) < len(text) for c in translate.call_args_list))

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
