# SPDX-License-Identifier: MIT OR Apache-2.0
"""Eingangskontrolle für eine extern signierte Rechnung. Keine Vertrauensprüfung."""

from hashlib import new as digest
from io import BytesIO

from asn1crypto import cms
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign.diff_analysis import (
    DEFAULT_DIFF_POLICY, FormUpdatingRule, ModificationLevel,
    SigFieldModificationRule, StandardDiffPolicy,
)
from pyhanko.sign.diff_analysis.commons import compare_dicts
from pyhanko.sign.general import extract_signer_info
from pyhanko.sign.validation.generic_cms import (
    extract_certs_for_validation, extract_tst_data_iter, validate_sig_integrity,
)
from pyhanko.sign.validation.status import SignatureCoverageLevel

from pades import FIELD, _attachments, _check_field

_HASHES = {"sha256", "sha384", "sha512"}
_POLICY = StandardDiffPolicy(
    global_rules=DEFAULT_DIFF_POLICY.global_rules,
    form_rule=FormUpdatingRule(
        field_rules=[SigFieldModificationRule()],
        ignored_acroform_keys=frozenset({"/Fields", "/SigFlags"}),
    ),
    ignore_orphaned_objects=False,
)
_UNSAFE = {
    "/A", "/AA", "/OpenAction", "/Action", "/AdditionalActions", "/JS", "/JavaScript",
    "/Launch", "/URI", "/GoToR", "/GoToE", "/SubmitForm", "/ImportData", "/XFA",
    "/EmbeddedFiles", "/EF", "/RichMediaContent", "/Movie", "/Sound", "/3DD", "/FileAttachment",
}


def _screen(obj, depth=0):
    # Indirekte Objekte werden einzeln über die xref-Tabelle geprüft.
    if depth > 64:
        raise ValueError("Zu tief verschachteltes PDF.")
    if isinstance(obj, dict):
        if (_UNSAFE.intersection(obj) or obj.get("/Type") in ("/Action", "/EmbeddedFile", "/Filespec")
                or obj.get("/Subtype") in ("/RichMedia", "/Screen", "/Link", "/FileAttachment")
                or ("/Length" in obj and "/F" in obj)):
            raise ValueError("Unerwartete Aktion oder Anlage in der Signaturantwort.")
        for item in obj.values():
            _screen(item, depth + 1)
    elif isinstance(obj, list):
        for item in obj:
            _screen(item, depth + 1)


def _changes(before, after):
    rev = before.total_revisions
    if (after.encrypted or after.xrefs.hybrid_xrefs_present or after.total_revisions != rev + 1
            or before.root_ref != after.root_ref
            or before.xrefs.get_startxref_for_revision(rev - 1)
            != after.xrefs.get_startxref_for_revision(rev - 1)):
        raise ValueError("Erwartet wird genau eine inkrementelle Signatur.")
    old_form, new_form = before.root["/AcroForm"], after.root["/AcroForm"]
    old, new = old_form["/Fields"], new_form["/Fields"]
    if (len(new) != 1 or old.raw_get(0) != new.raw_get(0)
            or new_form.get("/SigFlags") not in (1, 3)
            or (old_form.get("/SigFlags", 0) & ~new_form["/SigFlags"])):
        raise ValueError("Das ursprüngliche Signaturfeld muss erhalten bleiben.")
    compare_dicts(old[0], new[0], ignored=frozenset({"/V", "/AP", "/M", "/AS"}))
    for ref in after.xrefs.explicit_refs_in_revision(rev):
        obj = ref.get_object()
        # Der unveränderte Katalogeintrag /Names verweist auf die Rechnungs-XML.
        # Die Diff-Regeln prüfen diesen Eintrag, _attachments zusätzlich den Inhalt.
        if obj is after.root:
            obj = {k: v for k, v in obj.items() if k != "/Names"}
        _screen(obj)
    # Nur die bestehende Unterschrift darf ausgefüllt werden. Die Regeln kontrollieren
    # auch indirekt referenzierte Objekte wie Seiteninhalt, Fonts und Seitenressourcen.
    changes = _POLICY.apply(after.get_historical_resolver(rev - 1),
                            after.get_historical_resolver(rev))
    if (changes.modification_level != ModificationLevel.FORM_FILLING
            or changes.changed_form_fields != {FIELD}
            or _attachments(after) != _attachments(before)):
        raise ValueError("Die Rechnung oder die beigefügte XML wurde verändert.")


def _hash(signer):
    alg = signer["digest_algorithm"]["algorithm"].native
    mechanism = signer["signature_algorithm"]
    # Bei rsaEncryption wird der Hash durch digestAlgorithm bestimmt.
    if alg not in _HASHES or (mechanism["algorithm"].native != "rsassa_pkcs1v15"
                             and mechanism.hash_algo != alg):
        raise ValueError("Unzulässige oder widersprüchliche Hash-Algorithmen.")
    return alg


def _timestamps(sig):
    for content in (False, True):
        for token in extract_tst_data_iter(sig.signer_info, signed=content):
            cert = extract_certs_for_validation(token).signer_cert
            signer = extract_signer_info(token)
            info = token["encap_content_info"]
            payload = info["content"]
            imprint = payload.parsed["message_imprint"]
            alg = imprint["hash_algorithm"]["algorithm"].native
            tsa_hash = _hash(signer)
            if info["content_type"].native != "tst_info" or alg not in _HASHES:
                raise ValueError("Unzulässiges Zeitstempelformat.")
            target = (sig.compute_digest(alg) if content
                      else digest(alg, sig.signer_info["signature"].native).digest())
            intact, valid = validate_sig_integrity(
                signer, cert, "tst_info", digest(tsa_hash, payload.contents).digest()
            )
            if target != imprint["hashed_message"].native or not (intact and valid):
                raise ValueError("Die Zeitstempelsignatur passt nicht zur Rechnung.")


def _signature(sig, original_size, result, field_name=FIELD):
    if (sig.field_name != field_name or sig.sig_object["/Type"] != "/Sig"
            or sig.sig_object["/SubFilter"] != "/ETSI.CAdES.detached"
            or sig.md_algorithm != _hash(sig.signer_info)
            or sig.signed_revision != sig.reader.total_revisions - 1
            or sig.evaluate_signature_coverage() != SignatureCoverageLevel.ENTIRE_FILE):
        raise ValueError("Keine vollständige PAdES-Signatur mit SHA-256, SHA-384 oder SHA-512.")
    # Ausschließlich der hexadezimale CMS-Wert darf außerhalb des ByteRange liegen.
    start, left, right, tail = sig.byte_range
    if (not all(isinstance(n, int) for n in sig.byte_range) or start != 0
            or not original_size <= left < right < len(result) or right + tail != len(result)
            or result[left:right].lower() != b"<" + sig.pkcs7_content.hex().encode() + b">"):
        raise ValueError("Lücke im signierten Bytebereich.")
    der = cms.ContentInfo.load(sig.pkcs7_content).dump()
    attrs = {a["type"].native for a in sig.signer_info["signed_attrs"]}
    data = sig.signed_data["encap_content_info"]
    if (sig.pkcs7_content != der.ljust(len(sig.pkcs7_content), b"\0")
            or data["content_type"].native != "data" or data["content"].native is not None
            or not {"content_type", "message_digest", "signing_certificate_v2"} <= attrs):
        raise ValueError("Unvollständige oder abweichende CMS-Signatur.")
    intact, valid = validate_sig_integrity(
        sig.signer_info, sig.signer_cert, "data", sig.compute_digest()
    )
    if not (intact and valid):
        raise ValueError("Die erhaltene Signatur ist kryptografisch ungültig.")
    _timestamps(sig)


def verify_pdf(original: bytes, result: bytes) -> None:
    """Prüft Dokumentbindung und Kryptografie offline, nicht QES-Status oder Identität."""
    try:
        if (not original.startswith(b"%PDF-1.7") or not result.startswith(original)
                or not len(original) < len(result) <= 40 * 1024 * 1024):
            raise ValueError("Die Rückgabe ist keine inkrementell signierte Originalrechnung.")
        before = PdfFileReader(BytesIO(original), strict=True)
        rect = before.root["/AcroForm"]["/Fields"][0]["/Rect"]
        _check_field(before, "hidden" if not any(rect) else "name")
        after = PdfFileReader(BytesIO(result), strict=True)
        _changes(before, after)
        if len(after.embedded_signatures) != 1:
            raise ValueError("Genau eine Signatur im Feld „Unterschrift“ erforderlich.")
        from datetime import datetime, timezone
        cert = after.embedded_signatures[0].signer_cert
        if not cert.not_valid_before <= datetime.now(timezone.utc) <= cert.not_valid_after:
            raise ValueError('Signaturzertifikat außerhalb des Gültigkeitszeitraums.')
        _signature(after.embedded_signatures[0], len(original), result)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("Signaturantwort nicht prüfbar oder unzulässige PDF-Änderung.") from exc
