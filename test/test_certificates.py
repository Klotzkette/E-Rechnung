# SPDX-License-Identifier: MIT OR Apache-2.0
"""Auswahl, Kartenwechsel und Ablauf ohne Hardware, Fremdpakete oder PIN."""
from contextlib import ExitStack, nullcontext
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import importlib
from pathlib import Path
import sys
from types import SimpleNamespace as Record
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'Signatur'))
import reader
import start


def fp(value):
    return sha256(value).hexdigest()


class Certificates(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        use = stack.enter_context
        self.path = str(Path(__file__).resolve())
        self.issued = {}
        self.objects = []
        self.now = datetime.now(timezone.utc)
        self.signer = Mock(side_effect=AssertionError('Keine Signatur im Test'))
        self.name = lambda cert: cert.name
        flags = Record(USER_PIN_LOCKED=1, USER_PIN_FINAL_TRY=2, USER_PIN_TO_BE_CHANGED=4,
                       PROTECTED_AUTHENTICATION_PATH=8, TOKEN_INITIALIZED=16)
        p11 = Record(TokenFlag=flags, ObjectClass=Record(CERTIFICATE='cert'),
                     Attribute=Record(CLASS='class', ID='id', VALUE='der'),
                     Mechanism=Record(ECDSA=1, ECDSA_SHA256=2), PROTECTED_AUTH=object())
        for error in ('PKCS11Error', 'TokenNotPresent', 'TokenNotRecognised', 'AttributeTypeInvalid',
                      'AttributeValueInvalid', 'AttributeSensitive', 'PinExpired', 'PinLocked',
                      'PinInvalid', 'PinIncorrect', 'DeviceRemoved', 'FunctionCancelled'):
            setattr(p11, error, type(error, (Exception,), {}))
        loader = Record(load=lambda der, strict: self.issued[der])
        use(patch.dict(sys.modules, {
            'pkcs11': p11, 'asn1crypto': Record(x509=Record(Certificate=loader)),
            'pyhanko.sign.pkcs11': Record(PKCS11Signer=self.signer),
            'pades': Record(signer_name=self.name),
        }))
        sys.modules.pop('card', None)
        self.card = importlib.import_module('card')
        self.session = Record(get_objects=lambda q: self.objects)
        self.token = Record(flags=24, manufacturer_id='Hersteller', label='Interne Kartenbezeichnung',
                            model='Modell', serial=b'123', open=Mock(return_value=nullcontext(self.session)))
        self.token.slot = Record(get_token=lambda: self.token, slot_id=5, get_mechanisms=lambda: [2])
        driver = Record(get_slots=lambda token_present: [self.token.slot])
        use(patch.object(self.card, '_module', return_value=(self.path, driver)))
        use(patch.object(reader, '_system_library', side_effect=OSError()))
        use(patch('builtins.print'))
        use(patch('builtins.input', side_effect=AssertionError('Keine Eingabe im Test')))

    def tearDown(self):
        self.signer.assert_not_called()
        for call in self.token.open.call_args_list:
            self.assertFalse(call.args or call.kwargs, 'Keine Kartenanmeldung erwartet')

    def issue(self, der, key, start_day=-30, end_day=30, usage='non_repudiation', name='Testname'):
        self.objects.append({'id': key, 'der': der})
        self.issued[der] = Record(
            name=name, ca=False, key_usage_value=Record(native={usage}),
            public_key=Record(algorithm='ec'),
            not_valid_before=self.now + timedelta(days=start_day),
            not_valid_after=self.now + timedelta(days=end_day))

    def select(self, fingerprint):
        return start._certificate(self.path, True, self.name, fingerprint)

    def test_expired_same_key(self):
        self.issue(b'old', b'key', end_day=-1)
        self.issue(b'new', b'key')
        self.issue(b'future', b'key', start_day=2)
        self.issue(b'login', b'other', usage='digital_signature')
        status = reader.scan_readers(self.path)
        self.assertEqual(status['certificates'], 1)
        self.assertEqual({r['fingerprint']: r['state'] for r in status['options']},
                         {fp(b'old'): 'expired', fp(b'new'): 'valid', fp(b'future'): 'future'})
        for row in status['options']:
            self.assertEqual(set(row), {'name', 'expires', 'algorithm', 'state', 'fingerprint'})
            if row['state'] == 'expired':
                self.assertEqual(row['expires'], self.issued[b'old'].not_valid_after.date().isoformat())
        self.assertEqual(self.select(fp(b'new')).fingerprint, fp(b'new'))
        for value in (fp(b'old'), fp(b'future'), fp(b'login'), '', False, 'a'*63, 'ab'*32+'\n'):
            with self.subTest(value=value), self.assertRaises(start.Hinweis):
                self.select(value)

    def test_selection_and_swap(self):
        self.issue(b'A', b'a')
        self.issue(b'B', b'b')
        self.assertEqual(reader.scan_readers(self.path)['certificates'], 2)
        with self.assertRaisesRegex(start.Hinweis, 'Mehrere'):
            self.select(None)
        chosen = self.select(fp(b'B').upper())
        self.assertEqual(chosen.key_id, b'b')
        self.objects.pop()
        with self.assertRaises(start.Hinweis):
            self.select(fp(b'B'))
        with self.assertRaises(self.card.CardError), self.card.protected_signer(self.path, chosen):
            self.fail('Geänderte Karte akzeptiert')

    def test_expired_after_selection(self):
        self.issue(b'A', b'a')
        chosen = self.select(fp(b'A'))
        self.issued[b'A'].not_valid_after = self.now - timedelta(seconds=1)
        with self.assertRaises(self.card.CardError), self.card.protected_signer(self.path, chosen):
            self.fail('Abgelaufenes Zertifikat akzeptiert')
        self.assertEqual(reader.scan_readers(self.path)['options'][0]['state'], 'expired')

    def test_ambiguous_and_unsafe(self):
        self.issue(b'A', b'a')
        self.issue(b'B', b'a')
        self.issue(b'C', b'c')
        self.issue(b'C', b'd')
        self.issue(b'no-key', b'')
        self.issue(b'no-name', b'x', name='')
        status = reader.scan_readers(self.path)
        self.assertEqual(status['certificates'], 0)
        self.assertEqual([r['state'] for r in status['options']], ['blocked'] * 6)
        self.objects[:] = self.objects[:1]
        for flags in (16, 25, 26, 28):
            self.token.flags = flags
            self.assertEqual(reader.scan_readers(self.path)['options'][0]['state'], 'blocked')
            with self.assertRaises(start.Hinweis):
                self.select(fp(b'A'))


if __name__ == '__main__':
    unittest.main()
