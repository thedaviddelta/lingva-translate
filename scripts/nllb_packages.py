"""Versioned NLLB packages. Only the pinned files below can be managed."""
import contextlib
import transfer
import hashlib
import os
from pathlib import Path
import shutil
import tempfile
import urllib.request

ROOT = Path(os.getenv("LINGVA_NLLB_ROOT", "/models/nllb"))
CACHE = Path("/models/nllb-cache")
TOKENIZER = (4852054, "14bb8dfb35c0ffdea7bc01e56cea38b9e3d5efcdcb9c251d6b40538e1aab555a")
COMMON = {
    "sentencepiece.bpe.model": TOKENIZER,
    "config.json": (159, "0c2f6fa2057c7264d052fb4a62ba3476eeae70487acddfa8e779a53a00cbf44c"),
    "shared_vocabulary.txt": (2568098, "a132a83330f45514c2476eb81d1d69b3c41762264d16ce0a7ea982e5d6c728e5"),
}
PACKAGES = {
    "600m": ("JustFrederik/nllb-200-distilled-600M-ct2-int8/resolve/302d78f00e6fdb50a1064059df7c392b735e9d05", "6",
             {**COMMON, "model.bin": (622595991, "ed1beaf75134de7505315a5223162f56acff397eff6b50638a500d3936fe707b")}),
    "1.3b": ("JustFrederik/nllb-200-1.3B-ct2-int8/resolve/1bc38c391686836b5f0e4a7baaecafd58659a881", "13",
             {**COMMON, "model.bin": (1381827087, "45f1c00ec0c4ffc7f0342e0b49524424674f28b1acdb5d5ff098f9af10498e6e")}),
    "3.3b": ("KomorebiAI/nllb-200-3.3B-int8-ct2/resolve/85ad380f5e15611df4f542a4960622e28c5d12f0", "33", {
        "sentencepiece.bpe.model": TOKENIZER,
        "config.json": (189, "4244772990e30069563e3ddfb4ad6dc95bdfd2ac3de667ea8858c9b0a8433fa8"),
        "shared_vocabulary.json": (5921176, "af53bfd0e6f726209e7325e45b87ab3b14e5856f7d42d7b9be91de3287c45267"),
        "model.bin": (3363404378, "f54d28edc415c7012b59589faca916ee53c52db09858a49a7e58849ae18e32d2")
    })
}


def complete(folder, files):
    return not folder.is_symlink() and all(
        not (folder / name).is_symlink() and (folder / name).is_file()
        and (folder / name).stat().st_size == size for name, (size, _) in files.items())


def location(version):
    files = PACKAGES[version][2]
    if version == "600m" and complete(ROOT, files):
        return ROOT  # Original single-version installation
    path = ROOT / version
    return path if complete(path, files) else None


def inventory():
    if os.getenv("LINGVA_NLLB") != "1":
        return
    for version, (_, cache, files) in PACKAGES.items():
        yield dict(id="nllb:" + version, installed=bool(location(version)), protected=False,
                   size=sum(size for size, _ in files.values()), cached=complete(CACHE / cache, files))


@contextlib.contextmanager
def locked(version, exclusive=False):
    folder = location(version)
    if not folder:
        raise ValueError("Missing version")
    with (folder / "model.bin").open("rb") as stream:
        if os.name == "nt":
            import msvcrt
            # Windows locks are mandatory. Reserve a byte beyond the weights.
            stream.seek(1 << 30, os.SEEK_END)
            msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK if exclusive else msvcrt.LK_RLCK, 1)
        else:
            import fcntl
            fcntl.flock(stream, (fcntl.LOCK_EX | fcntl.LOCK_NB) if exclusive else fcntl.LOCK_SH)
        if location(version) != folder or not os.path.samestat(os.fstat(stream.fileno()), (folder / "model.bin").stat()):
            raise ValueError("Model changed")
        yield folder


def copy_checked(source, dest, size, digest, meter=None):
    h = hashlib.sha256()
    with dest.open("xb") as out:
        while block := source.read(1024 * 1024):
            if out.tell() + len(block) > size:
                raise ValueError("Unexpected file size")
            out.write(block)
            h.update(block)
            if meter:
                meter.add(len(block))
        if out.tell() != size or h.hexdigest() != digest:
            raise ValueError("Invalid NLLB download")


def change(action, version, online):
    if os.getenv("LINGVA_NLLB") != "1":
        raise ValueError("Disabled")
    repo, cache, files = PACKAGES[version]
    if action == "remove":
        with locked(version, exclusive=True) as folder:
            for name in reversed(files):
                (folder / name).unlink()
            if folder != ROOT:
                folder.rmdir()
        return
    cached = complete(CACHE / cache, files)
    if action != "install" or location(version) or not (cached or online):
        raise ValueError("Invalid installation")
    if shutil.disk_usage(ROOT).free < sum(size for size, _ in files.values()):
        raise OSError("Insufficient space")
    meter = transfer.Meter(sum(v[0] for v in files.values()), "copy" if cached else "download")
    with tempfile.TemporaryDirectory(dir=ROOT, prefix=".download-") as tmp:
        for name, expected in files.items():
            source = (CACHE / cache / name).open("rb") if cached else urllib.request.urlopen(
                f"https://huggingface.co/{repo}/{name}?download=true", timeout=90)
            with source:
                copy_checked(source, Path(tmp) / name, *expected, meter=meter)
        meter.report("install")
        Path(tmp).rename(ROOT / version)
