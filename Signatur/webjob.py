# SPDX-License-Identifier: MIT OR Apache-2.0
"""Interaktion mit der installierten Anwendung gemäß SecSigner-Handbuch 3.3.1."""
from base64 import b64decode, b64encode
import re
from urllib.parse import parse_qsl, urlsplit

def request_bytes(pdf: bytes, style: str, base_url: str) -> bytes:
    target = urlsplit(base_url)
    if (style not in ('hidden','name','date','time') or
        not re.fullmatch(r'http://127\.0\.0\.1:[0-9]+/[a-zA-Z0-9_/-]+/', base_url)
        or not target.port or len(target.path)<30):
        raise ValueError('Ungültige lokale Rückgabeadresse oder Ansicht.')
    lines = [
        '-Init off',
        '-DocumentBase64 ' + b64encode(pdf).decode('ascii'),
        '-DocumentType 4', '-SignatureFormatType 3',
        '-PDFAnnotation.sigPositionInFormFieldNameBase64 ' + b64encode(b'Unterschrift').decode('ascii'),
        '-PDFAnnotation.displayAnnotation ' + ('off' if style == 'hidden' else 'on'),
    ]
    if style != 'hidden':
        lines += [
            '-PDFAnnotation.width 180', '-PDFAnnotation.height 46',
            '-PDFAnnotation.showSignerIcon off', '-PDFAnnotation.sigAnnotationLabels off',
            '-PDFAnnotation.showContactInfo on', '-PDFAnnotation.contactInfoType 1',
            '-PDFAnnotation.showdate ' + ('off' if style == 'name' else 'on'),
            '-PDFAnnotation.showtime ' + ('on' if style == 'time' else 'off'),
        ]
    lines += [
        '-PostURL ' + base_url + 'result', '-PostSignedData on',
        '-PostFileName off', '-PostCertificates off',
        '-CancelURL ' + base_url + 'cancel', '-ErrorURL ' + base_url + 'error'
    ]
    return ('\r\n'.join(lines)+'\r\n').encode('ascii')

def result_bytes(original_pdf: bytes, raw_form: bytes) -> bytes:
    from webauth import verify_pdf
    # Je nach Ausgabe enthält Signature oder SignedData das vollständige PDF.
    # Eine lose CMS-Signatur allein genügt diesem Formular nicht.
    parts = parse_qsl(raw_form.decode('ascii'), strict_parsing=True,
                      keep_blank_values=True, max_num_fields=24)
    documents = set()
    seen = set()
    for key,value in parts:
        if not re.fullmatch(r'(Signature|SignedData)(\.[01])?',key):
            continue
        if key in seen:
            raise ValueError('Doppeltes Ergebnisfeld.')
        seen.add(key)
        buf=b64decode(value.replace('\r','').replace('\n','').replace(' ','+'),validate=True)
        if buf.startswith(b'%PDF-') and buf != original_pdf:
            documents.add(buf)
    if len(documents)!=1:
        raise ValueError('Keine eindeutige eingebettete PDF-Signatur.')
    pdf=documents.pop()
    verify_pdf(original_pdf, pdf)
    return pdf
