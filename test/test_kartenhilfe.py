# SPDX-License-Identifier: MIT OR Apache-2.0
"""Kartenstart ohne Windows, echte Downloads, installierte Pakete oder Signaturkarte."""
from contextlib import ExitStack
from hashlib import sha256
import io
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "Signatur"))
import kartenhilfe as k


class Kartenhilfe(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        use = stack.enter_context
        self.root = Path(use(tempfile.TemporaryDirectory())).resolve()
        self.env = self.root / ".sec-env"
        self.runtime = self.root / "Laufzeit" / "python.exe"
        self.pakete = self.root / "Pakete"
        use(patch.multiple(k, ROOT=self.root, ENV=self.env,
                           BUNDLE=self.runtime, WHEELS=self.pakete))
        use(patch("builtins.print"))
        self.network = use(patch.object(k.urllib.request, "urlopen", side_effect=AssertionError))
        self.probe = use(patch.object(k, "probe", return_value="3.14.11"))
        self.run = use(patch.object(k, "run_python"))
        self.calls = []

        def simulate(command, *args):
            if args[:2] == ("-m", "venv"):
                self.env.mkdir()
                (self.env / "pyvenv.cfg").touch()
            self.calls.append(args)
        self.run.side_effect = simulate

    def test_old_interpreter_prefers_supported_launcher(self):
        self.probe.side_effect = [None, None, "3.13.8"]
        self.assertEqual(k.select_runtime(), ["py", "-3.13"])
        self.network.assert_not_called()

    def test_python39_can_bootstrap_local_runtime(self):
        self.probe.side_effect = [None, None, None, None, "3.14.11"]
        with patch.object(k, "local_runtime", return_value=self.runtime) as install:
            self.assertEqual(k.select_runtime(), [str(self.runtime)])
            install.assert_called_once()

    def test_package_integrity_before_extraction(self):
        data = io.BytesIO()
        with ZipFile(data, "w") as archive:
            archive.writestr("tools/python.exe", b"fixture")
            archive.writestr("example.txt", b"ignored")
        raw = data.getvalue()
        with patch.multiple(k, SIZE=len(raw), DIGEST=sha256(raw).hexdigest()):
            with self.assertRaises(ValueError):
                k.extract_runtime(b"X" + raw[1:], self.root)
            self.assertEqual(list(self.root.iterdir()), [])
            k.extract_runtime(raw, self.root)
            self.assertEqual((self.root / "tools/python.exe").read_bytes(), b"fixture")
            self.assertFalse((self.root / "example.txt").exists())

    def test_offline_never_uses_index_or_old_venv(self):
        self.runtime.parent.mkdir()
        self.runtime.touch()
        self.pakete.mkdir()
        self.env.mkdir()
        (self.env / "pyvenv.cfg").write_text("version = 3.9.9")
        k.install()
        self.network.assert_not_called()
        self.assertEqual(self.run.call_args_list[0].args[0], [str(self.runtime)])
        self.assertIn("--no-index", self.calls[1])
        self.assertIn("--require-hashes", self.calls[1])
        self.assertIn(str(self.pakete), self.calls[1])
        self.assertTrue((self.env / k.READY).exists())
        self.assertEqual((self.root / ".sec-env-alt-1/pyvenv.cfg").read_text(), "version = 3.9.9")

    def test_foreign_folder_untouched(self):
        self.env.mkdir()
        (self.env / "notes.txt").touch()
        with self.assertRaises(ValueError):
            k.install()
        self.assertTrue((self.env / "notes.txt").exists())
        self.run.assert_not_called()

    def test_no_ready_marker_after_failed_import(self):
        simulate = self.run.side_effect
        def fail(command, *args):
            if args[0] == "-c":
                raise OSError()
            simulate(command, *args)
        self.run.side_effect = fail
        with self.assertRaises(OSError):
            k.install()
        self.assertIn("--require-hashes", self.calls[1])
        self.assertIn("https://pypi.org/simple", self.calls[1])
        self.assertFalse((self.env / k.READY).exists())

    def test_lockfile_and_launcher_consistent(self):
        lock = k.LOCK.read_text(encoding="utf-8").lower()
        for filename in ("requirements.txt", "karte.txt"):
            for line in (k.LOCK.parent / filename).read_text().splitlines():
                if "==" in line:
                    self.assertIn(line.partition(" ;")[0].lower(), lock)
        for filename in ("Kartenstart.cmd", "start.py"):
            self.assertIn(k.READY, (k.LOCK.parent / filename).read_text(encoding="utf-8"))
