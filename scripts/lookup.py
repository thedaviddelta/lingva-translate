"""Read installed dictionaries only. No queries are forwarded to a translation provider."""
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
from contextlib import ExitStack
from lexicon import EDITIONS, key


def connect(stack, root, code):
    if code not in EDITIONS:
        return None
    path = root / (code + ".sqlite3")
    if not path.is_file():
        return None
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=1)
    stack.callback(db.close)
    return db


def current(db):
    return db and db.execute("PRAGMA user_version").fetchone()[0] >= 2


def entries(db, term):
    if not db:
        return []
    return [json.loads(row[0]) for row in db.execute(
        "SELECT payload FROM entries WHERE word=? LIMIT 20", (key(term),))]


def chinese_entries(db, items):
    """Follow one explicit Wiktionary spelling redirect, keeping the clicked spelling."""
    result = []
    for item in items:
        gloss = item["senses"][0]["glosses"][0]
        redirect = re.search(r"(?:請見|请见)「([^（」\n]{1,100})", gloss)
        if redirect and item.get("word") and ("發音和釋義" in gloss or "发音和释义" in gloss):
            variants = entries(db, redirect[1].strip())
            if variants:
                for variant in variants:
                    variant["word"] = item["word"]
                variants[0]["translations"].extend(item["translations"])
                result.extend(variants)
                continue
        result.append(item)
    for item in result:
        for sense in item["senses"]:
            for field in ("glosses", "examples"):
                sense[field] = [re.sub(r"__[A-Z_]+__", "", text).strip() for text in sense[field]]
    return result


def candidates(db, term, lang):
    direct = entries(db, term)
    roots = [word for item in direct for word in item.get("lemmas", [])]
    if current(db):
        roots.extend(r[0] for r in db.execute("SELECT DISTINCT lemma FROM forms WHERE surface=? LIMIT 6", (key(term),)))
    if lang == "fr":
        roots.append(re.sub(r"^(?:l|d|j|t|s|m|n|qu)['’]", "", term, flags=re.I))
    if lang == "ko":
        roots.append(re.sub(r"(?:입니다|입니까|이었습니다|였습니다|이에요|예요|이다|이야|에서|으로|에게|은|는|이|가|을|를|의|에|와|과|도)$", "", term))
    if lang == "en":
        for item in direct:
            for sense in item["senses"]:
                match = re.match(r"(?:the )?(?:plural(?: form)?|past (?:tense|participle)|present participle|third[- ]person singular(?: form)?) of ([a-z'-]+)", sense["glosses"][0], re.I)
                if match:
                    roots.append(match[1])
                    item["lemmas"] = [match[1]]
    if lang == "en" and not direct:
        for ending in ("ies", "es", "s", "ing", "ed"):
            if term.endswith(ending):
                stem = term[:-len(ending)]
                roots.extend([stem, stem + ("y" if ending == "ies" else "e")])
                if len(stem) > 2 and stem[-1] == stem[-2]:
                    roots.append(stem[:-1])
    explicit = {key(root) for item in direct for root in item.get("lemmas", [])}
    seen = {key(term)}
    for root in roots[:12]:
        if root and key(root) not in seen:
            seen.add(key(root))
            direct.extend(entries(db, root)[:5])
    for item in direct:
        if key(item.get("word", term)) in explicit and key(item["word"]) != key(term):
            item["is_root"] = True
    return direct


def words(s):
    return {w for w in re.findall(r"\w+", key(s)) if len(w) > 2}


def rank(item, term, context, other, lang):
    nearby = words(context) - words(term)
    score = int(item["pos"] == "noun")
    if item["pos"] == "intj" and (context.lower().startswith(term.lower()) or "!" in context):
        score += 3
    if item["pos"] in ("name", "symbol", "unknown"):
        score -= 4
    if item.get("lemmas") and not item["translations"]:
        score -= 3
    if key(item.get("word", "")) == key(term):
        score += 1
    if item.get("is_root") and item["translations"] and item["pos"] != "name":
        score += 2
    elif key(item.get("word", term)) != key(term):
        score -= 2
    if lang == "de" and key(term) in ("mein", "dein", "sein", "ihr", "unser", "euer"):
        if re.search(r"\b" + re.escape(term) + r"\s+[A-ZÄÖÜ]", context) and item["pos"] in ("pron", "det"):
            score += 12
    # Prefer the usage illustrated by the words immediately around the selection.
    def phrases(text):
        tokens = re.findall(r"\w+", key(text))
        return {(a, b) for a, b in zip(tokens, tokens[1:]) if key(term) in (a, b)}
    adjacent = phrases(context)
    def usage(sense):
        return bool(adjacent and any(adjacent & phrases(ex) for ex in sense["examples"]))
    def relevance(sense):
        return len(nearby & words(" ".join(sense["glosses"] + sense["examples"] + sense["synonyms"])))
    item["senses"].sort(key=lambda s: (usage(s), relevance(s)), reverse=True)
    if usage(item["senses"][0]):
        score += 9
    score += min(4, relevance(item["senses"][0]))
    other_text = key(other)
    def match(tr):
        target = key(tr["word"])
        aligned = target in other_text and (len(target) > 1 or target in other_text.split())
        return int(aligned) * 3 + len(nearby & words(tr["sense"]))
    item["translations"].sort(key=match, reverse=True)
    if item["translations"]:
        score += 4 + match(item["translations"][0])
    return score


def lookup(root, request):
    lang, target = request["source"], request["target"]
    with ExitStack() as stack:
        db = connect(stack, root, lang)
        inverse = connect(stack, root, target)
        for term in request["terms"]:
            items = candidates(db, term, lang)
            if lang == "zh":
                items = chinese_entries(db, items)
            for item in items:
                item.setdefault("word", term)
                item["translations"] = [t for t in item["translations"] if t["code"] == target]
            if current(inverse) and any(i["pos"] == "phrase" for i in items):
                # Some editions tag interjections as phrases. Check the other edition for the same sense.
                greetings = inverse.execute("SELECT DISTINCT word FROM inverse WHERE lang=? AND term=? AND pos='intj' LIMIT 6",
                                            (lang, key(term))).fetchall()
                if greetings:
                    phrase = next(i for i in items if i["pos"] == "phrase")
                    phrase.update(word=term, pos="intj", translations=[
                        dict(word=w, code=target, sense="") for w, in greetings])
            if current(inverse) and not any(i["translations"] for i in items):
                preferred = next((i for i in items if not i.get("lemmas") and i["pos"] == "noun"), None)
                if preferred is None:
                    preferred = next((i for i in items if not i.get("lemmas")), None)
                lookup_term = preferred.get("word", term) if preferred else term
                rows = inverse.execute("SELECT DISTINCT word,pos FROM inverse WHERE lang=? AND term=? LIMIT 12",
                                       (lang, key(lookup_term))).fetchall()
                if rows and not items:
                    items.append(dict(word=term, pos=rows[0][1], translations=[], senses=[], ipa=[], synonyms=[]))
                for word, pos in rows:
                    group = next((i for i in items if i["pos"] == pos and not i.get("lemmas")), preferred or items[0])
                    group["translations"].append(dict(word=word, code=target, sense=""))
            if not items:
                continue
            # Correct the Korean edition's Italian typo for water, including inflected forms.
            if lang == "ko" and target == "it":
                for item in items:
                    if item["word"] == "물" and item["pos"] == "noun":
                        for translation in item["translations"]:
                            if translation["word"] == "aqua":
                                translation["word"] = "acqua"
            items.sort(key=lambda i: rank(i, term, request["context"], request["other"], lang)
                       if i["senses"] else 0, reverse=True)
            # Keep source-language senses separate from reverse translations.
            results = []
            for item in items:
                if item["word"] != items[0]["word"]:
                    continue
                results.append(dict(
                    word=item["word"], pos=item["pos"], ipa=list(dict.fromkeys(item.get("ipa", [])))[:2],
                    synonyms=item.get("synonyms", [])[:6],
                    senses=[dict(glosses=s["glosses"], examples=s["examples"][:1],
                                 synonyms=s["synonyms"][:6]) for s in item["senses"][:3]],
                    translations=[{"word": w} for w in dict.fromkeys(t["word"] for t in item["translations"])][:6]))
                if len(results) == 4:
                    break
            return dict(term=term, entries=results, edition=EDITIONS[lang])
    return None


if __name__ == "__main__":
    print(json.dumps(lookup(Path(os.environ["LINGVA_DICTIONARY_DIR"]), json.load(sys.stdin)), ensure_ascii=False))
