"""Install only pinned Whisper snapshots, never remote code."""
import fcntl
import hashlib
import transfer
import json
import os
from pathlib import Path
import sys
import tempfile
from urllib.request import urlopen

ROOT = Path("/home/libretranslate/.local/share/lingva-whisper")
CATALOG = json.loads(Path(__file__).with_name("whisper-models.json").read_text())


def install(name):
    model = CATALOG[name]
    meter = transfer.Meter(sum(v[0] for v in model["files"].values()))
    with tempfile.TemporaryDirectory(dir=ROOT) as folder:
        stage = Path(folder) / name
        stage.mkdir()
        for filename, (size, digest) in model["files"].items():
            dest = stage / filename
            sha = hashlib.sha256()
            with urlopen(model["url"] + filename, timeout=120) as data, dest.open("wb") as stream:
                while chunk := data.read(262144):
                    if stream.tell() + len(chunk) > size:
                        raise ValueError("Invalid size")
                    sha.update(chunk)
                    stream.write(chunk)
                    meter.add(len(chunk))
            if dest.stat().st_size != size or sha.hexdigest() != digest:
                raise ValueError("Invalid Whisper file")
        meter.report("install")
        stage.rename(ROOT / name)


def directory(name):
    if (ROOT / name).is_dir():
        return ROOT / name
    if name == "tiny":
        return Path(os.getenv("LINGVA_WHISPER_MODEL", "/models/whisper"))
    return Path(os.getenv("LINGVA_WHISPER_MODELS", "/models/extra")) / name


def inventory():
    for name, model in CATALOG.items():
        path = directory(name)
        yield dict(name=name, size=sum(v[0] for v in model["files"].values()),
                   installed=all((path / f).is_file() for f in model["files"]),
                   bundled=path.parent != ROOT and path.is_dir(), online=True)


if __name__ == "__main__":
    action, name = sys.argv[1:]
    ROOT.mkdir(exist_ok=True, parents=True)
    if action != "list":
        if name not in CATALOG:
            raise ValueError()
        with (ROOT / ".lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            if action == "install" and not directory(name).exists():
                install(name)
            elif action == "remove" and (ROOT / name).is_dir():
                with tempfile.TemporaryDirectory(dir=ROOT) as folder:
                    (ROOT / name).rename(Path(folder) / name)
            else:
                raise ValueError()
    print(json.dumps(list(inventory())))
