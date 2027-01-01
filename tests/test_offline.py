"""Exercise offline provisioning without installing Argos or using a network."""
import os
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import Mock, patch
from types import SimpleNamespace


class OfflineStartup(unittest.TestCase):
    def test_existing_and_incomplete_volumes(self):
        packages = Mock()
        modules = {
            "argostranslate": SimpleNamespace(package=packages),
            "libretranslate.language": SimpleNamespace(iso2model=lambda code: code),
            "minisbd": SimpleNamespace(download_models=Mock()),
        }
        script = Path(__file__).resolve().parents[1] / "scripts" / "prepare-libretranslate.py"
        with patch.dict(sys.modules, modules), patch.dict(os.environ, {"LINGVA_OFFLINE": "1", "LT_LOAD_ONLY": "en,fr"}, clear=True):
            prepare = runpy.run_path(str(script))["prepare"]
            models = [SimpleNamespace(from_code=a, to_code=b) for a, b in [("en", "fr"), ("fr", "en")]]
            packages.get_installed_packages.return_value = models
            prepare()
            for missing in [[], models[:1], models[1:]]:
                packages.get_installed_packages.return_value = missing
                with self.assertRaises(RuntimeError):
                    prepare()
            packages.update_package_index.assert_not_called()
            packages.get_available_packages.assert_not_called()
            packages.install_from_path.assert_not_called()


if __name__ == "__main__":
    unittest.main()
