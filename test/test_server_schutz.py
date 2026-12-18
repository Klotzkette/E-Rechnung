# SPDX-License-Identifier: MIT OR Apache-2.0
"""Lokaler Signaturserver mit synthetischen Aufträgen, ohne Netz oder Signaturkarte."""
from contextlib import redirect_stdout
from hashlib import sha256
from io import BytesIO, StringIO
from pathlib import Path
import re
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, Mock, patch
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'Signatur'))
import start


class Ressourcen(unittest.TestCase):
    def test_limit_auch_vor_den_kopfzeilen_und_freigabe_nach_fehler(self):
        base = start.ThreadingHTTPServer
        with patch.object(base, '__init__', return_value=None):
            server = start._Server()
        server.shutdown_request = Mock()
        addr = ('127.0.0.1', 42)
        with patch.object(base, 'process_request') as launch:
            for i in range(start.MAX_CLIENTS + 1):
                server.process_request(i, addr)
            self.assertEqual(launch.call_count, start.MAX_CLIENTS)
            server.shutdown_request.assert_called_once_with(start.MAX_CLIENTS)
            with patch.object(base, 'process_request_thread', side_effect=OSError):
                with self.assertRaises(OSError):
                    server.process_request_thread(0, addr)
            launch.side_effect = RuntimeError
            with self.assertRaises(RuntimeError):
                server.process_request(99, addr)
            launch.side_effect = None
            server.process_request(100, addr)
            launch.assert_called_with(100, addr)

    def test_sitzungsadresse_nur_bei_manuellem_browserstart(self):
        for ok in (True, False):
            with self.subTest(ok=ok), patch.object(start.webbrowser, 'open', return_value=ok):
                server = MagicMock(url='http://127.0.0.1:4141/privat/')
                with redirect_stdout(StringIO()) as out:
                    start._run(server)
                self.assertEqual(server.url in out.getvalue(), not ok)
                server.serve_forever.assert_called_once_with()

    def test_dateisperre_darf_bereinigung_nicht_stoppen(self):
        folder = Mock()
        folder.cleanup.side_effect = PermissionError('privater Dateiname')
        job = start._Auftrag('auftrag', 0, temporary=folder)
        with redirect_stdout(StringIO()) as out:
            job.close()
            job.close()
        self.assertNotIn('privater Dateiname', out.getvalue())
        folder.cleanup.assert_called_once_with()
        self.assertIsNone(job.temporary)


class Sitzung(unittest.TestCase):
    PDF = b'%PDF-1.7\nSynthetic test bytes\n%%EOF'
    HOST = '127.0.0.1:4040'

    def setUp(self):
        self.callback = Mock(return_value=b'%PDF-1.7\nSigned')
        server = SimpleNamespace(server_port=4040, server_close=Mock())
        with patch.object(start, '_Server', return_value=server) as ctor:
            self.server = start.make_server(b'Formular', b'', webrun_callback=self.callback)
            self.handler = ctor.call_args.args[1]
        self.path = urlsplit(server.url).path
        self.addCleanup(server.server_close)

    def request(self, path, headers=(), data=None, disconnect=False):
        method = 'GET' if data is None else 'POST'
        request = [method + ' ' + path + ' HTTP/1.1', 'Host: ' + self.HOST, *headers]
        buf = BytesIO(('\r\n'.join(request) + '\r\n\r\n').encode() + (data or b''))
        out = BytesIO()

        def send(value):
            if disconnect and value.startswith(b'-Init'):
                raise BrokenPipeError
            out.write(value)

        sock = SimpleNamespace(makefile=lambda *_: buf, sendall=send, settimeout=Mock())
        self.handler(sock, ('127.0.0.1', 4111), self.server)
        return out.getvalue()

    def job(self, disconnect=False, detached=False):
        headers = ['Origin: http://' + self.HOST, 'Content-Type: application/pdf',
                   'Content-Length: ' + str(len(self.PDF)), 'X-Sign-Style: hidden',
                   'X-Sign-Lang: de', 'X-Sign-Stamp: 0']
        if detached:
            headers.extend(['X-Doc-Format: cades', 'X-Doc-Page: 0',
                            'X-Doc-Hash: ' + sha256(self.PDF).hexdigest()])
        route = 'document-job' if detached else 'job'
        with patch.object(start, '_validate_invoice'), patch.dict(
                sys.modules, {'genericsign': SimpleNamespace(inspect_pdf=Mock(), prepared_field_name=Mock())}):
            response = self.request(self.path + route, headers, self.PDF, disconnect)
        self.assertIn(b' 200 ', response)
        return urlsplit(re.search(rb'-PostURL ([^\r]+)', response)[1].decode()).path

    def test_sitzung_und_herkunft(self):
        live = self.request(self.path)
        self.assertIn(b' 200 ', live)
        self.assertNotIn(b'Python/', live)
        self.assertIn(b'Cache-Control: no-store', live)
        self.assertIn(b'Referrer-Policy: no-referrer', live)
        for headers in [['Host: ' + self.HOST], ['Origin: https://example.invalid'],
                        ['Sec-Fetch-Site: cross-site'], ['Transfer-Encoding: chunked']]:
            self.assertIn(b' 403 ', self.request(self.path, headers))
        self.assertIn(b' 403 ', self.request(self.path + 'cancel', data=b''))
        self.assertNotIn(b'Formular', self.request('/'))

    def test_nach_verbindungsabbruch_sofort_neuer_auftrag(self):
        with self.assertRaises(BrokenPipeError):
            self.job(disconnect=True)
        self.job()

    def test_separate_rueckgabe_begrenzt_vor_dem_einlesen(self):
        path = self.job(detached=True)
        headers = ['Content-Type: application/x-www-form-urlencoded',
                   'Content-Length: ' + str(start.MAX_DETACHED_FORM + 1)]
        with patch.object(self.handler, 'read_body') as read:
            self.assertIn(b' 413 ', self.request(path, headers, b''))
            read.assert_not_called()

    def test_spaete_antwort_nach_abbruch_unveraendert_verwerfen(self):
        first = self.job()
        headers = ['Content-Type: application/x-www-form-urlencoded', 'Content-Length: 3']

        def cancel_during_check(*_):
            self.request(self.path + 'cancel', ['Origin: http://' + self.HOST], b'')
            self.job()
            return b'%PDF-1.7\nSigned'
        self.callback.side_effect = cancel_during_check
        self.assertIn(b' 410 ', self.request(first, headers, b'x=y'))
        self.assertIn(b' 404 ', self.request(first, headers, b'x=y'))
        self.assertIn(b' 202 ', self.request(self.path + 'result'))

    def test_abschluss_enthaelt_keine_auftragsdaten(self):
        self.job()
        response = self.request('/secsigner-fertig')
        self.assertIn(b' 200 ', response)
        self.assertNotIn(self.path.encode(), response)
        self.assertNotIn(b'%PDF', response)
        self.assertIn(b' 202 ', self.request(self.path + 'result'))

    def test_antwortfehler_bleibt_erklaerbar(self):
        callback = self.job()
        reply = self.request(callback, ['Content-Type: text/xml', 'Content-Length: 1'], b'X')
        self.assertIn(b' 415 ', reply)
        self.assertIn('Rückgabeformat'.encode(), self.request(self.path + 'result'))
