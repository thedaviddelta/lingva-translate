"""Build the local Kaikki index, preserving the legacy entries schema."""
import gzip
import json
import os
from pathlib import Path
import runpy
import sqlite3
import sys
import tempfile
from urllib.request import urlopen, Request

vendor = next(Path("node_modules", name, "scripts/dictionary.py") for name in
              ("lingva-scraper", "lingva-local") if Path("node_modules", name, "scripts/dictionary.py").is_file())
base = runpy.run_path(str(vendor))
EDITIONS = base["EDITIONS"]
key = base["key"]


def compact(entry):
    item = base["trim_entry"](entry)
    if not item:
        return None
    item["word"] = entry["word"]
    item["translations"] = []
    for tr in entry.get("translations") or []:
        if not isinstance(tr, dict):
            continue
        code = tr.get("lang_code") or tr.get("code")
        word = tr.get("word")
        if isinstance(word, str) and word and isinstance(code, str) and code:
            item["translations"].append(dict(word=word[:150], code=code, sense=str(tr.get("sense") or "")[:250]))
            if len(item["translations"]) == 600:
                break
    item["lemmas"] = list(dict.fromkeys(
        f["word"] for s in entry.get("senses", []) if isinstance(s, dict)
        for f in s.get("form_of", []) if isinstance(f, dict) and isinstance(f.get("word"), str)))[:6]
    return item


def build(db, language, data):
    db.execute("PRAGMA journal_mode=OFF")
    db.execute("PRAGMA synchronous=OFF")
    db.execute("PRAGMA user_version=2")
    db.execute("CREATE TABLE entries(word TEXT NOT NULL, payload TEXT NOT NULL)")
    db.execute("CREATE TABLE forms(surface TEXT, lemma TEXT)")
    db.execute("CREATE TABLE inverse(lang TEXT, term TEXT, word TEXT, pos TEXT)")
    count = 0
    for line in data:
        entry = json.loads(line)
        if entry.get("lang_code") != language or not isinstance(entry.get("word"), str):
            continue
        item = compact(entry)
        if not item:
            continue
        lemma = key(item["word"])
        db.execute("INSERT INTO entries VALUES (?,?)", (lemma, json.dumps(item, ensure_ascii=False, separators=(",", ":"))))
        count += 1
        forms = {key(f["form"]) for f in (entry.get("forms") or [])[:300] if isinstance(f, dict)
                 and isinstance(f.get("form"), str) and 0 < len(f["form"]) <= 100}
        db.executemany("INSERT INTO forms VALUES (?,?)", ((f, lemma) for f in forms if f not in (lemma, "-", "—")))
        db.executemany("INSERT INTO inverse VALUES (?,?,?,?)", {
            (t["code"], key(t["word"]), item["word"], item["pos"]) for t in item["translations"]
            if t["code"] in EDITIONS})
    if not count:
        raise ValueError("Empty dictionary")
    db.execute("CREATE INDEX entry_word ON entries(word)")
    db.execute("CREATE INDEX form_surface ON forms(surface)")
    db.execute("CREATE INDEX inv_term ON inverse(lang,term)")
    db.commit()
    return count


def install(directory, language):
    import fcntl
    edition = EDITIONS[language]
    directory.mkdir(parents=True, exist_ok=True)
    dest = directory / (language + ".sqlite3")
    with (directory / (language + ".lock")).open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if dest.exists():
            return
        url = f"https://kaikki.org/dictionary/downloads/{edition}/{edition}-extract.jsonl.gz"
        with tempfile.TemporaryDirectory(dir=directory) as tmp:
            path = Path(tmp) / dest.name
            with urlopen(Request(url, headers={"User-Agent": base["AGENT"]}), timeout=180) as response, gzip.GzipFile(fileobj=response) as data:
                db = sqlite3.connect(path)
                try:
                    count = build(db, language, data)
                finally:
                    db.close()
            os.replace(path, dest)
            print(language, count, flush=True)


if __name__ == "__main__":
    install(Path(sys.argv[1]), sys.argv[2])
