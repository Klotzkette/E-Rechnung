# SPDX-License-Identifier: MIT OR Apache-2.0
"""Automatischer Kartenstart ohne echte DLL, Karten, Browser, Netz oder PIN."""
from contextlib import ExitStack, redirect_stdout
from datetime import datetime
import io
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'Signatur'))
import reader
import start


class Auto(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        use = stack.enter_context
        folder = Path(use(tempfile.TemporaryDirectory())).resolve()
        self.env = folder / '.sec-env'
        self.env.mkdir()
        (self.env / 'karte-v34-bereit.txt').touch()
        self.module = folder / 'hersteller.dll'
        self.module.touch()
        self.console = use(redirect_stdout(io.StringIO()))
        self.prompt = use(patch('builtins.input', side_effect=AssertionError('Unerwartete Eingabe')))
        use(patch.object(start, '__file__', str(folder / 'start.py')))
        use(patch.object(sys, 'prefix', str(self.env)))
        use(patch.object(sys, 'stdin', SimpleNamespace(isatty=lambda: True)))
        use(patch.object(sys, 'argv', ['start.py', '--auto']))
        use(patch.dict(os.environ, {'ERECHNUNG_PKCS11': str(self.module)}))
        self.pcsc = {'pcsc': 'ok', 'readers': [{'name': 'cyberJack RFID', 'present': True}],
                     'module': 'ready', 'certificates': 1}
        self.probe = use(patch.object(reader, 'scan_readers', return_value=self.pcsc))
        self.launch = use(patch.object(start, 'make_server'))
        self.run = use(patch.object(start, '_run'))
        use(patch.object(start, 'load_html', return_value=b'HTML'))
        use(patch.object(start, 'get_font', return_value=b'FONT'))
        self.check = use(patch.object(start, '_validate_invoice'))
        self.signer = Mock(side_effect=AssertionError('Keine Kartenanmeldung im Test'))
        self.sign = Mock(side_effect=AssertionError('Kein Signaturauftrag im Test'))
        use(patch.dict(sys.modules, {
            'card': SimpleNamespace(protected_signer=self.signer, CardError=ValueError),
            'pades': SimpleNamespace(signer_name=lambda cert: 'Testperson', sign_document=self.sign),
            'webauth': SimpleNamespace(verify_pdf=Mock()),
            'webjob': SimpleNamespace(result_bytes=Mock()),
            'pyhanko.sign.timestamps': SimpleNamespace(HTTPTimeStamper=object),
        }))

    def tearDown(self):
        self.signer.assert_not_called()
        self.sign.assert_not_called()

    def launch_auto(self):
        start.main()
        self.prompt.assert_not_called()
        self.run.assert_called_once_with(self.launch.return_value)
        return self.launch.call_args.kwargs

    def test_auto(self):
        launched = self.launch_auto()
        self.probe.assert_called_once_with(str(self.module))
        self.assertIn('REINER SCT · cyberJack RFID · Karte eingelegt', self.console.getvalue())
        self.assertEqual(launched['module_path'], str(self.module))
        self.assertTrue(callable(launched['sign_callback']))

    def test_no_module(self):
        del os.environ['ERECHNUNG_PKCS11']
        self.pcsc.update(module='none', certificates=0)
        self.pcsc['readers'][0]['present'] = False
        self.assertNotIn('sign_callback', self.launch_auto())
        self.probe.assert_called_once_with(None)
        self.assertIn('Bitte Karte einstecken', self.console.getvalue())

    def test_bad_path(self):
        for value in ('missing.dll', '//server/folder/driver.dll', str(self.env),
                      str(self.module.parent / 'nonexistent.dll')):
            with self.subTest(value=value):
                self.assertIsNone(start._automatic_mode(value))
                self.probe.assert_called_with(None)
        self.prompt.assert_not_called()

    def test_not_prepared(self):
        (self.env / 'karte-v34-bereit.txt').unlink()
        self.assertNotIn('sign_callback', self.launch_auto())
        self.probe.assert_called_once_with(None)

    def test_missing_dependency(self):
        self.pcsc.update(module='unavailable', certificates=0)
        self.assertNotIn('sign_callback', self.launch_auto())

    def test_manual_software_ignores_environment(self):
        sys.argv[1] = '--secsigner'
        self.assertNotIn('sign_callback', self.launch_auto())
        self.probe.assert_not_called()

    def test_multiple_or_unusable(self):
        submit = self.launch_auto()['sign_callback']
        for values in [('ready', [object(), object()]), ('no-cert', []), ('error', [])]:
            with patch.object(reader, 'signing_options', return_value=values):
                with self.assertRaisesRegex(start.Hinweis, 'Mehrere|Kein geeignetes'):
                    submit(b'sample', 'hidden', 'de', False)
        self.prompt.assert_not_called()

    def test_sole_choice_still_needs_explicit_approval(self):
        submit = self.launch_auto()['sign_callback']
        cert = SimpleNamespace(not_valid_after=datetime(2099, 1, 1),
                               public_key=SimpleNamespace(algorithm='ec'))
        choice = SimpleNamespace(cert=cert, token_label='Test', fingerprint='test')
        self.prompt.side_effect = None
        self.prompt.return_value = ''
        with patch.object(reader, 'signing_options', return_value=('ready', [choice])):
            with self.assertRaisesRegex(start.Hinweis, 'Freigabe abgebrochen'):
                submit(b'sample', 'hidden', 'de', False)
        self.check.assert_called_once_with(b'sample', 'hidden', display=True)
        self.prompt.assert_called_once()
        self.assertIn('JA', self.prompt.call_args.args[0])


if __name__ == '__main__':
    unittest.main()
