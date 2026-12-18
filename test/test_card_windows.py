# SPDX-License-Identifier: MIT OR Apache-2.0
"""Treiberpfade, Mechanismen und Diagnose ohne echte Karte oder Anmeldung."""
from pathlib import PureWindowsPath
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import test_certificates
import reader


class WindowsCard(unittest.TestCase):
    def setUp(self):
        fixture = test_certificates.Certificates()
        self.addCleanup(fixture.doCleanups)
        fixture.setUp()
        self.addCleanup(fixture.tearDown)
        self.slot = fixture.token.slot
        self.card = fixture.card
        self.fixture = fixture
        self.card.p11.MechanismFlag = SimpleNamespace(SIGN=0x800)
        self.card.p11.MechanismInvalid = type('Invalid', (Exception,), {})
        self.card.p11.FunctionNotSupported = type('Unsupported', (Exception,), {})
        self.card.F.USER_PIN_COUNT_LOW = 0x10000
        fixture.issue(b'valid', b'test')
        self.slot.get_mechanisms = lambda: [self.card.M.ECDSA_SHA256, self.card.M.ECDSA]

    def read(self):
        return reader.scan_readers(self.fixture.path)

    def test_explicit_dll_loaded_once_with_own_folder_and_system32(self):
        module = PureWindowsPath(r'C:\Programme\Kartenanbieter\Anbieter.dll')
        driver = self.card.p11.lib = Mock()
        with patch('ctypes.WinDLL', create=True) as load:
            for _ in range(2):
                self.assertIs(self.card._windows_module(module), driver.return_value)
            load.assert_called_once_with(str(module), winmode=0x900)
            driver.assert_called_once_with(str(module))

    def test_wrong_library_not_passed_to_driver(self):
        driver = self.card.p11.lib = Mock()
        with patch('ctypes.WinDLL', create=True, return_value=object()) as load:
            for name in ['Datei.exe', 'Datei.dll:fremd.dll', 'Falsche.dll']:
                with self.assertRaises(ValueError):
                    self.card._windows_module(PureWindowsPath('C:/Treiber') / name)
            load.assert_called_once()
            driver.assert_not_called()

    def test_verify_only_means_hash_locally_before_signing(self):
        self.slot.get_mechanism_info = lambda mech: SimpleNamespace(
            flags=0x800 if mech == self.card.M.ECDSA else 0x2000)
        self.assertTrue(self.card._mechanism(self.slot, 'ec'))
        self.assertEqual(self.read()['certificates'], 1)
        self.slot.get_mechanism_info = lambda mech: SimpleNamespace(flags=0x2000)
        self.assertEqual(self.read()['issues'], ['no-sign-mechanism'])
        self.assertEqual(self.read()['certificates'], 0)

    def test_pin_warning_blocks_login_including_after_card_check(self):
        choice, = reader.signing_options(self.fixture.path)[1]
        for flags, problem in ((0x10000,'pin-low'), (0x10002,'pin-final'),
                               (0x10003,'pin-locked'), (4,'pin-change')):
            self.fixture.token.flags = 24 | flags
            result = self.read()
            self.assertEqual(result['issues'], [problem])
            self.assertEqual(result['certificates'], 0)
            self.assertEqual(result['options'][0]['state'], 'blocked')
            with self.assertRaises(self.card.CardError), self.card.protected_signer(self.fixture.path, choice):
                self.fail('PIN-Status nicht beachtet')

    def test_diagnostics_contain_only_codes(self):
        self.fixture.issue(b'expired', b'test', end_day=-1)
        self.fixture.issue(b'incomplete', b'')
        self.fixture.issue(b'future', b'test', start_day=5)
        self.assertEqual(self.read()['issues'], ['expired', 'future', 'incomplete'])
        self.fixture.issue(b'other', b'test')
        self.assertIn('ambiguous', self.read()['issues'])
        self.fixture.objects.clear()
        self.assertEqual(self.read()['issues'], ['no-public-certificate'])
