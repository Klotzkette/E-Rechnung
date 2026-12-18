# SPDX-License-Identifier: MIT OR Apache-2.0
"""Der Kartenstart braucht auf dem Zielgerät weder Internet noch System-Python."""
from contextlib import ExitStack
from hashlib import sha256
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "Signatur"))
sys.path.insert(0, str(ROOT / "scripts"))
import kartenhilfe as k
import signaturpaket as pack


class Kartenhilfe(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        use = stack.enter_context
        self.root = Path(use(tempfile.TemporaryDirectory())).resolve() / "Hilfe Test"
        self.root.mkdir()
        self.env = self.root / ".sec-env"
        self.runtime = self.root / "Laufzeit" / "python.exe"
        self.pakete = self.root / "Pakete"
        use(patch.multiple(k, ROOT=self.root, ENV=self.env,
                           BUNDLE=self.runtime, WHEELS=self.pakete))
        use(patch("builtins.print"))
        self.run = use(patch.object(k, "run_python"))
        self.calls = []

        def simulate(python, *args):
            if args[:2] == ("-m", "venv"):
                self.env.mkdir()
                (self.env / "pyvenv.cfg").touch()
            self.calls.append(args)
        self.run.side_effect = simulate

    def test_setup_nur_mit_gebuendelten_paketen(self):
        k.install("abc")
        self.assertEqual(self.run.call_args_list[0].args[0], self.runtime)
        self.assertIn("--no-index", self.calls[1])
        self.assertIn("--require-hashes", self.calls[1])
        self.assertIn(str(self.pakete), self.calls[1])
        self.assertTrue(k.current(self.env, "abc"))
        self.run.reset_mock()
        k.install("abc")
        self.run.assert_not_called()

    def test_kein_start_mit_geaenderter_umgebung(self):
        k.install("abc")
        (self.env / "extra.pth").write_text("ungültig", encoding="utf-8")
        self.run.reset_mock()
        with self.assertRaises(ValueError):
            k.install("abc")
        self.run.assert_not_called()

    def test_alte_umgebung_bleibt_erhalten(self):
        self.env.mkdir()
        (self.env / "pyvenv.cfg").write_text("version = 3.9.9")
        k.install("abc")
        self.assertEqual((self.root / ".sec-env-alt-1/pyvenv.cfg").read_text(), "version = 3.9.9")

    def test_foreign_folder_untouched(self):
        self.env.mkdir()
        (self.env / "notes.txt").touch()
        with self.assertRaises(ValueError):
            k.install("abc")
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
            k.install("abc")
        self.assertFalse((self.env / k.READY).exists())

    def test_lockfile_and_launcher_consistent(self):
        lock = k.LOCK.read_text(encoding="utf-8").lower()
        for filename in ("requirements.txt", "karte.txt"):
            for line in (k.LOCK.parent / filename).read_text().splitlines():
                if "==" in line:
                    self.assertIn(line.partition(" ;")[0].lower(), lock)
        self.assertIn(k.READY, (k.LOCK.parent / "start.py").read_text(encoding="utf-8"))
        cmd = (k.LOCK.parent / "Kartenstart.cmd").read_text(encoding="utf-8")
        self.assertIn(r'Laufzeit\python.exe', cmd)
        self.assertNotRegex(cmd, r'(?mi)^\s*(?:py|python|pip)\s')
        self.assertIn("kartenhilfe.py", cmd)

    def test_lock_schliesst_abweichende_pakete_aus(self):
        data = b"abc"
        name = "test.whl"
        spec = {"url": "https://files.pythonhosted.org/packages/test.whl",
                "bytes": len(data), "sha256": sha256(data).hexdigest()}
        (self.root / name).write_bytes(data)
        self.assertEqual(pack.pinned(name, spec, self.root), data)
        for override in ({"url": "https://example.org/a"}, {"bytes": 4}, {"sha256": "0"*64}):
            with self.assertRaises(ValueError):
                pack.pinned(name, {**spec, **override}, self.root)
        (self.root / name).write_bytes(b"xyz")
        with self.assertRaises(ValueError):
            pack.pinned(name, spec, self.root)

    def test_zip_pfade(self):
        for name in ("../file", "dir/../x", "a//b", "c:/x", "bad.", "a:b", r"dir\x", "NUL"):
            self.assertFalse(pack.valid_name(name), name)
        self.assertTrue(pack.valid_name("Signatur/Laufzeit/python.exe"))
        data = io.BytesIO()
        with ZipFile(data, "w") as archive:
            archive.writestr("tools/python.exe", b"fixture")
        with self.assertRaises(ValueError):
            list(pack.runtime(data.getvalue()))

    def test_quellen_und_wheels_sind_vollstaendig(self):
        spec = json.loads(pack.INPUTS.read_bytes())
        with patch.object(pack, "pinned", return_value=b"x") as download:
            self.assertEqual(set(pack.dependencies()), set(spec))
        self.assertEqual(download.call_count, 29)
