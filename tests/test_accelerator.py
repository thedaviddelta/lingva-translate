import os
import sys
import unittest
from unittest.mock import Mock, patch
from scripts.accelerator import Inference, translator


class DeviceTests(unittest.TestCase):
    @patch.dict(os.environ, LINGVA_OPENVINO="1", LINGVA_WHISPER_MODEL="/models/whisper")
    def test_whisper_selects_matching_complete_intel_model_only(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from scripts.accelerator import whisper_openvino
        with TemporaryDirectory() as temp:
            root = Path(temp)
            def select(name):
                return whisper_openvino(name, root, root / "extra")
            for name in ("tiny", "base", "small", "turbo"):
                folder = root / ("openvino-" + name)
                folder.mkdir()
                (folder / "openvino_encoder_model.xml").touch()
                self.assertIsNone(select(name))
                for part in ("encoder", "decoder"):
                    for ext in ("xml", "bin"):
                        (folder / ("openvino_" + part + "_model." + ext)).touch()
                self.assertEqual(select(name), folder)
            self.assertEqual(select("/models/whisper"), root / "openvino-tiny")
            self.assertIsNone(select("unknown"))
            with patch.dict(os.environ, LINGVA_OPENVINO="0"):
                self.assertIsNone(select("turbo"))

    def setUp(self):
        self.ct = Mock()
        self.ct.get_cuda_device_count.return_value = 1
        self.ct.get_supported_compute_types.return_value = {"float16"}
        modules = patch.dict(sys.modules, ctranslate2=self.ct)
        modules.start()
        self.addCleanup(modules.stop)

    @patch.dict(os.environ, LINGVA_OPENVINO="0")
    def test_disabled_skips_gpu_probe(self):
        engine = Inference("test", self.fail, lambda: "cpu")
        self.assertEqual(engine.model, "cpu")
        self.ct.get_cuda_device_count.assert_not_called()

    def test_driver_error(self):
        self.ct.get_cuda_device_count.side_effect = RuntimeError()
        gpu = Mock()
        self.assertEqual(Inference("test", gpu, lambda: "cpu").model, "cpu")
        gpu.assert_not_called()

    def test_hip_second_device(self):
        self.ct.get_cuda_device_count.return_value = 2
        self.ct.get_supported_compute_types.side_effect = [set(), {"float16"}]
        with patch.dict(os.environ, LINGVA_CT_BACKEND="ROCm"):
            engine = Inference("test", dict, self.fail)
            self.assertEqual(engine.model["device_index"], 1)
            self.assertEqual(engine.model["device"], "cuda")

    def test_first_call_failure_stays_on_cpu(self):
        gpu, cpu = Mock(), Mock()
        gpu.translate_batch.side_effect = RuntimeError()
        cpu.translate_batch.return_value = ["ok"]
        build = Mock(side_effect=[gpu, cpu])
        engine = translator(build, "test", "model", device="cpu")
        for _ in range(2):
            self.assertEqual(engine.translate_batch(["input"]), ["ok"])
        self.assertEqual(gpu.translate_batch.call_count, 1)
        self.assertEqual(cpu.translate_batch.call_count, 2)
        self.assertEqual(build.call_args.kwargs["device"], "cpu")

    def test_init_failure_and_cpu_error(self):
        engine = Inference("test", Mock(side_effect=RuntimeError()), lambda: "cpu")
        with self.assertRaises(ValueError):
            engine.run(Mock(side_effect=ValueError()))

    def test_intel_priority(self):
        self.assertEqual(Inference("test", self.fail, self.fail, lambda: "intel").model, "intel")
        self.ct.get_cuda_device_count.assert_not_called()
