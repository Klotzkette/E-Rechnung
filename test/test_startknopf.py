# SPDX-License-Identifier: MIT OR Apache-2.0
"""Kartenstart ohne Windows, echte Registrierung oder Browser prüfen."""
from contextlib import nullcontext
from copy import deepcopy
from pathlib import Path, PureWindowsPath
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'Signatur'))
import Startknopf as launch


class Registry:
    HKEY_CURRENT_USER, HKEY_CLASSES_ROOT = 'HKCU', 'HKCR'
    REG_SZ, KEY_READ, KEY_WRITE = 1, 2, 4

    def __init__(self):
        self.keys = {}

    def OpenKey(self, root, path, reserved, access):
        if (root, path) not in self.keys:
            raise FileNotFoundError(path)
        return nullcontext((root, path))

    def CreateKeyEx(self, root, path, reserved, access):
        self.keys.setdefault((root, path), {})
        return self.OpenKey(root, path, reserved, access)

    def QueryInfoKey(self, key):
        children = sum((root, path.rpartition('\\')[0]) == key for root, path in self.keys)
        return children, len(self.keys[key]), 0

    def SetValueEx(self, key, name, reserved, kind, value):
        self.keys[key][name] = (value, kind)

    def EnumValue(self, key, index):
        name = list(self.keys[key])[index]
        return name, *self.keys[key][name]

    def DeleteKey(self, root, path):
        if self.QueryInfoKey((root, path))[0]:
            raise OSError('Unterschlüssel vorhanden')
        del self.keys[root, path]


class Kartenstart(unittest.TestCase):
    folder = PureWindowsPath(r'C:\Lokale Formulare\Signatur')
    key = r'Software\Classes\erechnung-kartenstart'

    def setUp(self):
        self.reg = Registry()

    def update(self, reply, remove=False):
        with patch('builtins.print'):
            launch.update(self.reg, self.folder, remove=remove, confirm=lambda _: reply)

    def test_fixed_command(self):
        self.assertEqual(launch.command(self.folder),
                         rf'"{self.folder}\Laufzeit\python.exe" -I -S -B "{self.folder}\kartenhilfe.py" --open')
        for path in [r'C:\%1', r'\\server\share\app', r'..\app', r'C:\app"']:
            with self.subTest(path=path), self.assertRaises(ValueError):
                launch.command(path)

    def test_ignore_uri_and_arguments(self):
        start = Mock()
        argv = ['Startknopf.py', '--open', 'erechnung-kartenstart://start', '--modul', 'test.dll']
        with patch.dict(sys.modules, {'start': start}), patch.object(sys, 'argv', argv):
            launch.open_form(self.folder)
            start.main.assert_called_once_with()
            self.assertEqual(sys.argv, [str(self.folder / 'start.py'), '--auto'])

    def test_install_and_remove_require_confirmation(self):
        for reply in ['', 'J', 'ja', 'NEIN']:
            self.update(reply)
            self.assertEqual(self.reg.keys, {})
        self.update('JA')
        self.assertEqual(launch.read_tree(self.reg, 'HKCU', self.key), launch.entries(self.folder))
        original = deepcopy(self.reg.keys)
        self.update('', remove=True)
        self.assertEqual(self.reg.keys, original)
        self.update('JA', remove=True)
        self.assertEqual(self.reg.keys, {})

    def test_migrate_only_exact_own_legacy_registration(self):
        self.update("JA")
        key = ("HKCU", self.key + r'\shell\open\command')
        original = launch.command(self.folder, legacy=True)
        self.reg.keys[key][""] = (original, self.reg.REG_SZ)
        self.update("")
        self.assertEqual(self.reg.keys[key][""][0], original)
        self.update("JA")
        self.assertEqual(self.reg.keys[key][""][0], launch.command(self.folder))

    def test_foreign_command_untouched(self):
        self.update('JA')
        self.reg.keys['HKCU', self.key + r'\shell\open\command'][''] = ('other.exe', self.reg.REG_SZ)
        original = deepcopy(self.reg.keys)
        for remove in [True, False]:
            with self.subTest(remove=remove), self.assertRaises(ValueError):
                self.update('JA', remove=remove)
            self.assertEqual(self.reg.keys, original)

    def test_occupied_system_protocol(self):
        self.reg.keys['HKCR', 'erechnung-kartenstart'] = {}
        original = deepcopy(self.reg.keys)
        with self.assertRaises(ValueError):
            self.update('JA')
        self.assertEqual(self.reg.keys, original)


if __name__ == '__main__':
    unittest.main()
