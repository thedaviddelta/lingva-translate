"""Local inference only. HIP builds expose CTranslate2's CUDA-compatible API."""
import os
import sys
from threading import RLock
from pathlib import Path


def whisper_openvino(directory, share=Path("/home/libretranslate/.local/share"), models=Path("/models")):
    if os.getenv("LINGVA_OPENVINO") != "1":
        return None
    name = Path(directory).name
    if name not in ("tiny", "base", "small", "turbo"):
        if Path(directory) != Path(os.getenv("LINGVA_WHISPER_MODEL") or "/models/whisper"):
            return None
        name = "tiny"
    for parent in (share, models):
        folder = parent / ("openvino-" + name)
        if all((folder / ("openvino_" + part + "_model." + ext)).is_file()
               for part in ("encoder", "decoder") for ext in ("xml", "bin")):
            return folder
    return None


def report(engine, backend):
    print(f"Lingva {engine}: {backend}", file=sys.stderr, flush=True)


def devices():
    if os.getenv('LINGVA_OPENVINO') == '0':
        return
    import ctranslate2
    try:
        count = ctranslate2.get_cuda_device_count()
    except Exception:
        return
    for index in range(count):
        try:
            types = ctranslate2.get_supported_compute_types("cuda", index)
        except Exception:
            continue
        if types:
            yield dict(device="cuda", device_index=index, compute_type="auto")


class Inference:
    """Keep the first working backend. Retry a failed GPU call once on CPU."""
    def __init__(self, engine, factory, cpu, intel=None):
        self.lock = RLock()
        self.engine = engine
        self.cpu = cpu
        self.gpu = True
        if intel:
            try:
                self.model = intel()
                report(engine, "OpenVINO GPU")
                return
            except Exception:
                report(engine, "OpenVINO unavailable")
        for options in devices():
            try:
                self.model = factory(**options)
                report(engine, os.getenv("LINGVA_CT_BACKEND", "CUDA") + ":" + str(options["device_index"]))
                return
            except Exception:
                report(engine, "GPU initialization failed")
        self.use_cpu()

    def use_cpu(self):
        self.model = None
        self.model = self.cpu()
        self.gpu = False
        report(self.engine, "CPU")

    def run(self, operation):
        with self.lock:
            try:
                return operation(self.model)
            except Exception:
                if not self.gpu:
                    raise
            self.use_cpu()
            return operation(self.model)


def translator(factory, engine, *args, **kwargs):
    class Translation(Inference):
        def translate_batch(self, *batch, **settings):
            return self.run(lambda model: model.translate_batch(*batch, **settings))

        def __getattr__(self, name):
            return getattr(self.model, name)

    return Translation(engine, lambda **device: factory(*args, **{**kwargs, **device}),
                       lambda: factory(*args, **kwargs))
