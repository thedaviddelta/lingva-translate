import hashlib
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import nllb_packages as pkg


class Packages(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        files = {"model.bin": (4, hashlib.sha256(b"good").hexdigest())}
        for ctx in (patch.dict(os.environ, LINGVA_NLLB="1"),
                    patch.object(pkg, "ROOT", root),
                    patch.object(pkg, "CACHE", root / "cache"),
                    patch.object(pkg, "PACKAGES", {"1.3b": ("repo", "13", files)})):
            ctx.start()
            self.addCleanup(ctx.stop)

    def test_bad_download_never_appears(self):
        with patch("urllib.request.urlopen", return_value=io.BytesIO(b"oops")):
            with self.assertRaises(ValueError):
                pkg.change("install", "1.3b", True)
        self.assertEqual(list(pkg.ROOT.iterdir()), [])

    def test_no_arbitrary_path_or_network_when_offline(self):
        with self.assertRaises(KeyError):
            pkg.change("remove", "../", True)
        with patch("urllib.request.urlopen") as download, self.assertRaises(ValueError):
            pkg.change("install", "1.3b", False)
        download.assert_not_called()

    def test_cached_install(self):
        cache = pkg.CACHE / "13"
        cache.mkdir(parents=True)
        (cache / "model.bin").write_bytes(b"good")
        pkg.change("install", "1.3b", False)
        self.assertTrue(next(pkg.inventory())["installed"])
        if sys.platform == "linux":
            with pkg.locked("1.3b"), self.assertRaises(BlockingIOError):
                pkg.change("remove", "1.3b", False)
            pkg.change("remove", "1.3b", False)
            self.assertFalse(next(pkg.inventory())["installed"])
            self.assertEqual((cache / "model.bin").read_bytes(), b"good")


if __name__ == "__main__":
    unittest.main()
