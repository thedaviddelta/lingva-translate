"""Fetch only pinned upstream source files, without the 1+ GB of models."""
import concurrent.futures
import hashlib
import json
from pathlib import Path
import urllib.request

manifest = json.loads(Path(__file__).with_name("tinyasr-source.json").read_text())


def fetch(item):
    filename, digest = item
    with urllib.request.urlopen(manifest["url"] + filename, timeout=60) as response:
        data = response.read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(filename)
    path = Path(filename)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


with concurrent.futures.ThreadPoolExecutor(5) as pool:
    list(pool.map(fetch, manifest["files"].items()))
cargo = Path("Cargo.toml")
cargo.write_text(cargo.read_text().replace("staticlib", "cdylib"))
