# SPDX-License-Identifier: MIT OR Apache-2.0
"""Lokale PDF-Signatur und abgetrennte CMS-Signatur.

Verifiziert Dokumentbindung und Kryptografie offline. Keine Aussage über die
Vertrauenskette, Widerrufe, einen qualifizierten Zeitstempel oder den QES-Status.
"""

import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import new as digest, sha256
from io import BytesIO
from math import isfinite
import re

from asn1crypto import cms
from pyhanko.pdf_utils import generic
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.pdf_utils.layout import BoxConstraints
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign.diff_analysis import ModificationLevel
from pyhanko.sign.diff_analysis.commons import compare_dicts
from pyhanko.sign.fields import (
    SigFieldSpec, SigSeedSubFilter, append_signature_field, enumerate_sig_fields,
)
from pyhanko.sign.general import extract_signer_info
from pyhanko.sign.signers import PdfSignatureMetadata, PdfSigner
from pyhanko.sign.validation.generic_cms import (
    extract_certs_for_validation, validate_sig_integrity,
)
from pyhanko.sign.validation.status import SignatureCoverageLevel
from pyhanko.stamp import TextStamp, TextStampStyle

from pades import STYLES, _appearance, _check_timestamp, signer_name
import webauth

_MAX_PDF = 32 * 1024 * 1024
_MAX_RESULT = 40 * 1024 * 1024
_MAX_PAGES = 1000


class _Writer(IncrementalPdfFileWriter):
    def _update_meta(self):
        # Fremde Info- und XMP-Daten (u. a. PDF/A und ZUGFeRD) beibehalten.
        pass


@dataclass(frozen=True)
class _Page:
    left: float
    bottom: float
    right: float
    top: float
    rotation: int
    unit: float

    @property
    def size(self):
        xy = ((self.right - self.left) * self.unit, (self.top - self.bottom) * self.unit)
        return xy[::-1] if self.rotation in (90, 270) else xy

    def info(self):
        width, height = self.size
        return dict(width=width, height=height, rotation=self.rotation)

    def point(self, x, y):
        # Sichtbare Seitenpunkte ab links oben in PDF-Benutzerkoordinaten.
        x, y = x / self.unit, y / self.unit
        if self.rotation == 90:
            return self.left + y, self.bottom + x
        if self.rotation == 180:
            return self.right - x, self.bottom + y
        if self.rotation == 270:
            return self.right - y, self.top - x
        return self.left + x, self.top - y

    def rect(self, box):
        if (not isinstance(box, (list, tuple)) or len(box) != 4
                or any(type(v) not in (int, float) or not isfinite(v) for v in box)):
            raise ValueError("Für die sichtbare Signatur ein Feld in der Vorschau wählen.")
        x, y, w, h = box
        width, height = self.size
        if not (x >= 0 and y >= 0 and w >= 36 and h >= 12
                and x + w <= width + 0.001 and y + h <= height + 0.001):
            raise ValueError("Signaturfeld zu klein oder außerhalb der Seite.")
        a, b = self.point(x, y)
        c, d = self.point(min(x + w, width), min(y + h, height))
        return min(a, c), min(b, d), max(a, c), max(b, d)


def _page(obj):
    attrs = {}
    current = obj
    for _ in range(64):
        for key in ('/MediaBox', '/CropBox', '/Rotate'):
            if key not in attrs and key in current:
                attrs[key] = current[key]
        if '/Parent' not in current:
            break
        current = current['/Parent']
    else:
        raise ValueError("Die Seitenhierarchie ist zu tief.")

    def bounds(rect):
        l, b, r, t = map(float, rect)
        if not all(isfinite(v) and abs(v) <= 1e7 for v in (l, b, r, t)):
            raise ValueError("Ungültige Seitengröße.")
        return min(l, r), min(b, t), max(l, r), max(b, t)

    box = attrs['/MediaBox']
    l, b, r, t = bounds(box)
    cl, cb, cr, ct = bounds(attrs.get('/CropBox', box))
    rot = float(attrs.get('/Rotate', 0))
    unit = float(obj['/UserUnit']) if '/UserUnit' in obj else 1.0
    if not (rot % 90 == 0 and 1 <= unit <= 75000):
        raise ValueError("Ungültige Drehung oder Skalierung.")
    page = _Page(max(l, cl), max(b, cb), min(r, cr), min(t, ct), int(rot) % 360, unit)
    if not all(1 <= v <= 20000 for v in page.size):
        raise ValueError("Seitengröße außerhalb des unterstützten Bereichs.")
    return page


def _screen(reader):
    """Prüft erreichbare Objekte. Datenströme von Anlagen werden nicht ausgeführt."""
    seen, attached = set(), []
    todo = [(reader.root_ref, 0)]
    budget = 700000
    while todo:
        obj, depth = todo.pop()
        budget -= 1
        if depth > 100 or budget < len(todo):
            raise ValueError("PDF zu komplex.")
        if isinstance(obj, (generic.IndirectObject, generic.Reference)):
            key = (obj.idnum, obj.generation)
            if key in seen:
                continue
            seen.add(key)
            if len(seen) > 50000:
                raise ValueError("Zu viele PDF-Objekte.")
            obj = obj.get_object()
        if isinstance(obj, dict):
            if (any(k in obj for k in ('/AA', '/JS', '/JavaScript', '/XFA', '/RichMediaContent',
                                       '/3DD', '/Launch', '/SubmitForm', '/ImportData', '/Collection'))
                    or ('/OpenAction' in obj and not isinstance(obj['/OpenAction'], list))
                    or obj.get('/S') in ('/JavaScript', '/Launch', '/SubmitForm', '/ImportData',
                                         '/GoToR', '/GoToE', '/Rendition', '/Movie', '/Sound',
                                         '/RichMediaExecute', '/GoTo3DView', '/SetOCGState')
                    or obj.get('/Subtype') in ('/RichMedia', '/Movie', '/Sound', '/3D', '/Screen')
                    or (isinstance(obj, generic.StreamObject) and '/F' in obj)):
                raise ValueError("PDF mit aktiven Inhalten oder externen Daten ist nicht zugelassen.")
            if '/EF' in obj:
                for k, item in obj['/EF'].items():
                    stream = item.get_object()
                    if not isinstance(stream, generic.StreamObject):
                        raise ValueError("Ungültige Dateianlage.")
                    attached.append((str(obj.get('/F', '')), str(obj.get('/UF', '')),
                                     str(k), sha256(stream.encoded_data).digest()))
                    if len(attached) > 1024:
                        raise ValueError("Zu viele Anlagen.")
            todo.extend((v, depth + 1) for v in obj.values())
        elif isinstance(obj, list):
            todo.extend((v, depth + 1) for v in obj)
    return sorted(attached)


def _prior_signature(sig):
    if sig.sig_object.get('/Type', '/Sig') != '/Sig':
        raise ValueError("PDF mit einem Dokumentzeitstempel bitte extern prüfen.")
    sig.compute_integrity_info()
    summary = sig.summarise_integrity_info()
    if (sig.coverage < SignatureCoverageLevel.ENTIRE_REVISION
            or not summary['docmdp_ok'] or sig.md_algorithm != webauth._hash(sig.signer_info)):
        raise ValueError("Nicht erlaubte Änderungen an einer früheren Signatur.")
    intact, valid = validate_sig_integrity(
        sig.signer_info, sig.signer_cert, "data", sig.compute_digest()
    )
    if not (intact and valid):
        raise ValueError("Bereits vorhandene Signatur ist nicht intakt.")


def _read(pdf, limit=_MAX_PDF):
    if (not isinstance(pdf, bytes) or len(pdf) > limit
            or not re.match(rb'%PDF-(?:1\.[0-7]|2\.0)(?:\r|\n)', pdf)
            or not pdf[-1024:].rstrip().endswith(b'%%EOF')):
        raise ValueError("Ein vollständiges, unverschlüsseltes PDF bis 32 MB wird benötigt.")
    try:
        reader = PdfFileReader(BytesIO(pdf), strict=True)
        if reader.encrypted or reader.xrefs.hybrid_xrefs_present or reader.total_revisions > 128:
            raise ValueError("Verschlüsseltes oder nicht eindeutig lesbares PDF.")
        count = reader.root['/Pages']['/Count']
        if not isinstance(count, int) or not 1 <= count <= _MAX_PAGES:
            raise ValueError("Es werden 1 bis 1.000 Seiten unterstützt.")
        attachments = _screen(reader)
        pages = [_page(reader.find_page_for_modification(i)[0].get_object()) for i in range(count)]
        signatures = reader.embedded_signatures
        if len(signatures) > 16:
            raise ValueError("Zu viele Signaturen für die lokale Prüfung.")
        for sig in signatures:
            _prior_signature(sig)
        return reader, pages, attachments
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("PDF-Struktur oder vorhandene Signatur nicht sicher prüfbar.") from exc


def _locked(reader):
    return ('/Perms' in reader.root or any(sig.fieldmdp or sig.docmdp_level
                                            for sig in reader.embedded_signatures))


def inspect_pdf(pdf):
    reader, pages, attachments = _read(pdf)
    warnings = []
    if attachments:
        warnings.append("Das PDF enthält Anlagen. Vor der Freigabe mitprüfen.")
    if reader.embedded_signatures:
        warnings.append("Vorhandene Signaturen separat auf Vertrauen und Gültigkeit prüfen.")
    if _locked(reader):
        warnings.append("Änderungsschutz im PDF. Nur eine separate Signatur ist möglich.")
    return dict(pages=[p.info() for p in pages], count=len(pages),
                signatures=len(reader.embedded_signatures), warnings=warnings,
                locked=_locked(reader))


@dataclass(frozen=True)
class _RotatedStyle(TextStampStyle):
    rotation: int = 0

    def create_stamp(self, writer, box, text_params):
        if self.rotation in (90, 270):
            box = BoxConstraints(width=box.height, height=box.width)
        return _RotatedStamp(writer=writer, style=self, box=box, text_params=text_params)


class _RotatedStamp(TextStamp):
    def as_form_xobject(self):
        form = super().as_form_xobject()
        w, h = self.box.width, self.box.height
        matrix = {90: (0, 1, -1, 0, h, 0), 180: (-1, 0, 0, -1, w, h),
                  270: (0, -1, 1, 0, 0, w)}[self.style.rotation]
        form['/Matrix'] = generic.ArrayObject(generic.FloatObject(x) for x in matrix)
        return form


def _spec(reader, pages, style, page, box):
    if style not in STYLES or type(page) is not int or not 0 <= page < len(pages):
        raise ValueError("Seite oder Signaturdarstellung ungültig.")
    if _locked(reader):
        raise ValueError("Geschütztes PDF. Bitte eine separate Signatur verwenden.")
    rect = None if style == 'hidden' else pages[page].rect(box)
    forms = reader.root['/AcroForm']['/Fields'] if '/AcroForm' in reader.root else []
    names = {str(item.get_object().get('/T', '')) for item in forms}
    name = 'Unterschrift'
    for i in range(2, 1002):
        if name not in names:
            return SigFieldSpec(sig_field_name=name, on_page=page, box=rect)
        name = f'Unterschrift{i}'
    raise ValueError("Kein eindeutiger Name für das Signaturfeld.")


def prepare_pdf(pdf, style, page, box):
    """Erstellt das leere Feld als zusätzliche Revision für den Web-Run-Auftrag."""
    reader, pages, attachments = _read(pdf)
    spec = _spec(reader, pages, style, page, box)
    writer = _Writer(BytesIO(pdf), strict=True)
    append_signature_field(writer, spec)
    out = BytesIO()
    writer.write(out)
    result = out.getvalue()
    if not result.startswith(pdf):
        raise ValueError("Originaldaten nicht erhalten.")
    check, pages_after, after = _read(result, _MAX_RESULT)
    if (pages != pages_after or attachments != after
            or _prepared_name(check) != spec.sig_field_name):
        raise ValueError("PDF lässt sich nicht verlustfrei vorbereiten.")
    return result


def _prepared_name(reader):
    fields = reader.root['/AcroForm']['/Fields']
    field = fields[-1]
    name = str(field['/T'])
    if (field.get('/FT') != '/Sig' or field.get('/Subtype') != '/Widget'
            or any(key in field for key in ('/V', '/A', '/AA', '/SV', '/Lock', '/Parent', '/Kids'))
            or not re.fullmatch(r'Unterschrift(?:[2-9]|[1-9][0-9]{1,3})?', name)):
        raise ValueError("Kein eindeutiges vorbereitetes Signaturfeld.")
    return name


def prepared_field_name(prepared):
    return _prepared_name(_read(prepared, _MAX_RESULT)[0])


def _unchanged(before, after, name):
    """Genau eine zusätzliche Revision. Nur das vorbereitete Signaturfeld darf sich ändern."""
    rev = before.total_revisions
    if (after.total_revisions != rev + 1 or before.root_ref != after.root_ref
            or before.xrefs.get_startxref_for_revision(rev - 1)
            != after.xrefs.get_startxref_for_revision(rev - 1)):
        raise ValueError("Genau eine inkrementelle Signatur erforderlich.")
    old_form, new_form = before.root["/AcroForm"], after.root["/AcroForm"]
    old, new = old_form["/Fields"], new_form["/Fields"]
    if (len(new) != len(old) or any(old.raw_get(i) != new.raw_get(i) for i in range(len(old)))
            or new_form.get("/SigFlags") not in (1, 3)
            or old_form.get("/SigFlags", 0) & ~new_form["/SigFlags"]):
        raise ValueError("Veränderte Formularfelder in der Antwort.")
    compare_dicts(old[-1], new[-1], ignored=frozenset({"/V", "/AP", "/M", "/AS"}))
    for ref in after.xrefs.explicit_refs_in_revision(rev):
        obj = ref.get_object()
        if obj is after.root:
            obj = {k: v for k, v in obj.items() if k != "/Names"}
        webauth._screen(obj)
    changes = webauth._POLICY.apply(after.get_historical_resolver(rev - 1),
                                     after.get_historical_resolver(rev))
    if (changes.modification_level != ModificationLevel.FORM_FILLING
            or changes.changed_form_fields != {name}):
        raise ValueError("Nicht erlaubte Änderung am PDF.")


def _result(before, data, result, name, cert=None, stamp=False):
    if not (isinstance(result, bytes) and result.startswith(data) and len(result) > len(data)):
        raise ValueError("Die signierte PDF muss das vollständige Original enthalten.")
    reader, pages, attachments = before
    after, new_pages, new_attachments = _read(result, _MAX_RESULT)
    if (pages != new_pages or attachments != new_attachments
            or len(after.embedded_signatures) != len(reader.embedded_signatures) + 1):
        raise ValueError("Seiten, Anlagen oder Anzahl der Signaturen weichen ab.")
    if cert is None:
        _unchanged(reader, after, name)
    sig = after.embedded_signatures[-1]
    if cert is not None and cert.dump() != sig.signer_cert.dump():
        raise ValueError("Das Signaturzertifikat wurde ausgetauscht.")
    _current(sig.signer_cert)
    webauth._signature(sig, len(data), result, name)
    if stamp:
        _check_timestamp(sig.signer_info)


def verify_external(original, signed):
    try:
        before = _read(original, _MAX_RESULT)
        _result(before, original, signed, _prepared_name(before[0]))
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("Die externe Signatur oder die PDF-Änderungen sind nicht prüfbar.") from exc


def _current(cert):
    if not cert.not_valid_before <= datetime.now(timezone.utc) <= cert.not_valid_after:
        raise ValueError("Signaturzertifikat außerhalb des Gültigkeitszeitraums.")


def sign_pdf(pdf, signer, style, font_bytes, lang, page, box, timestamper=None):
    """Direkte Signatur. Keine Probeanfrage am Leser, kein zweiter Versuch."""
    before = _read(pdf)
    reader, pages, _ = before
    spec = _spec(reader, pages, style, page, box)
    if lang not in ('de', 'en'):
        raise ValueError("Unbekannte Sprache.")
    cert = signer.signing_cert
    _current(cert)
    writer = _Writer(BytesIO(pdf), strict=True)
    appearance = _appearance(style, font_bytes, lang)
    if appearance and pages[page].rotation:
        appearance = _RotatedStyle(**vars(appearance), rotation=pages[page].rotation)
    meta = PdfSignatureMetadata(field_name=spec.sig_field_name, md_algorithm='sha256',
                                name=signer_name(cert), subfilter=SigSeedSubFilter.PADES)
    engine = PdfSigner(meta, signer, stamp_style=appearance, timestamper=timestamper,
                       new_field_spec=spec)
    result = engine.sign_pdf(writer, bytes_reserved=61440).getvalue()
    _result(before, pdf, result, spec.sig_field_name, cert, timestamper is not None)
    return result


def _detached_cert(pdf, der):
    if not isinstance(der, bytes) or not 0 < len(der) <= 2 * 1024 * 1024:
        raise ValueError("Signaturdatei leer oder zu groß.")
    container = cms.ContentInfo.load(der, strict=True)
    if container['content_type'].native != 'signed_data' or container.dump() != der:
        raise ValueError("Kein eindeutiger CMS-Container.")
    data = container['content']
    signer = extract_signer_info(data)
    cert = extract_certs_for_validation(data).signer_cert
    _current(cert)
    embedded = data['encap_content_info']
    attrs = {a['type'].native for a in signer['signed_attrs']}
    if (embedded['content_type'].native != 'data' or embedded['content'].native is not None
            or not {'content_type', 'message_digest', 'signing_certificate_v2', 'signing_time'} <= attrs):
        raise ValueError("Eine abgetrennte CAdES-Signatur mit Zertifikatsbindung ist erforderlich.")
    algorithm = webauth._hash(signer)
    intact, valid = validate_sig_integrity(signer, cert, 'data', digest(algorithm, pdf).digest())
    if not (intact and valid):
        raise ValueError("Die Signatur gehört nicht zum PDF oder ist kryptografisch ungültig.")
    return cert


def verify_detached(pdf, der):
    _read(pdf)
    try:
        _detached_cert(pdf, der)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("Die abgetrennte Signatur ist nicht prüfbar.") from exc


def detached(pdf, signer):
    """DER-kodierte, abgetrennte CAdES-Signatur über sämtliche Originalbytes."""
    _read(pdf)
    cert = signer.signing_cert
    _current(cert)
    out = asyncio.run(signer.async_sign_general_data(
        pdf, 'sha256', detached=True, use_cades=True
    )).dump()
    if _detached_cert(pdf, out).dump() != cert.dump():
        raise ValueError("Das Signaturzertifikat wurde ausgetauscht.")
    return out
