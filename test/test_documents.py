# SPDX-License-Identifier: MIT OR Apache-2.0
"""Dokumentaufträge ohne Netzwerk, Kartenleser oder Signaturbibliotheken."""
from base64 import b64encode
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.parse import urlencode, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'Signatur'))
import start
import webjob


PDF = b'%PDF-1.7\nSynthetic test bytes\n%%EOF'
ORIGIN = 'http://127.0.0.1:41230'


class Documents(unittest.TestCase):
    def setUp(self):
        self.sign = Mock(return_value=b'signed')
        with patch.object(start, '_Server', return_value=SimpleNamespace(server_port=41230)) as ctor:
            self.server = start.make_server(b'', b'', sign_callback=self.sign)
            self.handler = ctor.call_args.args[1]

    def post(self, extra=(), route='document-card'):
        fields = {'Host': ORIGIN[7:], 'Origin': ORIGIN, 'Content-Type': 'application/pdf',
                  'Content-Length': str(len(PDF)), 'X-Doc-Hash': sha256(PDF).hexdigest(),
                  'X-Doc-Page': '2', 'X-Doc-Format': 'pades', 'X-Sign-Style': 'hidden',
                  'X-Sign-Lang': 'de', 'X-Sign-Stamp': '0'}
        fields.update(extra)
        head = 'POST ' + urlsplit(self.server.url).path + route + ' HTTP/1.1\r\n'
        head += ''.join(f'{k}: {v}\r\n' for k, v in fields.items())
        data = (head + '\r\n').encode('ascii') + PDF
        out = BytesIO()
        sock = SimpleNamespace(makefile=lambda *_: BytesIO(data), sendall=out.write, settimeout=Mock())
        self.handler(sock, ('127.0.0.1', 12345), self.server)
        return out.getvalue()

    def test_only_the_reviewed_pdf_is_accepted(self):
        for route in ('inspect', 'render', 'prepare', 'document-card'):
            with self.subTest(route=route):
                self.assertIn(b' 403 ', self.post({'Origin': 'https://example.invalid'}, route))
                self.assertIn(b' 409 ', self.post({'X-Doc-Hash': '0' * 64}, route))
        self.sign.assert_not_called()

    def test_invalid_options_never_call_the_card(self):
        for bad in ({'X-Doc-Page': '-1'}, {'X-Doc-Page': '1000'}, {'X-Doc-Format': 'other'},
                    {'X-Sign-Style': 'time', 'X-Doc-Box': 'NaN,30'},
                    {'X-Doc-Box': '0,0'}, {'X-Card-Fingerprint': 'unknown'},
                    {'X-Doc-Format': 'cades', 'X-Sign-Style': 'name', 'X-Doc-Box': '1,2'}):
            with self.subTest(bad=bad):
                self.assertIn(b' 400 ', self.post(bad))
        self.sign.assert_not_called()

    def test_visible_field_and_detached_signature(self):
        self.assertIn(b' 200 ', self.post({'X-Sign-Style': 'date', 'X-Doc-Box': '38.5,72'}))
        self.sign.assert_called_once_with(PDF, 'date', 'de', False, spec=(False, 2, [38.5, 72, 180, 46]))
        self.sign.reset_mock()
        self.assertIn(b'Content-Type: application/pkcs7-signature', self.post({'X-Doc-Format': 'cades'}))
        self.sign.assert_called_once_with(PDF, 'hidden', 'de', False, spec=(True, 2, None))

    def test_webrun_detached_requires_one_verified_signature(self):
        request = webjob.request_bytes(PDF, 'hidden', ORIGIN + '/' + 'a' * 43 + '/', detached=True)
        self.assertIn(b'-SignatureFormatType 0\r\n', request)
        self.assertIn(b'-PostSignedData off\r\n', request)
        self.assertNotIn(b'PDFAnnotation', request)
        verify = Mock()
        raw = urlencode({'Signature.0': b64encode(b'test')}).encode()
        with patch.dict(sys.modules, {'genericsign': SimpleNamespace(verify_detached=verify)}):
            for bad in (b'', raw + b'&Signature=YQ==', b'Signature=!'):
                with self.assertRaises(ValueError):
                    webjob.detached_result(PDF, bad)
            verify.assert_not_called()
            self.assertEqual(webjob.detached_result(PDF, raw), b'test')
            verify.assert_called_once_with(PDF, b'test')
            verify.side_effect = ValueError('falsches PDF')
            with self.assertRaisesRegex(ValueError, 'falsches PDF'):
                webjob.detached_result(PDF, raw)
