# SPDX-License-Identifier: MIT OR Apache-2.0
"""Formular mit lokaler Kartenfreigabe. Nur für den interaktiven Start."""
import argparse
import asyncio
import base64
from dataclasses import dataclass
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import re
import secrets
import sys
import threading
from time import monotonic
import unicodedata
from urllib.parse import urlsplit
import webbrowser

FORM_NAME = 'E-Rechnung.html'
HTML_DIGEST = 'ae816b42f28a19aeae78e1e056007f3472288b26c31fdf5628b721481d90bc3b'
MAX_PDF = 32 * 1024 * 1024
MAX_FORM = 96 * 1024 * 1024
MAX_DETACHED_FORM = 4 * 1024 * 1024
MAX_CLIENTS = 12


class Hinweis(Exception):
    """Nur feste, für die Anzeige im Browser bestimmte Texte."""


@dataclass(repr=False)
class _Auftrag:
    path: str
    deadline: float
    original: bytes = b''
    state: str = 'creating'
    failure: int = 0
    signed: bytes = b''
    style: str = ''
    generic: bool = False
    detached: bool = False
    field: str = 'Unterschrift'
    opened: bool = False
    temporary: object = None

    def close(self):
        if self.temporary is not None:
            folder = self.temporary
            self.temporary = None
            try:
                folder.cleanup()
            except OSError:
                # Eine gesperrte Datei darf den lokalen Server nicht beenden.
                print('Temporäre Auftragsdatei konnte nicht vollständig entfernt werden.')


class _Server(ThreadingHTTPServer):
    allow_reuse_address = False

    def __init__(self, *args, **kwargs):
        self._slots = threading.BoundedSemaphore(MAX_CLIENTS)
        super().__init__(*args, **kwargs)

    def process_request(self, request, client_address):
        # Auch Verbindungen ohne vollständige HTTP-Kopfzeilen belegen einen Platz.
        if not self._slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._slots.release()

    def get_request(self):
        conn, peer = super().get_request()
        conn.settimeout(15)
        return conn, peer

    def handle_error(self, request, client_address):
        # Auch bei einem Verbindungsabbruch keine Dokument- oder Sitzungsdaten loggen.
        pass


def make_server(html: bytes, css: bytes, sign_callback=None, tsa_enabled=False, webrun_callback=None, *,
                module_path=None, handoff_callback=None):
    """Liefert den gebundenen Server. Aufruf über server.url und serve_forever()."""
    prefix = '/' + secrets.token_urlsafe(32) + '/'
    marker = b'name="local-signing" content="off"'
    webrun = webrun_callback is not None
    ready = (b'ready-ts' if tsa_enabled else b'ready') if sign_callback else b'secsigner'
    page = html.replace(marker, b'name="local-signing" content="' + ready + b'"', 1)
    hashes = ' '.join(
        "'sha256-" + base64.b64encode(hashlib.sha256(js).digest()).decode() + "'"
        for js in re.findall(rb'<script>(.*?)</script>', page.replace(b'\r\n', b'\n'), re.S)
    )
    policy = ("default-src 'none'; base-uri 'none'; frame-ancestors 'none'; "
              "script-src " + (hashes or "'none'") + "; style-src 'self' 'unsafe-inline'; "
              "connect-src 'self'; img-src 'self' data: blob:; font-src data: blob:; "
              "form-action 'self'")
    busy = threading.Lock()
    job_lock = threading.Lock()
    job = None

    def expire():
        nonlocal job
        with job_lock:
            if job is not None and monotonic() >= job.deadline:
                job.close()
                job = None

    class Handler(BaseHTTPRequestHandler):
        def version_string(self):
            return 'E-Rechnung'

        def log_message(self, *args):
            pass

        def send_error(self, code, message=None, explain=None):
            self.reply(code, "Anfrage abgelehnt.")

        def reply(self, status, data, mime='text/plain; charset=utf-8'):
            self.close_connection = True
            if isinstance(data, str):
                data = data.encode('utf-8')
            self.send_response(status)
            self.send_header('Content-Type', mime)
            if mime == 'application/octet-stream':
                self.send_header('Content-Disposition', 'attachment; filename="Rechnung.secsignerwr"')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Connection', 'close')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Referrer-Policy', 'no-referrer')
            self.send_header('Content-Security-Policy', policy)
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('X-Frame-Options', 'DENY')
            self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
            self.end_headers()
            if self.command != 'HEAD':
                self.wfile.write(data)

        def allowed(self):
            values = self.headers.get_all
            return (
                self.client_address[0] == '127.0.0.1'
                and self.request_version in ('HTTP/1.0', 'HTTP/1.1')
                and values('Host') == [host]
                and values('Origin') in (None, [origin])
                and values('Referer') in (None, [origin + prefix])
                and values('Sec-Fetch-Site') in (None, ['none'], ['same-origin'])
                and not self.requestline.split()[1].startswith('//')
                and not any(k in self.headers for k in ('Transfer-Encoding', 'Content-Encoding', 'Expect'))
            )

        def do_GET(self):
            nonlocal job
            if not self.allowed() or self.headers.get_all('Content-Length') not in (None, ['0']):
                return self.send_error(403)
            if webrun and self.path == '/secsigner-fertig':
                return self.reply(200, 'Rückgabe beendet. Bitte das Ergebnis im Rechnungsformular prüfen.')
            if self.path == prefix:
                return self.reply(200, page, 'text/html; charset=utf-8')
            if webrun:
                expire()
                with job_lock:
                    if self.path == prefix + 'result':
                        if job is None:
                            response = (422, 'Der Auftrag wurde abgebrochen, ist abgelaufen oder nicht vorhanden.')
                        elif job.state == 'failed':
                            messages = {
                                408: 'Zeitüberschreitung bei der Rückgabe von SecSigner.',
                                413: 'Die Rückgabe ist zu groß. Bitte kleinere PDF oder separate Signatur wählen.',
                                415: 'Unerwartetes Rückgabeformat. SecSigner Web-Run und Ausgabeformat prüfen.',
                            }
                            response = (422, messages.get(job.failure,
                                'SecSigner-Rückgabe ungültig. Signaturformat und unveränderte PDF prüfen.'))
                            job = None
                        elif job.state == 'done':
                            response = (200, job.signed, 'application/pkcs7-signature' if job.detached else 'application/pdf')
                            job = None
                        else:
                            response = (202, 'SecSigner wird ausgeführt.')
                    elif (job is not None and job.state == 'waiting'
                          and self.path in (job.path + 'cancel', job.path + 'error')):
                        job.close()
                        job = None
                        response = (200, 'OK')
                    else:
                        response = (404, 'Unbekannter Auftrag.')
                return self.reply(*response)
            self.send_error(404)

        def read_body(self, length):
            deadline = monotonic() + 15
            buffer = bytearray()
            while len(buffer) < length:
                seconds = deadline - monotonic()
                if seconds <= 0:
                    raise TimeoutError
                self.connection.settimeout(seconds)
                chunk = self.rfile.read1(min(length - len(buffer), 256 * 1024))
                if not chunk:
                    break
                buffer.extend(chunk)
            self.connection.settimeout(15)
            return bytes(buffer)

        def new_job(self, current, pdf, style):
            nonlocal job
            try:
                from webjob import request_bytes
                if current.generic:
                    from genericsign import inspect_pdf, prepared_field_name
                    inspect_pdf(pdf)
                    if not current.detached:
                        current.field = prepared_field_name(pdf)
                else:
                    _validate_invoice(pdf, style, display=False)
                payload = request_bytes(pdf, style, origin + current.path, current.field, current.detached)
            except Exception:
                return self.reply(422, 'Rechnung oder Signaturfeld für SecSigner nicht verwendbar.')
            with job_lock:
                active = job is current and monotonic() < current.deadline
                if active:
                    current.original = pdf
                    current.style = style
                    current.state = 'waiting'
            if not active:
                return self.reply(422, 'Auftrag abgebrochen oder abgelaufen.')
            try:
                self.reply(200, payload, 'application/octet-stream')
            except OSError:
                # Der Browser konnte den Auftrag nicht übernehmen. Wiederholungen
                # dürfen weder zehn Minuten warten noch einen Folgeauftrag löschen.
                with job_lock:
                    if job is current and current.state == 'waiting':
                        current.close()
                        job = None
                raise

        def receive_result(self):
            expire()
            with job_lock:
                current = job
                if (current is None or current.state != 'waiting'
                        or self.path != current.path + 'result'):
                    current = None
                else:
                    # Genau ein Rückruf darf diesen Auftrag bearbeiten.
                    current.state = 'checking'
            if current is None:
                return self.send_error(404)
            status, signed = 422, b''
            try:
                types = self.headers.get_all('Content-Type', [])
                sizes = self.headers.get_all('Content-Length', [])
                if len(types) != 1 or not re.fullmatch(
                    r'application/x-www-form-urlencoded(?:\s*;\s*charset\s*=\s*(?:"[\w.-]+"|[\w.-]+))?',
                    types[0], re.I | re.ASCII
                ):
                    status = 415
                elif len(sizes) != 1 or not re.fullmatch('[1-9][0-9]{0,9}', sizes[0]):
                    status = 400
                elif int(sizes[0]) > (MAX_DETACHED_FORM if current.detached else MAX_FORM):
                    status = 413
                else:
                    raw = self.read_body(int(sizes[0]))
                    if len(raw) != int(sizes[0]):
                        raise ValueError
                    if current.detached:
                        from webjob import detached_result
                        signed = detached_result(current.original, raw)
                    elif current.generic:
                        from webjob import result_bytes
                        from genericsign import verify_external
                        signed = result_bytes(current.original, raw, verifier=verify_external)
                    else:
                        signed = webrun_callback(current.original, raw)
                    if not isinstance(signed, bytes) or (not current.detached and not signed.startswith(b'%PDF-')):
                        raise ValueError
                    status = 200
            except TimeoutError:
                status = 408
            except Exception:
                status = 422
            with job_lock:
                # Ein während der Prüfung abgebrochener Auftrag bleibt abgebrochen.
                if job is not current or monotonic() >= current.deadline:
                    status = 410
                else:
                    current.close()
                    current.original = b''
                    current.signed = signed if status == 200 else b''
                    current.failure = status
                    current.state = 'done' if status == 200 else 'failed'
            self.reply(status, 'OK' if status == 200 else 'Rückgabe abgelehnt.')

        def answer_json(self, data):
            self.reply(200, json.dumps(data).encode('ascii'), 'application/json')

        def check_readers(self):
            if not busy.acquire(blocking=False):
                return self.send_error(409)
            try:
                from reader import scan_readers
                result = scan_readers(module_path)
                if sys.platform == 'win32' and webrun:
                    from desktop import secsigner_status
                    result['secsigner'] = secsigner_status()
            except Exception:
                return self.send_error(503)
            finally:
                busy.release()
            self.answer_json(result)

        def open_application(self):
            from desktop import open_request
            from webjob import request_bytes
            expire()
            with job_lock:
                current = job
                if current is None or current.state != 'waiting' or current.opened:
                    return self.send_error(409)
                if self.headers.get_all('X-Invoice-SHA256') != [hashlib.sha256(current.original).hexdigest()]:
                    return self.send_error(409)
                current.opened = True
                # Keine vom Browser vorgegebenen Dateinamen, Ziele oder Programmparameter.
                payload = request_bytes(current.original, current.style, origin + current.path, current.field, current.detached)
            try:
                folder = open_request(payload)
            except Exception:
                return self.reply(422, 'Bitte den Auftrag manuell in SecSigner öffnen.')
            with job_lock:
                current.temporary = folder
                if job is not current or current.state != 'waiting':
                    current.close()
            self.reply(200, 'OK')

        def handoff_to_boreum(self):
            h = self.headers
            sizes = h.get_all('Content-Length', [])
            styles = h.get_all('X-Sign-Style', [])
            if (h.get_all('Content-Type') != ['application/pdf'] or len(sizes) != 1
                    or not re.fullmatch('[1-9][0-9]{0,9}', sizes[0]) or int(sizes[0]) > MAX_PDF
                    or len(styles) != 1 or styles[0] not in ('name', 'hidden')):
                return self.send_error(400)
            if not busy.acquire(blocking=False):
                return self.send_error(409)
            try:
                raw = self.read_body(int(sizes[0]))
                if len(raw) != int(sizes[0]) or not raw.startswith(b'%PDF-1.7'):
                    return self.send_error(422)
                _validate_invoice(raw, styles[0], display=False)
                response = handoff_callback(raw)
            except Exception:
                return self.reply(422, 'Übergabe nicht möglich. Bitte die PDF selbst öffnen.')
            finally:
                busy.release()
            self.answer_json(response)

        def document_view(self, kind):
            """Keine Dateinamen oder Pfade vom Browser. Nur die angezeigten Bytes verwenden."""
            h = self.headers
            if (h.get_all('Content-Type') != ['application/pdf'] or
                    len(h.get_all('Content-Length', [])) != 1 or
                    not re.fullmatch('[1-9][0-9]{0,8}', h['Content-Length']) or
                    int(h['Content-Length']) > MAX_PDF):
                return self.send_error(400)
            if not busy.acquire(blocking=False):
                return self.send_error(409)
            try:
                blob = self.read_body(int(h['Content-Length']))
                if len(blob) != int(h['Content-Length']) or not blob.startswith(b'%PDF-'):
                    return self.send_error(400)
                if h.get_all('X-Doc-Hash') != [hashlib.sha256(blob).hexdigest()]:
                    return self.send_error(409)
                from genericsign import inspect_pdf, prepare_pdf
                if kind == 'inspect':
                    return self.answer_json(inspect_pdf(blob))
                if kind == 'render':
                    from preview_pdf import render
                    number = _page_number(h)
                    return self.reply(200, render(blob, number), 'image/png')
                if kind == 'prepare':
                    style = h.get('X-Sign-Style')
                    if (style not in ('hidden','name','date','time')
                            or h.get_all('X-Sign-Style') != [style]):
                        return self.send_error(400)
                    prepared = prepare_pdf(blob, style, _page_number(h), _box(h,style))
                    if len(prepared) > MAX_PDF or not prepared.startswith(blob):
                        return self.send_error(422)
                    return self.reply(200, prepared, 'application/pdf')
                return self.send_error(404)
            except Exception:
                return self.reply(422, 'PDF nicht lesbar oder für diese Aktion ungeeignet. '
                                  'Bitte Schutz, Seitenformat, vorhandene Signaturen und Kartenstart prüfen.')
            finally:
                busy.release()

        def do_POST(self):
            nonlocal job
            h = self.headers
            if not self.allowed():
                return self.send_error(403)
            if webrun and not self.path.startswith(prefix):
                return self.receive_result()
            if h.get('Origin') != origin:
                return self.send_error(403)
            if self.path in (prefix + 'readers', prefix + 'open'):
                if h.get_all('Content-Length') not in (None, ['0']):
                    return self.send_error(400)
                if self.path == prefix + 'readers':
                    return self.check_readers()
                if webrun:
                    return self.open_application()
                return self.send_error(404)
            if self.path == prefix + 'boreum' and handoff_callback is not None:
                return self.handoff_to_boreum()
            if webrun and self.path == prefix + 'cancel':
                if h.get_all('Content-Length') not in (None, ['0']):
                    return self.send_error(400)
                with job_lock:
                    if job is not None:
                        job.close()
                    job = None
                return self.reply(200, 'OK')
            if self.path in {prefix+'inspect', prefix+'render', prefix+'prepare'}:
                return self.document_view(self.path[len(prefix):])
            generic = self.path in (prefix+'document-job', prefix+'document-card')
            web_request = webrun and self.path in (prefix+'job', prefix+'document-job')
            if not web_request and not (self.path in (prefix+'card', prefix+'document-card') and sign_callback):
                return self.send_error(404)
            if h.get_all('Content-Type') != ['application/pdf']:
                return self.send_error(415)
            fields = ('Content-Length', 'X-Sign-Style', 'X-Sign-Lang', 'X-Sign-Stamp')
            if any(len(h.get_all(k, [])) != 1 for k in fields):
                return self.send_error(400)
            length, style, lang, stamp = (h[k] for k in fields)
            if (style not in ('hidden', 'name', 'date', 'time') or lang not in ('de', 'en')
                    or stamp not in ('1', '0') or not re.fullmatch('[1-9][0-9]{0,9}', length)):
                return self.send_error(400)
            fingerprints = h.get_all('X-Card-Fingerprint', [])
            if fingerprints and (web_request or len(fingerprints) != 1
                                 or not re.fullmatch('[a-f0-9]{64}', fingerprints[0])):
                return self.send_error(400)
            fingerprint = fingerprints[0] if fingerprints else None
            detached = False
            if generic:
                try:
                    formats = h.get_all('X-Doc-Format')
                    if formats not in (['pades'], ['cades']):
                        raise ValueError
                    detached = formats == ['cades']
                    if detached and (style != 'hidden' or stamp != '0'):
                        raise ValueError
                    spec = (detached, _page_number(h), _box(h,style))
                except ValueError:
                    return self.send_error(400)
            if stamp == '1' and (web_request or not tsa_enabled):
                return self.reply(400, 'Es ist kein Zeitstempeldienst eingerichtet.')
            if int(length) > MAX_PDF:
                return self.reply(413, 'Die PDF-Datei ist größer als 32 MB.')
            if not busy.acquire(blocking=False):
                return self.reply(409, 'Es läuft bereits eine Signaturanfrage.')
            current = None
            try:
                if web_request:
                    expire()
                    with job_lock:
                        if job is None:
                            current = job = _Auftrag('/' + secrets.token_urlsafe(32) + '/', monotonic() + 600)
                    if current is None:
                        return self.reply(409, 'Es gibt bereits einen Auftrag für SecSigner.')
                try:
                    data = self.read_body(int(length))
                except TimeoutError:
                    return self.send_error(408)
                if generic and h.get_all("X-Doc-Hash") != [hashlib.sha256(data).hexdigest()]:
                    return self.send_error(409)
                if len(data) != int(length) or not data.startswith(b'%PDF-' if generic else b'%PDF-1.7'):
                    return self.reply(400, 'Das Rechnungs-PDF ist unvollständig oder ungültig.')
                if web_request:
                    current.generic, current.detached = generic, detached
                    return self.new_job(current, data, style)
                try:
                    options = {}
                    if fingerprint:
                        options['fingerprint'] = fingerprint
                    if generic:
                        options['spec'] = spec
                    result = sign_callback(data, style, lang, stamp == '1', **options)
                except Hinweis as exc:
                    return self.reply(422, str(exc))
                except Exception:
                    return self.reply(500, 'Signatur fehlgeschlagen. Bitte das lokale Fenster prüfen.')
                self.reply(200, result, 'application/pkcs7-signature' if detached else 'application/pdf')
            finally:
                if current is not None:
                    with job_lock:
                        if job is current and current.state == 'creating':
                            job = None
                busy.release()

    server = _Server(('127.0.0.1', 0), Handler)
    if webrun:
        server.service_actions = expire
        close = server.server_close

        def cleanup():
            nonlocal job
            with job_lock:
                if job is not None:
                    job.close()
                    job = None
            close()
        server.server_close = cleanup
    host = '127.0.0.1:' + str(server.server_port)
    origin = 'http://' + host
    server.url = origin + prefix
    return server


def _text(value):
    clean = ''.join(c if unicodedata.category(c)[0] != 'C' else ' ' for c in str(value))
    clean = ' '.join(clean.split())
    return clean[:160] + ('…' if len(clean) > 160 else '')


def _summary(xml, display=True):
    # Formular-XML in UTF-8. Keine externen Entitäten oder DTD.
    from xml.etree import ElementTree as ET
    if len(xml) > 4 * 1024 * 1024 or b'<!' in xml or b'\0' in xml:
        raise ValueError
    root = ET.fromstring(xml.decode('utf-8'))
    ns = {'r': 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
          'a': 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100'}

    def field(path):
        items = root.findall(path, ns)
        if len(items) != 1 or len(items[0]) or not items[0].text:
            raise ValueError
        return _text(items[0].text)

    trade = 'r:SupplyChainTradeTransaction/a:ApplicableHeaderTrade'
    settlement = trade + 'Settlement/a:'
    number = field('r:ExchangedDocument/a:ID')
    buyer = field(trade + 'Agreement/a:BuyerTradeParty/a:Name')
    amount = field(settlement + 'SpecifiedTradeSettlementHeaderMonetarySummation/a:DuePayableAmount')
    currency = field(settlement + 'InvoiceCurrencyCode')
    if display:
        print('Aus der eingebetteten XML, bitte mit der Vorschau vergleichen.')
        print('  Nummer       ', number)
        print('  Empfänger    ', buyer)
        print('  Zahlbetrag   ', amount, currency)


def _validate_invoice(pdf, style, display):
    from pades import _attachments, _check_field
    from pyhanko.pdf_utils.reader import PdfFileReader
    reader = PdfFileReader(io.BytesIO(pdf), strict=True)
    _check_field(reader, style)
    _attachments(reader)  # Prüft auch die entpackte Größe vor dem Zugriff.
    _summary(reader.root['/AF'][0]['/EF']['/F'].data, display=display)


def _run(server):
    with server:
        print('Lokale Sitzung. Dieses Fenster geöffnet lassen. Mit Strg+C beenden.')
        try:
            opened = webbrowser.open(server.url, new=2)
        except (OSError, webbrowser.Error):
            opened = False
        if not opened:
            print('Browser bitte manuell öffnen. Private Sitzungsadresse nicht weitergeben:', server.url)
        server.serve_forever()


def load_html(folder):
    file = folder / FORM_NAME
    if not file.is_file():
        file = folder / 'docs' / 'index.html'
    html = file.read_bytes()
    if hashlib.sha256(html).hexdigest() != HTML_DIGEST:
        raise SystemExit('Das Formular stimmt nicht mit der gelieferten Version überein. Start abgebrochen.')
    return html


def get_font(html):
    face = re.search(rb'<script type="application/octet-stream" id="schrift-normal">(.*?)</script>', html, re.S)
    if not face:
        raise SystemExit('Die Schrift für das Signaturfeld fehlt.')
    return base64.b64decode(b''.join(face[1].split()), validate=True)


def _trusted_module(value):
    """Nur ein vom Benutzer ausdrücklich eingerichteter lokaler Herstellerpfad."""
    from boreum import _check_path, _windows_folder
    path = Path(value)
    if not path.is_absolute() or str(path).startswith(('//', '\\\\')):
        raise ValueError
    if sys.platform == 'win32':
        if path.suffix.casefold() != '.dll' or ':' in str(path)[2:]:
            raise ValueError
        _windows_folder(path.parent)
        _check_path(path.parent)
        import stat
        if path.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError
    path = path.resolve(strict=True)
    if not path.is_file() or str(path).startswith(('//', '\\\\')):
        raise ValueError
    return str(path)


def _automatic_mode(module):
    """Nur Geräte und öffentliche Zertifikate lesen, niemals anmelden oder signieren."""
    from reader import scan_readers
    if module:
        try:
            env = Path(__file__).resolve().parent / '.sec-env'
            if (not (sys.stdin and sys.stdin.isatty())
                    or not (env / 'karte-v36-bereit.txt').is_file() or not env.samefile(sys.prefix)):
                raise ValueError
            module = _trusted_module(module)
        except (ValueError, OSError, RuntimeError):
            print('Direkter Kartenstart nicht möglich. Kartenumgebung, Herstellerpfad und Konsole prüfen.')
            module = None
    status = scan_readers(module)
    if status['pcsc'] != 'ok':
        print('PC/SC nicht verfügbar. Bitte den Smartcard-Dienst und Lesertreiber prüfen.')
    elif not status['readers']:
        print('Kein Kartenleser erkannt. Bitte den Leser anschließen und im Formular erneut prüfen.')
    for device in status['readers']:
        name = _text(device['name'])
        brand = 'REINER SCT' if re.search(r'reiner[\s_-]*sct|cyber[\s_-]*jack', name, re.I) else 'Kartenleser'
        state = {True: 'Karte eingelegt', False: 'Bitte Karte einstecken', None: 'Status unbekannt'}
        print(brand, '·', name, '·', state[device['present']])
    if not module:
        return None
    if status['module'] == 'unavailable':
        print('Der eingerichtete PKCS#11-Treiber ist nicht verfügbar. Start mit Signatursoftware.')
        return None
    print('Direkter Kartenmodus. Geeignete Signaturzertifikate:', status['certificates'])
    if status['certificates'] > 1:
        print('Mehrere Signaturzertifikate. Bitte im Formular eines auswählen.')
    return module


def _certificate(module, automatic, signer_name, fingerprint=None):
    from reader import signing_options
    status, choices = signing_options(module)
    if status != 'ready' or not choices:
        raise Hinweis('Kein geeignetes Signaturzertifikat mit geschützter PIN-Eingabe gefunden.')
    # Nie auf ein anderes Zertifikat ausweichen, auch wenn nur noch eines da ist.
    if fingerprint is not None:
        if not isinstance(fingerprint, str) or not re.fullmatch('[a-fA-F0-9]{64}', fingerprint):
            raise Hinweis('Ungültiger Zertifikat-Fingerabdruck.')
        choices = [c for c in choices if c.fingerprint == fingerprint.lower()]
        if len(choices) != 1:
            raise Hinweis('Gewähltes Zertifikat nicht eindeutig verfügbar oder nicht mehr gültig. '
                          'Bitte erneut prüfen und auswählen.')
    if automatic and len(choices) != 1:
        raise Hinweis('Mehrere Signaturzertifikate gefunden. Bitte im Formular eines auswählen.')
    for i, choice in enumerate(choices, 1):
        print(f'[{i}]' if len(choices) > 1 else 'Signatur mit', _text(signer_name(choice.cert)),
              '·', choice.cert.public_key.algorithm.upper(), '·', _text(choice.token_label),
              '· gültig bis', choice.cert.not_valid_after.date())
        print('    Zertifikat SHA-256', choice.fingerprint)
    if len(choices) == 1:
        return choices[0]
    selected = input('Zertifikat auswählen (Nummer, sonst Abbruch): ').strip()
    if selected not in map(str, range(1, len(choices) + 1)):
        raise Hinweis('Zertifikatauswahl abgebrochen.')
    return choices[int(selected) - 1]




def _page_number(headers):
    v = headers.get_all('X-Doc-Page', [])
    if len(v) != 1 or not re.fullmatch('0|[1-9][0-9]{0,2}', v[0]):
        raise ValueError
    return int(v[0])


def _box(headers, style):
    fields = headers.get_all('X-Doc-Box', [])
    if style == 'hidden' and not fields:
        return None
    if style == 'hidden' or len(fields) != 1 or len(fields[0]) > 50:
        raise ValueError
    values = fields[0].split(',')
    if len(values) != 2 or not all(re.fullmatch(r'[0-9]{1,6}(\.[0-9]{1,4})?', v) for v in values):
        raise ValueError
    return [float(v) for v in values] + [180, 46]


def _accept_document(pdf, style, lang, stamp, fingerprint, spec, select, module, font, tsa):
    from card import protected_signer
    from genericsign import inspect_pdf, sign_pdf, detached
    meta = inspect_pdf(pdf)
    sidecar, page, box = spec
    if page >= meta['count']:
        raise Hinweis('Seite fehlt.')
    if meta['locked'] and not sidecar:
        raise Hinweis('Geschütztes PDF. Nur separate Signatur möglich.')
    sheet = meta['pages'][page]
    if box and (box[0] + box[2] > sheet['width'] or box[1] + box[3] > sheet['height']):
        raise Hinweis('Das Feld liegt außerhalb der Seite.')
    if stamp and sidecar:
        raise Hinweis('Zeitstempel ist hier nur für die PDF-Signatur möglich.')
    print('\nNeue Signaturanfrage für eine PDF-Datei mit', meta['count'], 'Seite(n)')
    print('Verfahren:', 'CAdES, separate Datei' if sidecar else 'PAdES, eingebettet')
    if not sidecar:
        print('Anzeige:', style, 'Seite:', page + 1, 'Position:', box or 'unsichtbar')
    print('PDF SHA-256:', hashlib.sha256(pdf).hexdigest())
    choice = select(fingerprint)
    print('Bitte Inhalt und Prüfwert mit der Vorschau vergleichen. Die Qualifikation wird nicht geprüft.')
    if input('Genau diese Datei signieren? Zur einmaligen Freigabe JA eingeben: ').strip() != 'JA':
        raise Hinweis('Freigabe abgebrochen.')
    print('PIN nur direkt am Kartenleser eingeben.')
    with protected_signer(module, choice) as signer:
        if sidecar:
            return detached(pdf, signer)
        return sign_pdf(pdf, signer, style, font, lang, page, box, timestamper=tsa)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--auto', action='store_true', help='Leser prüfen und eingerichteten Kartenweg öffnen')
    mode.add_argument('--secsigner', action='store_true', help='SecSigner Web-Run über die installierte Anwendung')
    parser.add_argument('--modul', help='Absoluter Pfad zur vertrauenswürdigen PKCS#11-Bibliothek des Herstellers')
    parser.add_argument('--zeitstempel-url', help='Optionaler RFC-3161-Dienst mit HTTPS')
    args = parser.parse_args()
    if args.secsigner and (args.modul is not None or args.zeitstempel_url is not None):
        parser.error('SecSigner verwaltet Karte und Zeitstempel selbst. Bitte nur --secsigner angeben.')
    if not (args.auto or args.secsigner) and not sys.stdin.isatty():
        parser.error('Bitte in einem eigenen Terminal mit Tastatureingabe starten.')
    tsa_url = args.zeitstempel_url
    if tsa_url is not None:
        try:
            url = urlsplit(tsa_url)
            if (not tsa_url.startswith('https://') or not url.hostname or url.username is not None
                    or url.fragment or '\\' in tsa_url or not re.fullmatch(r'[!-~]+', tsa_url)
                    or url.port == 0):
                raise ValueError
        except ValueError:
            parser.error('Bitte eine gültige HTTPS-Adresse ohne Zugangsdaten angeben.')

    folder = Path(__file__).resolve().parent.parent
    html = load_html(folder)
    css = b''
    from boreum import handoff
    from webauth import verify_pdf  # Vor dem ersten Auftrag Abhängigkeiten prüfen.
    from webjob import result_bytes

    def connect(**kwargs):
        return _run(make_server(html, css, webrun_callback=result_bytes,
                                handoff_callback=lambda pdf: handoff(pdf, folder), **kwargs))

    if args.auto:
        configured = args.modul if args.modul is not None else os.environ.get('ERECHNUNG_PKCS11')
        args.modul = _automatic_mode(configured)
        args.secsigner = not args.modul
        if args.secsigner and tsa_url is not None:
            parser.error('Kein direkter Kartenmodus verfügbar. Bitte --zeitstempel-url weglassen.')
    if args.secsigner:
        print('Leserprüfung, DATA Boreum und SecSigner Web-Run. Aufträge sind zehn Minuten gültig.')
        print('Die Rechnung in der Signatursoftware prüfen und dort freigeben. Im Browser niemals die PIN eingeben.')
        return connect()
    font = get_font(html)

    from card import protected_signer, CardError
    from pades import signer_name, sign_document
    from pyhanko.sign.timestamps import HTTPTimeStamper

    class Zeitdienst(HTTPTimeStamper):
        """Genau eine HTTPS-Anfrage, ohne Weiterleitung, Umgebungsproxy oder .netrc."""
        async def async_request_tsa_response(self, req):
            from asn1crypto import tsp
            import requests

            def request():
                with requests.Session() as client:
                    client.trust_env = False
                    with client.post(self.url, data=req.dump(), headers=self.request_headers(),
                                     timeout=self.timeout, allow_redirects=False, stream=True) as resp:
                        if resp.status_code != 200 or resp.headers.get('Content-Type') != 'application/timestamp-reply':
                            raise ValueError
                        data = resp.raw.read(1024 * 1024 + 1)
                        if len(data) > 1024 * 1024:
                            raise ValueError
                        return tsp.TimeStampResp.load(data, strict=True)
            return await asyncio.to_thread(request)

    print('Verwenden Sie ausschließlich eine vertrauenswürdige Herstellerbibliothek.')
    print('Geben Sie hier und im Browser niemals Ihre PIN ein.')
    module = args.modul or input('Absoluter Pfad zum PKCS#11-Modul: ').strip().strip('"')

    def confirm(pdf, style, lang, stamp, fingerprint):
        try:
            print('\nNeue Signaturanfrage für eine Rechnung')
            _validate_invoice(pdf, style, display=True)
        except Exception:
            raise Hinweis('PDF, Signaturfeld oder eingebettete Rechnungsdaten sind nicht lesbar.') from None
        print('  PDF SHA-256  ', hashlib.sha256(pdf).hexdigest())
        print('  Anzeige      ', {'hidden': 'unsichtbar', 'name': 'Name', 'date': 'Name und Datum',
                                   'time': 'Name, Datum und Uhrzeit'}[style], '(' + lang + ')')
        choice = _certificate(module, args.auto, signer_name, fingerprint)
        tsa = None
        if stamp:
            print('Externer Zeitstempel über', url.netloc)
            print('Der Dienst erhält den Hash der Signatur und sieht Ihre IP-Adresse.')
            tsa = Zeitdienst(tsa_url, https=True, timeout=15)
        print('Die Einstufung als qualifizierte Signatur wird hier nicht geprüft.')
        purpose = 'Signieren und Zeitstempel anfordern' if stamp else 'Signieren'
        if input(purpose + '? Zur einmaligen Freigabe JA eingeben: ').strip() != 'JA':
            raise Hinweis('Freigabe abgebrochen.')
        print('Bitte beachten Sie die Anzeige am Kartenleser. PIN nur dort eingeben.')
        with protected_signer(module, choice) as signer:
            return sign_document(pdf, signer, style, font, lang=lang, timestamper=tsa)

    def sign(pdf, style, lang, stamp, fingerprint=None, spec=None):
        try:
            if spec is not None:
                def choose(fp):
                    return _certificate(module, args.auto, signer_name, fp)
                if stamp:
                    print('Zeitstempel über', url.netloc, 'überträgt einen Prüfwert.')
                result = _accept_document(pdf, style, lang, stamp, fingerprint, spec, choose,
                                          module, font, Zeitdienst(tsa_url, https=True, timeout=15) if stamp else None)
            else:
                result = confirm(pdf, style, lang, stamp, fingerprint)
        except (CardError, Hinweis) as exc:
            print(_text(exc))
            raise Hinweis(_text(exc)) from None
        except Exception as exc:
            print('Signatur oder Prüfung fehlgeschlagen. Fehlerklasse:', _text(type(exc).__name__))
            raise Hinweis('Signatur oder Prüfung fehlgeschlagen. Kein automatischer Neuversuch.') from None
        print('Signatur und Dokumentintegrität geprüft. Die Datei wird an den Browser zurückgegeben.')
        return result

    connect(sign_callback=sign, module_path=module, tsa_enabled=bool(tsa_url))


if __name__ == '__main__':
    try:
        # Im isolierten Start fehlt der Skriptordner. Nur mitgelieferte
        # Helfer von dort importieren, kein Arbeitsverzeichnis übernehmen.
        if sys.flags.isolated:
            sys.path.append(str(Path(__file__).resolve().parent))
        main()
    except (KeyboardInterrupt, EOFError):
        print('\nSitzung beendet.')
    except ImportError:
        sys.exit('Python-Pakete fehlen oder sind inkompatibel. Bitte die Installationsanleitung prüfen.')
    except OSError:
        sys.exit('Formular oder lokaler Dienst nicht verfügbar. Bitte den entpackten Ordner prüfen.')
