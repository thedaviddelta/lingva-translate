"""Install only catalogued Piper voices after verifying both files."""
import fcntl
import hashlib
import transfer
import json
import os
import sys
import tempfile
from pathlib import Path
from urllib.request import urlopen
from voice_catalog import MODELS, ROOT, PAIRS, installed, selected, model_path

ROOT.mkdir(exist_ok=True, parents=True)


def install(key):
    model = MODELS[key]
    meter = transfer.Meter(sum(v[0] for v in model["files"]))
    with tempfile.TemporaryDirectory(dir=ROOT) as folder:
        for suffix, (size, digest) in zip(("", ".json"), model["files"]):
            dest = Path(folder) / (key + ".onnx" + suffix)
            sha = hashlib.sha256()
            with urlopen(model["url"] + suffix, timeout=90) as data, dest.open("wb") as out:
                while chunk := data.read(262144):
                    if out.tell() + len(chunk) > size:
                        raise ValueError("Invalid size")
                    sha.update(chunk)
                    out.write(chunk)
                    meter.add(len(chunk))
            if dest.stat().st_size != size or sha.hexdigest() != digest:
                raise ValueError("Invalid voice")
        meter.report("install")
        for item in Path(folder).iterdir():
            item.replace(ROOT / item.name)


def change(action, name):
    lang = name[:2]
    if name not in PAIRS.get(lang, ()):
        raise ValueError()
    key = name.split(":")[0]
    choice = ROOT / (lang + ".txt")
    if action == "install" and not installed(name):
        install(key)
        return
    elif action == "remove" and key in MODELS and model_path(name).parent == ROOT:
        if (selected(lang) or "").split(":")[0] == key:
            choice.unlink(missing_ok=True)
        for ext in (".onnx", ".onnx.json"):
            (ROOT / (key + ext)).unlink(missing_ok=True)
        return
    elif action == "reset":
        choice.unlink(missing_ok=True)
        return
    elif action != "select" or not installed(name):
        raise ValueError()
    tmp = choice.with_suffix(".tmp")
    tmp.write_text(name)
    tmp.replace(choice)


def inventory():
    for lang, pair in PAIRS.items():
        current = selected(lang)
        for sex, name in enumerate(pair):
            key = name.split(":")[0]
            if key not in MODELS and not installed(name):
                continue
            path = model_path(name)
            size = (sum(x[0] for x in MODELS[key]["files"]) if key in MODELS else
                    path.stat().st_size + path.with_suffix(".onnx.json").stat().st_size)
            yield dict(name=name, lang=lang, male=bool(sex), size=size, online=True,
                       installed=installed(name), selected=current == name, bundled=path.parent != ROOT)


if __name__ == "__main__":
    action, name = sys.argv[1:]
    if action != "list":
        with (ROOT / ".lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            change(action, name)
    print(json.dumps(list(inventory())))
