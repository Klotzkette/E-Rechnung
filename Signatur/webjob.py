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
        '-CancelURL ' + base_url + 'cancel', '-ErrorURL ' + base_url + 'error'
    ]
    return ('\r\n'.join(lines)+'\r\n').encode('ascii')

def result_bytes(original_pdf: bytes, raw_form: bytes, verifier=None) -> bytes:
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
    (verifier or verify_pdf)(original_pdf, pdf)
    return pdf


def detached_result(original, raw):
    from genericsign import verify_detached
    if len(raw) > 4*1024*1024:
        raise ValueError
    parts = parse_qsl(raw.decode('ascii'), strict_parsing=True, keep_blank_values=True, max_num_fields=24)
    signatures = [x for k,x in parts if re.fullmatch(r'Signature(?:\.[01])?',k)]
    if len(signatures) != 1:
        raise ValueError('Keine eindeutige Signatur.')
    value = signatures[0].replace('\r','').replace('\n','').replace(' ','+')
    der = b64decode(value, validate=True)
    verify_detached(original, der)
    return der
