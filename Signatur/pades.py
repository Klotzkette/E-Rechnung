# SPDX-License-Identifier: MIT OR Apache-2.0
"""Lokale PAdES-Signatur in genau einem vorbereiteten Feld des Formulars.

Die Prüfungen bestätigen Belegintegrität und Signaturschlüssel. Die Anerkennung
als qualifizierte Signatur erfordert eine unabhängige Vertrauensprüfung.
"""

from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import new as digest
from io import BytesIO
from math import isfinite
from unicodedata import category, normalize
from xml.etree import ElementTree
from zlib import decompressobj

from pyhanko.pdf_utils.font.api import FontEngineFactory
from pyhanko.pdf_utils.font.opentype import GlyphAccumulator
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.pdf_utils.text import TextBoxStyle
from pyhanko.sign.fields import SigSeedSubFilter, enumerate_sig_fields
from pyhanko.sign.signers import PdfSignatureMetadata, PdfSigner
from pyhanko.sign.general import extract_signer_info
from pyhanko.sign.validation.generic_cms import (
    extract_certs_for_validation, extract_tst_data_iter, validate_sig_integrity,
)
from pyhanko.sign.validation.status import SignatureCoverageLevel
from pyhanko.stamp import TextStampStyle

FIELD = "Unterschrift"
STYLES = ("hidden", "name", "date", "time")


def signer_name(cert):
    """Der Anzeigename stammt nur aus dem ausgewählten Zertifikat."""
    values = cert.subject.native

    def value(attr):
        v = values.get(attr) or ""
        if isinstance(v, list):
            v = " ".join(v)
        return normalize("NFC", v.strip())

    given, family = value("given_name"), value("surname")
    result = f"{given} {family}" if given and family else value("common_name")
    if not result or len(result) > 160 or any(category(c)[0] == "C" for c in result):
        raise ValueError("Das Zertifikat enthält keinen verwendbaren Namen.")
    return " ".join(result.split())


class _LetterGlyphs(GlyphAccumulator):
    def shape(self, txt, with_actual_text=True):
        result = super().shape(txt, with_actual_text=with_actual_text)
        if 0 in self._glyphs:
            raise ValueError("Der Zertifikatsname enthält nicht darstellbare Zeichen. "
                             "Bitte die unsichtbare Signatur wählen.")
        return result

    def prepare_write(self):
        # pyHanko 0.35.2 gibt die Breiten sonst in den TrueType-Einheiten
        # (2048/em) aus. PDF verlangt hier 1000/em, auch für das PDF/A-Profil.
        if not self._write_prepared:
            self._glyphs = {
                gid: (cid, round(width * 1000 / self.units_per_em))
                for gid, (cid, width) in self._glyphs.items()
            }
        super().prepare_write()


@dataclass(frozen=True)
class _LetterFont(FontEngineFactory):
    data: bytes

    def create_font_engine(self, writer, obj_stream=None):
        font = _LetterGlyphs(writer, BytesIO(self.data), 10, obj_stream=obj_stream)
        if "FFTM" in font.tt:
            del font.tt["FFTM"]
        return font


def _appearance(style, font_bytes, lang):
    if style == "hidden":
        return None
    fmt = "%d.%m.%Y" if lang == "de" else "%Y-%m-%d"
    if style == "time":
        fmt += "   %H:%M:%S UTC%z"
    return TextStampStyle(
        border_width=0,
        text_box_style=TextBoxStyle(font=_LetterFont(font_bytes), font_size=10, leading=13),
        stamp_text="%(signer)s" if style == "name" else "%(signer)s\n%(ts)s",
        # pyHanko verwendet für ts und das geschützte PDF-Feld /M dieselbe Zeit.
        timestamp_format=fmt,
    )


def _attachments(reader):
    """Vergleich der Dateinamen und der unveränderten eingebetteten Datenströme."""
    root = reader.root
    error = "Es wird eine Rechnung mit genau einer eingebetteten Rechnungs-XML erwartet."
    if "/AF" not in root or len(root["/AF"]) != 1 or "/Names" not in root:
        raise ValueError(error)
    names = root["/Names"]["/EmbeddedFiles"]["/Names"]
    spec = root["/AF"][0]
    name = str(spec["/F"])
    if (name not in ("factur-x.xml", "xrechnung.xml") or str(spec["/UF"]) != name
            or len(names) != 2 or str(names[0]) != name or names[1] is not spec
            or spec["/AFRelationship"] != "/Alternative"):
        raise ValueError(error)
    stream = spec["/EF"]["/F"]
    if (stream is not spec["/EF"]["/UF"] or stream.get("/Type") != "/EmbeddedFile"
            or stream.get("/Subtype") not in ("/text/xml", "/application/xml")
            or stream.get("/Filter") not in (None, "/FlateDecode")):
        raise ValueError(error)
    xml = stream.encoded_data
    if "/Filter" in stream:
        inflater = decompressobj()
        xml = inflater.decompress(xml, 4 * 1024 * 1024 + 1)
        if not inflater.eof or inflater.unused_data:
            raise ValueError(error)
    if (not xml or len(xml) > 4 * 1024 * 1024 or b"<!DOCTYPE" in xml
            or b"<!ENTITY" in xml or b"\0" in xml):
        raise ValueError(error)
    # Nur die Dokumentart prüfen. Eine fachliche EN-16931-Prüfung ist gesondert nötig.
    if ElementTree.fromstring(xml.decode("utf-8-sig")).tag != (
        "{urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100}CrossIndustryInvoice"
    ):
        raise ValueError(error)
    return name, stream.encoded_data


def _check_field(reader, style):
    root = reader.root
    if (reader.encrypted or "/AcroForm" not in root or "/XFA" in root["/AcroForm"]
            or len(root["/AcroForm"]["/Fields"]) != 1
            or any(k in root for k in ("/AA", "/OpenAction", "/Perms"))):
        raise ValueError("Erwartet wird ein unverschlüsseltes PDF mit einem Signaturfeld.")
    entries = list(enumerate_sig_fields(reader))
    if len(entries) != 1 or entries[0][:2] != (FIELD, None):
        raise ValueError("Das leere Signaturfeld fehlt oder wurde bereits benutzt.")
    field = entries[0][2].get_object()
    # Keine vom PDF vorgegebenen Zeitstempelserver, Aktionen oder Unterfelder.
    if (field.get("/Subtype") != "/Widget" or field.get("/FT") != "/Sig"
            or any(k in field for k in ("/SV", "/A", "/AA", "/Kids", "/Lock", "/Parent", "/V"))):
        raise ValueError("Unerwartete Vorgaben im PDF-Signaturfeld.")
    page = field["/P"]
    kids = root["/Pages"]["/Kids"]
    if (page.get("/Type") != "/Page" or not any(ref.get_object() is page for ref in kids)
            or len(page["/Annots"]) != 1 or page["/Annots"][0] is not field
            or field.get("/F") not in (4, 132) or page.get("/Rotate", 0) != 0
            or any(k in page for k in ("/AA", "/CropBox", "/UserUnit"))):
        raise ValueError("Das Signaturfeld ist keiner passenden Rechnungsseite zugeordnet.")
    x0, y0, x1, y1 = map(float, field["/Rect"])
    hidden = (x0, y0, x1, y1) == (0, 0, 0, 0)
    if hidden != (style == "hidden"):
        raise ValueError("Die Sichtbarkeit stimmt nicht mit dem Signaturfeld überein.")
    if not hidden:
        left, bottom, right, top = map(float, page["/MediaBox"])
        if not (all(map(isfinite, (x0, y0, x1, y1))) and left == bottom == 0
                and 0 <= x0 < x1 <= right <= 596 and 0 <= y0 < y1 <= top <= 843
                and abs(x1 - x0 - 180) <= 0.1 and abs(y1 - y0 - 46) <= 0.1):
            raise ValueError("Das Signaturfeld hat eine falsche Größe oder liegt außerhalb der Seite.")


def _check_timestamp(signer_info):
    """Prüft Bindung und Signatur des Zeitstempels, nicht den Vertrauensstatus."""
    tokens = list(extract_tst_data_iter(signer_info, signed=False))
    if len(tokens) != 1:
        raise ValueError("Der Zeitstempel fehlt oder ist nicht eindeutig.")
    token = tokens[0]
    tsa_cert = extract_certs_for_validation(token).signer_cert
    tsa_signer = extract_signer_info(token)
    payload = token["encap_content_info"]["content"]
    imprint = payload.parsed["message_imprint"]
    tsa_hash = tsa_signer["digest_algorithm"]["algorithm"].native
    hash_alg = imprint["hash_algorithm"]["algorithm"].native
    if hash_alg != "sha256" or tsa_hash not in ("sha256", "sha384", "sha512"):
        raise ValueError("Der Zeitstempel hat einen unerwarteten Hash-Algorithmus.")
    expected = digest(hash_alg, signer_info["signature"].native).digest()
    intact, valid = validate_sig_integrity(
        tsa_signer, tsa_cert, "tst_info", digest(tsa_hash, payload.contents).digest()
    )
    if expected != imprint["hashed_message"].native or not (intact and valid):
        raise ValueError("Der Zeitstempel ist nicht intakt oder passt nicht zur Signatur.")


def _check_result(result, original, cert, attachments, has_timestamp):
    if not result.startswith(original):
        raise ValueError("Das ursprüngliche Dokument wurde verändert.")
    signed = PdfFileReader(BytesIO(result), strict=True)
    if _attachments(signed) != attachments:
        raise ValueError("Die eingebetteten Rechnungsdaten wurden verändert.")
    if len(signed.embedded_signatures) != 1:
        raise ValueError("Es wurde keine eindeutige PDF-Signatur erzeugt.")
    sig = signed.embedded_signatures[0]
    if (sig.sig_object["/SubFilter"] != "/ETSI.CAdES.detached"
            or sig.evaluate_signature_coverage() != SignatureCoverageLevel.ENTIRE_FILE
            or sig.signer_cert.dump() != cert.dump()):
        raise ValueError("Signaturformat, Signaturumfang oder Zertifikat weichen ab.")
    intact, valid = validate_sig_integrity(
        sig.signer_info, cert, "data", sig.compute_digest()
    )
    if not (intact and valid):
        raise ValueError("Die erzeugte Signatur ist kryptografisch ungültig.")
    if has_timestamp:
        _check_timestamp(sig.signer_info)


def sign_document(pdf: bytes, signer, style: str, font_bytes: bytes, lang: str = "de",
                  timestamper=None) -> bytes:
    """Signiert die unveränderte Eingabedatei inkrementell, ohne Ersatzsignatur."""
    if style not in STYLES or lang not in ("de", "en"):
        raise ValueError("Unbekannte Signaturdarstellung oder Sprache.")
    if not pdf.startswith(b"%PDF-1.7") or len(pdf) > 32 * 1024 * 1024:
        raise ValueError("Ein PDF des Rechnungsformulars bis 32 MB wird benötigt.")
    cert = signer.signing_cert
    now = datetime.now(timezone.utc)
    if not cert.not_valid_before <= now <= cert.not_valid_after:
        raise ValueError("Das Zertifikat liegt außerhalb seines Gültigkeitszeitraums.")
    name = signer_name(cert)
    writer = IncrementalPdfFileWriter(BytesIO(pdf), strict=True)
    try:
        _check_field(writer.prev, style)
        attachments = _attachments(writer.prev)
    except (KeyError, IndexError, TypeError, ElementTree.ParseError) as exc:
        raise ValueError("Unvollständiges PDF-Signaturfeld oder fehlerhafte Rechnungs-XML.") from exc
    metadata = PdfSignatureMetadata(
        field_name=FIELD,
        md_algorithm="sha256",
        name=name,
        subfilter=SigSeedSubFilter.PADES,
    )
    engine = PdfSigner(
        metadata, signer, stamp_style=_appearance(style, font_bytes, lang),
        timestamper=timestamper,
    )
    # Keine Probeanforderung beim Signatur- oder Zeitstempeldienst.
    # 61.440 Hexzeichen ergeben 30 KiB, innerhalb der PDF/A-Grenze (32.767 Byte).
    out = engine.sign_pdf(writer, existing_fields_only=True, bytes_reserved=61440)
    result = out.getvalue()
    _check_result(result, pdf, cert, attachments, timestamper is not None)
    return result
