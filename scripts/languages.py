"""Manage optional local resources. Never accept a path or URL from a client."""
import nllb_packages
import contextlib
import fcntl
import transfer
import json
import os
from pathlib import Path
import runpy
import signal
import sys

root = Path.home() / ".local/share/argos-translate"
directory = Path(os.environ["LINGVA_DICTIONARY_DIR"])
dictionary = runpy.run_path("node_modules/lingva-local/scripts/dictionary.py")


def inventory():
    files = {}
    if os.getenv("LINGVA_DICTIONARY_MODE") == "local":
        for code in dictionary["EDITIONS"]:
            files["dict:" + code] = (directory / (code + ".sqlite3"), False)
    index = root / "index.json"
    # The bundled catalog is available even before the first installation.
    directions = {key for key in download_sizes if key.startswith("model:")}
    if index.exists():
        for entry in json.loads(index.read_text()):
            a, b = entry.get("from_code"), entry.get("to_code")
            if a and b:
                directions.add(f"model:{a}:{b}")
    for key in sorted(directions):
        _, a, b = key.split(":")
        files[key] = (None, False)
    for meta in (root / "packages").glob("*/metadata.json"):
        data = json.loads(meta.read_text())
        a, b = data.get("from_code"), data.get("to_code")
        if a and b:
            files[f"model:{a}:{b}"] = (meta.parent, False)
    return files


# Compressed archive sizes from Argos and Kaikki. Keep the inventory offline.
download_sizes = json.loads(Path(__file__).with_name("download-sizes.json").read_text())


def describe():
    yield from nllb_packages.inventory()
    for key, (path, protected) in inventory().items():
        installed = bool(path and path.exists())
        size = download_sizes.get(key, 0)
        if installed:
            size = path.stat().st_size if path.is_file() else sum(
                f.stat().st_size for f in path.rglob("*") if f.is_file())
        yield dict(id=key, installed=installed, size=size, protected=protected)


def change(action, key):
    if key.startswith("nllb:"):
        return nllb_packages.change(action, key.split(":")[1], True)
    path, protected = inventory()[key]
    if action not in ("install", "remove"):
        raise ValueError()
    install = action == "install"
    if install and (path and path.exists()):
        raise ValueError()
    if not install and (protected or not path or not path.exists()):
        raise ValueError()
    if key.startswith("dict:"):
        if install:
            # Scope the instrumented reader to the scraper loaded by runpy.
            from functools import partial
            install_dict = dictionary["install"]
            namespace = install_dict.__globals__
            opener = namespace["urlopen"]
            try:
                namespace["urlopen"] = partial(transfer.measured_response, opener)
                install_dict(directory, key.split(":")[1])
            finally:
                namespace["urlopen"] = opener
        else:
            path.unlink()
        return
    from argostranslate import package
    from minisbd import models
    models.cache_dir = str(root / 'minisbd')
    _, source, target = key.split(":")
    if install and not (root / "index.json").exists():
        package.update_package_index()
    candidates = package.get_available_packages() if install else package.get_installed_packages()
    model = next(m for m in candidates if (m.from_code, m.to_code) == (source, target))
    if install:
        for code in (source, target):
            if code in models.list_models():
                models.get_model_file(code)
        transfer.install_argos(package, model)
    else:
        if model.package_path.resolve() != path.resolve():
            raise ValueError()
        package.uninstall(model)
    # The upstream Gunicorn config rewrites sys.argv, so HUP loses the app module.
    # Retire workers gracefully and let the existing master replace them.
    pid = Path("/tmp/lingva-engine.pid")
    if not pid.exists() or not any((root / "packages").glob("*/metadata.json")):
        return  # The first installation or last removal needs an app restart.
    master = int(pid.read_text())
    children = Path(f"/proc/{master}/task/{master}/children").read_text().split()
    if not children:
        raise RuntimeError("No engine workers")
    for child in children:
        os.kill(int(child), signal.SIGTERM)


if __name__ == "__main__":
    if sys.argv[1] == "list":
        print(json.dumps(dict(items=list(describe()), downloads=True)))
    else:
        with open("/tmp/lingva-manager.lock", "a") as lock, contextlib.redirect_stdout(sys.stderr):
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            change(*sys.argv[1:])
