# SPDX-License-Identifier: MIT OR Apache-2.0
"""Interaktion mit der installierten Anwendung gemäß SecSigner-Handbuch 3.3.1."""
from base64 import b64decode, b64encode
import re
from urllib.parse import parse_qsl, urlsplit

def request_bytes(pdf: bytes, style: str, base_url: str, field='Unterschrift', detached=False) -> bytes:
    target = urlsplit(base_url)
    if not re.fullmatch(r'Unterschrift[0-9]{0,5}', field):
        raise ValueError('Ungültiger Feldname.')
    if (style not in ('hidden','name','date','time') or
        not re.fullmatch(r'http://127\.0\.0\.1:[0-9]+/[a-zA-Z0-9_/-]+/', base_url)
        or not target.port or len(target.path)<30):
        raise ValueError('Ungültige lokale Rückgabeadresse oder Ansicht.')
    lines = [
        '-Init off',
        '-DocumentBase64 ' + b64encode(pdf).decode('ascii'),
        '-DocumentType 4', '-SignatureFormatType 3',
        '-PDFAnnotation.sigPositionInFormFieldNameBase64 ' + b64encode(field.encode('ascii')).decode('ascii'),
        '-PDFAnnotation.displayAnnotation ' + ('off' if style == 'hidden' else 'on'),
    ]
    if detached:
        lines = lines[:3] + ['-SignatureFormatType 0', '-HashAlg SHA256']
    elif style != 'hidden':
        lines += [
            '-PDFAnnotation.width 180', '-PDFAnnotation.height 46',
            '-PDFAnnotation.showSignerIcon off', '-PDFAnnotation.sigAnnotationLabels off',
            '-PDFAnnotation.showContactInfo on', '-PDFAnnotation.contactInfoType 1',
            '-PDFAnnotation.showdate ' + ('off' if style == 'name' else 'on'),
            '-PDFAnnotation.showtime ' + ('on' if style == 'time' else 'off'),
        ]
    lines += [
        '-PostURL ' + base_url + 'result', '-PostSignedData off' if detached else '-PostSignedData on',
        '-PostFileName off', '-PostCertificates off',
        # Ohne FinishURL kann die Anwendung die POST-Adresse im Browser öffnen.
        # Der Abschluss hat keine Sitzungskennung und liefert keine Dokumentdaten.
        '-FinishURL http://127.0.0.1:' + str(target.port) + '/secsigner-fertig',
        '-CancelURL ' + base_url + 'cancel', '-ErrorURL ' + base_url + 'error'
    ]
    return ('\r\n'.join(lines)+'\r\n').encode('ascii')

def _fields(raw):
    # Web-Run übermittelt je nach Version und Auftrag ein optionales .i.
    # Pro Auftrag wird ein einziges Dokument erwartet. Auch Aliasnamen
    # dürfen dasselbe Ergebnisfeld nicht mehrfach belegen.
    form = raw.decode('ascii').rstrip('\r\n').removesuffix('&')
    parts = parse_qsl(form, strict_parsing=True, keep_blank_values=True, max_num_fields=24)
    seen = set()
    for key, value in parts:
        name, sep, index = key.partition('.')
        if name not in ('Signature', 'SignedData'):
            continue
        if name in seen or (sep and index not in ('0', '1')):
            raise ValueError('Mehrdeutige Rückgabe für einen Einzelauftrag.')
        seen.add(name)
        yield name, value


def _decode(value):
    # Ein unmaskiertes '+' wird von parse_qsl als Leerzeichen gelesen.
    return b64decode(value.replace('\r', '').replace('\n', '').replace(' ', '+'), validate=True)


def result_bytes(original_pdf: bytes, raw_form: bytes, verifier=None) -> bytes:
    from webauth import verify_pdf
    # Je nach Ausgabe enthält Signature oder SignedData das vollständige PDF.
    # Eine lose CMS-Signatur allein genügt diesem Formular nicht.
    documents = set()
    for _, value in _fields(raw_form):
        buf = _decode(value)
        if buf.startswith(b'%PDF-') and buf != original_pdf:
            documents.add(buf)
    if len(documents) != 1:
        raise ValueError('Keine eindeutige eingebettete PDF-Signatur.')
    pdf = documents.pop()
    (verifier or verify_pdf)(original_pdf, pdf)
    return pdf


def detached_result(original, raw):
    from genericsign import verify_detached
    if len(raw) > 4*1024*1024:
        raise ValueError
    signatures = [x for k,x in _fields(raw) if k == 'Signature']
    if len(signatures) != 1:
        raise ValueError('Keine eindeutige Signatur.')
    der = _decode(signatures[0])
    verify_detached(original, der)
    return der
