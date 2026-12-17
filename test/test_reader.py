# SPDX-License-Identifier: MIT OR Apache-2.0
"""Tests ohne Hardware, Treiberinstallation, Netz oder PIN."""
import ctypes as C
from pathlib import Path
import sys
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'Signatur'))
import reader


class FakePCSC:
    """Nur diese vier Funktionen dürfen beim Lesen aufgerufen werden."""
    def __init__(self, names=(), platform='linux', error=0):
        self.names = dict(names)
        self.calls = []
        self.platform = platform
        self.windows = platform == 'win32'
        self.suffix = 'W' if self.windows else ''
        self.string = (''.join(n+'\0' for n in self.names) + '\0')
        if not self.windows:
            self.string = self.string.encode()
        self.status = error
        self.SCardEstablishContext = Mock(side_effect=self.establish)
        self.SCardReleaseContext = Mock(return_value=0)
        setattr(self, 'SCardListReaders'+self.suffix, Mock(side_effect=self.listing))
        setattr(self, 'SCardGetStatusChange'+self.suffix, Mock(side_effect=self.query))

    def establish(self, scope, reserved, more, ctx):
        assert (scope, reserved, more) == (0, None, None)
        assert C.sizeof(ctx._obj) == (4 if self.platform == 'darwin' else C.sizeof(C.c_size_t))
        ctx._obj.value = 6
        return self.status

    def listing(self, ctx, group, out, length):
        assert ctx.value == 6 and group is None
        assert C.sizeof(length._obj) == (C.sizeof(C.c_ulong) if self.platform == 'linux' else 4)
        if not self.names:
            return 0x8010002E
        if out is not None:
            assert len(out) >= len(self.string)
            out[:len(self.string)] = self.string
        length._obj.value = len(self.string)
        return 0

    def query(self, ctx, timeout, response, count):
        assert ctx.value == 6 and timeout == 0 and count == 1
        state = response._obj
        assert not state.current and not state.user
        name = state.reader if self.windows else state.reader.decode()
        self.calls.append(name)
        state.unused[1] = 123
        state.event = self.names[name]
        return 0


class PCSC(unittest.TestCase):
    def test_platforms(self):
        names = [('REINER SCT Prüfübung', 0x10022), ('A', 0x12),
                 ('B', 0x22|0x8), ('C', 0), ('X\u202e\n', 0x34)]
        for platform in ['linux', 'win32', 'darwin']:
            with self.subTest(platform=platform):
                lib = FakePCSC(names, platform)
                status, results = reader._probe(lib, platform)
                self.assertEqual('ok', status)
                self.assertEqual([n for n, _ in names], lib.calls)
                self.assertEqual([True, False, None, None, None], [d['present'] for d in results])
                self.assertEqual('X', results[-1]['name'])
                self.assertEqual('REINER SCT Prüfübung', results[0]['name'])
                self.assertTrue(all(set(d)=={'name','present'} for d in results))
                lib.SCardReleaseContext.assert_called_once()

    def test_no_readers(self):
        lib = FakePCSC()
        self.assertEqual(('ok', []), reader._probe(lib, 'linux'))
        lib.SCardReleaseContext.assert_called_once()

    def test_no_service(self):
        for error in [0x8010001D, 0x8010001E, 0x8010001D - 2**32]:
            lib = FakePCSC(error=error)
            self.assertEqual(('no-service', []), reader._probe(lib, 'linux'))
            lib.SCardReleaseContext.assert_not_called()

    def test_unavailable(self):
        with patch.object(reader, '_system_library', side_effect=OSError('private info')):
            self.assertEqual({'pcsc':'unavailable', 'readers':[], 'module':'none', 'certificates':0},
                             reader.scan_readers())

    def test_status_query_failed(self):
        lib = FakePCSC([('Reader', 0x20)])
        lib.SCardGetStatusChange.side_effect = None
        lib.SCardGetStatusChange.return_value = 0x8010000A
        self.assertEqual(('ok', [{'name':'Reader', 'present':None}]), reader._probe(lib, 'linux'))
        lib.SCardReleaseContext.assert_called_once()

    def test_bounds_and_release(self):
        def oversized(ctx, group, out, length):
            length._obj.value = 65537
            return 0
        lib = FakePCSC()
        lib.SCardListReaders.side_effect = oversized
        self.assertEqual(('error', []), reader._probe(lib, 'linux'))
        lib.SCardReleaseContext.assert_called_once()


class Module(unittest.TestCase):
    def setUp(self):
        token = SimpleNamespace(flags=8)
        self.token = token
        self.path = str(Path(__file__).resolve())
        self.slot = SimpleNamespace(slot_id=44, get_token=lambda: token)
        self.slots = [self.slot]
        self.driver = SimpleNamespace(get_slots=lambda token_present:self.slots if token_present else [])
        self.choice = SimpleNamespace(binding=('private',44), protected=True, key_id=b'1',
                                      cert=SimpleNamespace(public_key=SimpleNamespace(algorithm='ec')))
        self.choices = [self.choice]
        self.card = SimpleNamespace(
            CardError=ValueError, _lock=threading.RLock(),
            _binding=lambda path, token:('private',44),
            _module=Mock(return_value=(self.path, self.driver)),
            available_certificates=Mock(return_value=self.choices),
            _mechanism=Mock(return_value=False),
            F=SimpleNamespace(USER_PIN_LOCKED=1, USER_PIN_FINAL_TRY=2, USER_PIN_TO_BE_CHANGED=4,
                              PROTECTED_AUTHENTICATION_PATH=8))
        fake = patch.dict(sys.modules, {'card':self.card})
        fake.start()
        self.addCleanup(fake.stop)

    def test_without_module(self):
        self.assertEqual(('none', 0), reader._module_status(None))
        self.assertEqual(('none', 0), reader._module_status(''))
        self.assertEqual(('unavailable', 0), reader._module_status('library.dll'))
        self.assertEqual(('unavailable', 0), reader._module_status('//share/library.dll'))
        self.card._module.assert_not_called()

    def test_usable(self):
        self.assertEqual(('ready', 1), reader._module_status(self.path))
        self.card._mechanism.assert_called_once_with(self.slot, 'ec')
        self.card.available_certificates.assert_called_once_with(self.path)

    def test_empty(self):
        self.slots.clear()
        self.assertEqual(('no-card', 0), reader._module_status(self.path))
        self.card.available_certificates.assert_not_called()

    def test_no_certificate(self):
        self.choices.clear()
        self.assertEqual(('no-cert', 0), reader._module_status(self.path))

    def test_ambiguous(self):
        self.choices.append(self.choice)
        self.assertEqual(('no-cert', 0), reader._module_status(self.path))

    def test_unprotected(self):
        self.choice.protected = False
        self.assertEqual(('no-protected-path', 0), reader._module_status(self.path))
        self.card._mechanism.assert_not_called()

    def test_unusable(self):
        for flags in [0, 9, 10, 12]:
            self.token.flags = flags
            self.assertEqual(('no-cert', 0), reader._module_status(self.path))
        self.token.flags = 8
        self.card._mechanism.side_effect = ValueError('unsupported')
        self.assertEqual(('no-cert', 0), reader._module_status(self.path))

    def test_swapped(self):
        self.choice.binding = ('changed',44)
        self.assertEqual(('error', 0), reader._module_status(self.path))

    def test_error_hides_private_data(self):
        self.card.available_certificates.side_effect = RuntimeError('private info')
        with patch.object(reader, '_system_library', return_value=FakePCSC(platform=sys.platform)):
            self.assertEqual({'pcsc':'ok', 'module':'error', 'readers':[], 'certificates':0},
                             reader.scan_readers(self.path))


if __name__ == '__main__':
    unittest.main()
