import contextlib
import gzip
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import storage
import transfer


class ResourceTracking(unittest.TestCase):
    def test_dictionary_counts_compressed_bytes_before_indexing(self):
        raw = b"word\n" * 10000
        response = io.BytesIO(gzip.compress(raw))
        response.headers = {"Content-Length": str(len(response.getvalue()))}
        logs = io.StringIO()
        with contextlib.redirect_stderr(logs):
            reader = transfer.Reader(response)
            with gzip.GzipFile(fileobj=reader) as data:
                self.assertEqual(data.read(), raw)
        event = json.loads(logs.getvalue().splitlines()[-1].removeprefix("LINGVA:"))
        self.assertEqual(event["phase"], "index")
        self.assertEqual(event["done"], len(response.getvalue()))
        self.assertEqual(event["done"], event["total"])

    def test_shared_files_and_missing_folders(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            model = root / "model"
            model.write_bytes(b"test" * 4096)
            first = storage.usage([root], set())
            self.assertGreater(first, 0)
            os.link(model, root / "alias")
            self.assertEqual(storage.usage([root, root / "missing", root], set()), first)
