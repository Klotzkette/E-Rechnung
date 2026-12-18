# SPDX-License-Identifier: MIT OR Apache-2.0
"""Lokale PKCS#11-Anbindung für PDF-Signaturen mit SHA-256.

Den absoluten Modulpfad ausschließlich in der lokalen Anwendung auswählen.
Das Modul ist ausführbarer Hersteller-Code. Der Browser wählt ausschließlich
über den SHA-256-Fingerabdruck eines lokal ermittelten Zertifikats.
Pro Signatur eine neue Sitzung. Abgelaufene Zertifikate dienen ausschließlich
der Anzeige. Kartentreiber müssen Zertifikat und CKA_ID vor der Anmeldung
anzeigen und den geschützten Anmeldeweg unterstützen. Ein zusätzlicher
CKU_CONTEXT_SPECIFIC-Login ist nicht implementiert.
Die Auswahl prüft weder Vertrauenskette, Widerruf noch den Status als QES.
"""

from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
from threading import RLock

import pkcs11 as p11
from asn1crypto import x509
from pkcs11 import Attribute as A, Mechanism as M, ObjectClass as C, TokenFlag as F
from pyhanko.sign.pkcs11 import PKCS11Signer


class CardError(RuntimeError):
    """Hinweis für die lokale Anwendung."""


@dataclass(frozen=True)
class Choice:
    cert: x509.Certificate = field(repr=False, compare=False)
    fingerprint: str
    token_label: str
    protected: bool
    key_id: bytes = field(repr=False)
    binding: tuple = field(repr=False)


_lock = RLock()
_changed = "Karte oder Zertifikat geändert. Bitte die Karte neu auswählen."


def _module(path):
    try:
        p = Path(path)
        if not p.is_absolute() or str(p).startswith(("//", "\\\\")):
            raise ValueError
        p = p.resolve(strict=True)
        if not p.is_file() or str(p).startswith(("//", "\\\\")):
            raise ValueError
        return str(p), p11.lib(str(p))
    except (ValueError, TypeError, OSError, p11.PKCS11Error, RuntimeError):
        raise CardError("Das lokale PKCS#11-Modul konnte nicht geladen werden. "
                        "Bitte Herstellerdatei, Pfad und Systemarchitektur prüfen.") from None


def _binding(path, token):
    return (path, token.slot.slot_id, token.manufacturer_id, token.model, token.serial, token.label)


def _choices(path, token, session, *, inactive=None):
    from pades import signer_name

    now = datetime.now(timezone.utc)
    for obj in list(session.get_objects({A.CLASS: C.CERTIFICATE})):
        try:
            der = obj[A.VALUE]
            cert = x509.Certificate.load(der, strict=True)
            usage = cert.key_usage_value
            if (cert.ca or usage is None or 'non_repudiation' not in usage.native
                    or cert.public_key.algorithm not in ('rsa', 'ec')):
                continue
            fingerprint = sha256(der).hexdigest()
            try:
                key_id = obj[A.ID]
            except (KeyError, p11.AttributeTypeInvalid, p11.AttributeValueInvalid, p11.AttributeSensitive):
                key_id = None
            try:
                name = signer_name(cert)
            except (ValueError, TypeError, AttributeError):
                name = ''
            if now > cert.not_valid_after:
                state = 'expired'
            elif now < cert.not_valid_before:
                state = 'future'
            elif not key_id or not name:
                state = 'blocked'
            else:
                yield Choice(cert, fingerprint, token.label,
                             bool(token.flags & F.PROTECTED_AUTHENTICATION_PATH),
                             key_id, _binding(path, token))
                continue
            # Niemals als Choice zurückgeben, auch nicht bei derselben CKA_ID
            # eines erneuerten Zertifikats. Bei der Anmeldung nochmals prüfen.
            if inactive is not None:
                inactive.append((cert, fingerprint, state))
        except (ValueError, TypeError, KeyError, OverflowError, p11.AttributeTypeInvalid,
                p11.AttributeValueInvalid, p11.AttributeSensitive):
            continue


def available_certificates(module_path: str, *, inactive=None) -> list[Choice]:
    """Ohne Anmeldung lesen. Für die Anzeige auch choice.protected berücksichtigen."""
    with _lock:
        path, module = _module(module_path)
        result = []
        try:
            for slot in module.get_slots(token_present=True):
                try:
                    token = slot.get_token()
                    if token.flags & F.TOKEN_INITIALIZED:
                        with token.open() as session:
                            result.extend(_choices(path, token, session, inactive=inactive))
                except (p11.TokenNotPresent, p11.TokenNotRecognised):
                    continue
        except p11.PKCS11Error:
            raise CardError("Die Karte konnte nicht ohne Anmeldung gelesen werden.") from None
        return result


def _check_choice(path, token, session, choice):
    matches = [item for item in _choices(path, token, session) if item.key_id == choice.key_id]
    if len(matches) != 1 or matches[0] != choice:
        raise CardError(_changed)
    return matches[0].cert


def _mechanism(slot, algorithm):
    # Vor der Anmeldung genau einen Mechanismus bestimmen. Kein zweiter Versuch.
    mechanisms = slot.get_mechanisms()
    combined, raw = (M.ECDSA_SHA256, M.ECDSA) if algorithm == 'ec' else (M.SHA256_RSA_PKCS, M.RSA_PKCS)
    if combined in mechanisms:
        return False
    if raw in mechanisms:
        return True
    raise CardError("Kein passendes Signaturverfahren für SHA-256 auf der Karte gefunden.")


@contextmanager
def protected_signer(module_path: str, choice: Choice):
    """Erst nach ausdrücklicher Freigabe aufrufen. Keine PIN über die Anwendung."""
    with _lock:
        path, module = _module(module_path)
        try:
            slots = [slot for slot in module.get_slots(token_present=True)
                     if slot.slot_id == choice.binding[1]]
            if len(slots) != 1:
                raise CardError(_changed)
            slot = slots[0]
            token = slot.get_token()
            if _binding(path, token) != choice.binding:
                raise CardError(_changed)
            with token.open() as public:
                cert = _check_choice(path, token, public, choice)
            raw = _mechanism(slot, cert.public_key.algorithm)
            # Direkt vor der einzigen Anmeldung Kartenwechsel und PIN-Status prüfen.
            token = slot.get_token()
            if _binding(path, token) != choice.binding:
                raise CardError(_changed)
            if not token.flags & F.PROTECTED_AUTHENTICATION_PATH:
                raise CardError("Der Kartentreiber meldet keinen geschützten Anmeldeweg. "
                                "Bitte die Signatursoftware des Anbieters verwenden.")
            if token.flags & (F.USER_PIN_LOCKED | F.USER_PIN_FINAL_TRY | F.USER_PIN_TO_BE_CHANGED):
                raise CardError("Die Karte meldet einen kritischen PIN-Status. "
                                "Bitte zuerst mit der Software des Kartenanbieters prüfen.")
            with token.open(user_pin=p11.PROTECTED_AUTH) as session:
                cert = _check_choice(path, token.slot.get_token(), session, choice)
                keys = list(session.get_objects({A.CLASS: C.PRIVATE_KEY, A.ID: choice.key_id, A.SIGN: True}))
                if len(keys) != 1:
                    raise CardError("Kein eindeutiger Signaturschlüssel zum gewählten Zertifikat.")
                yield PKCS11Signer(session, signing_cert=cert, key_id=choice.key_id,
                                   use_raw_mechanism=raw)
        except p11.FunctionCancelled:
            raise CardError("Freigabe am Gerät abgebrochen.") from None
        except (p11.PinIncorrect, p11.PinLocked, p11.PinExpired, p11.PinInvalid):
            raise CardError("Freigabe abgelehnt. Bitte PIN-Status mit der Herstellersoftware prüfen.") from None
        except (p11.DeviceRemoved, p11.TokenNotPresent):
            raise CardError(_changed) from None
        except p11.PKCS11Error:
            raise CardError("Signatur mit dieser Karte fehlgeschlagen. Bitte Karte, "
                            "Leser und Treiber prüfen. Es erfolgt kein automatischer Neuversuch.") from None
