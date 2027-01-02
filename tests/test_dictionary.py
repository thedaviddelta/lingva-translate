import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
with patch.dict(sys.modules, {"fcntl": unittest.mock.Mock()}):
    import lexicon
    import lookup


class Dictionary(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        rows = [
            dict(word="Freund", pos="noun", translations=[
                dict(lang_code="fr", word="ami"), dict(code="fr", word="copain"),
                dict(lang_code="en", word="friend")], forms=[dict(form="Freunde")]),
            dict(word="mein", pos="pron", translations=[dict(lang_code="fr", word="mon")]),
            dict(word="mein", pos="verb", translations=[dict(code="fr", word="penser")])
        ]
        db = sqlite3.connect(self.root / "de.sqlite3")
        try:
            lexicon.build(db, "de", [json.dumps(dict(**row, lang_code="de", senses=[dict(glosses=["test"])]))
                                     for row in rows])
        finally:
            db.close()

    def find(self, term, source="de", target="fr"):
        return lookup.lookup(self.root, dict(terms=[term], source=source, target=target,
                                             context="Hallo, mein Freund!", other="mon ami"))

    def test_both_translation_schemas_and_forms(self):
        hit = self.find("Freunde")["entries"][0]
        self.assertEqual(hit["word"], "Freund")
        self.assertEqual([x["word"] for x in hit["translations"]], ["ami", "copain"])

    def test_reverse_and_context(self):
        self.assertEqual(self.find("ami", "fr", "de")["entries"][0]["translations"][0]["word"], "Freund")
        self.assertEqual(self.find("mein")["entries"][0]["pos"], "pron")

    def test_direct_entry_wins_over_related_forms(self):
        db = sqlite3.connect(self.root / "de.sqlite3")
        try:
            db.execute("INSERT INTO forms VALUES ('freund', 'mein')")
            db.commit()
        finally:
            db.close()
        self.assertEqual(self.find("Freund")["entries"][0]["word"], "Freund")

    def test_korean_copula(self):
        with patch.object(lookup, "entries", side_effect=lambda db, word: [{"word": word}] if word == "친구" else []):
            hits = lookup.candidates(None, "친구입니다", "ko")
            self.assertEqual(hits[0]["word"], "친구")

    def test_definitions_survive_reverse_translations(self):
        with sqlite3.connect(self.root / "fr.sqlite3") as db:
            lexicon.build(db, "fr", [json.dumps(dict(
                lang_code="fr", word="ami", pos="noun", sounds=[dict(ipa="/ami/")],
                senses=[dict(glosses=["Personne proche."], examples=[dict(text="Mon ami.")],
                             synonyms=[dict(word="copain")]), dict(glosses=["Allié."])]))])
        db.close()
        hit = self.find("ami", "fr", "de")["entries"][0]
        self.assertEqual(hit["translations"], [{"word": "Freund"}])
        self.assertEqual(hit["ipa"], ["/ami/"])
        self.assertEqual(hit["senses"][0]["examples"], ["Mon ami."])
        self.assertEqual(hit["senses"][0]["synonyms"], ["copain"])
        self.assertEqual(hit["senses"][1]["glosses"], ["Allié."])

    def test_english_example_matches_adjacent_words(self):
        with sqlite3.connect(self.root / "en.sqlite3") as db:
            lexicon.build(db, "en", [json.dumps(dict(
                lang_code="en", word="okay", pos=pos,
                senses=[dict(glosses=[gloss], examples=[dict(text=example)])]))
                for pos, gloss, example in [("noun", "Approval", "Get the okay."),
                                            ("adj", "Fine", "Are you okay?")]])
        db.close()
        hit = lookup.lookup(self.root, dict(terms=["okay"], source="en", target="fr",
                                            context="hey, you okay, cousin?", other=""))
        self.assertEqual([e["pos"] for e in hit["entries"]], ["adj", "noun"])

    def test_missing(self):
        self.assertIsNone(self.find("inconnu"))
        self.assertIsNone(self.find("ami", "../../", "xx"))
