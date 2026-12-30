"""Report measured bytes on stderr, keeping the JSON inventory on stdout."""
import json
import sys
import time
from contextlib import contextmanager


class Meter:
    def __init__(self, total=0, phase="download"):
        self.total = total
        self.done = 0
        self.start = time.monotonic()
        self.last = None
        self.phase = phase
        self.report(phase)

    def report(self, phase):
        now = time.monotonic()
        self.last = now
        rate = round(self.done / max(now - self.start, 0.001))
        print("LINGVA:" + json.dumps(dict(phase=phase, done=self.done,
                                          total=self.total, rate=rate)),
              file=sys.stderr, flush=True)

    def add(self, size):
        self.done += size
        if time.monotonic() - self.last >= 0.5:
            self.report(self.phase)


class Reader:
    def __init__(self, response):
        self.response = response
        self.meter = Meter(int(response.headers.get("Content-Length") or 0))

    def read(self, size=-1):
        block = self.response.read(size)
        if block:
            self.meter.add(len(block))
        elif size != 0:
            self.meter.report("index")
        return block


@contextmanager
def measured_response(opener, *args, **kwargs):
    with opener(*args, **kwargs) as response:
        yield Reader(response)


def install_argos(package, model):
    # Stream to a temporary file instead of retaining the entire archive in RAM.
    import tempfile
    from pathlib import Path
    from urllib.request import Request, urlopen
    from argostranslate import networking
    for url in model.links:
        if networking.get_protocol(url) not in networking.supported_protocols:
            continue
        for attempt in range(4):
            with tempfile.TemporaryDirectory() as folder:
                dest = Path(folder) / "translation.argosmodel"
                try:
                    request = Request(url, headers={"User-Agent": networking.USER_AGENT})
                    with urlopen(request, timeout=90) as response, dest.open("wb") as stream:
                        meter = Meter(int(response.headers.get("Content-Length") or 0))
                        while block := response.read(262144):
                            stream.write(block)
                            meter.add(len(block))
                        if meter.total and meter.done != meter.total:
                            raise OSError("Incomplete archive")
                except OSError:
                    continue
                meter.report("install")
                package.install_from_path(dest)
                return
    raise OSError("Argos download failed")
