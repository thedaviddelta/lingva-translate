"""Report allocated file bytes once per inode, and space on the data volume."""
import json
import os
from pathlib import Path
import shutil
import stat


def usage(paths, seen):
    total = 0
    for root in paths:
        for folder, _, names in os.walk(root):
            for name in names:
                try:
                    info = (Path(folder) / name).lstat()
                except FileNotFoundError:
                    continue  # An installation just moved its temporary files.
                key = info.st_dev, info.st_ino
                if stat.S_ISREG(info.st_mode) and key not in seen:
                    seen.add(key)
                    total += info.st_blocks * 512 if hasattr(info, "st_blocks") else info.st_size
    return total


def inventory():
    share = Path.home() / ".local/share"
    groups = {
        "argos": [share / "argos-translate"],
        "dict": [Path(os.environ["LINGVA_DICTIONARY_DIR"])],
        "nllb": [Path("/models/nllb")],
        "whisper": [share / "lingva-whisper", Path(os.getenv("LINGVA_WHISPER_MODEL") or "/models/whisper"),
                    Path(os.getenv("LINGVA_WHISPER_MODELS") or "/models/extra"),
                    *(parent / ("openvino-" + name) for parent in (share, Path("/models"))
                      for name in ("tiny", "base", "small", "turbo"))],
        "piper": [share / "qwen-tts", share / "lingva-voices", Path("/models/piper")],
    }
    seen = set()
    sizes = {key: usage(paths, seen) for key, paths in groups.items()}
    return dict(sizes=sizes, free=shutil.disk_usage(share.parent).free)


if __name__ == "__main__":
    print(json.dumps(inventory()))
