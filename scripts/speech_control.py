"""Run the Piper worker only while speech is enabled."""
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import threading
import time

settings = Path(os.getenv("LINGVA_SETTINGS_DIR", "/home/libretranslate/.local")) / "switches.json"
stop = threading.Event()


def enabled():
    try:
        return json.loads(settings.read_text()).get("speech", True) is True
    except FileNotFoundError:
        return True
    except (OSError, ValueError, AttributeError):
        return False


def shutdown(worker):
    if worker is not None and worker.poll() is None:
        worker.terminate()
        try:
            worker.wait(timeout=3)
        except subprocess.TimeoutExpired:
            worker.kill()
            worker.wait()


def main():
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stop.set())
    worker = None
    retry = 0
    try:
        while not stop.is_set():
            if worker and worker.poll() is not None:
                worker = None
                retry = time.monotonic() + 10
            if not enabled():
                shutdown(worker)
                worker = None
            elif worker is None and time.monotonic() >= retry:
                worker = subprocess.Popen([sys.executable, str(Path(__file__).with_name("speech.py"))])
            stop.wait(0.5)
    finally:
        shutdown(worker)


if __name__ == "__main__":
    main()
