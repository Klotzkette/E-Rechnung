# SPDX-License-Identifier: MIT OR Apache-2.0
"""Lokaler, lesender Gerätetest ohne PIN, eigene Kartenbefehle oder Signatur.

PC/SC liefert Gerätenamen und Belegungsstatus. Das optional vom Benutzer
lokal gewählte PKCS#11-Modul prüft unabhängig davon, ob es passende,
öffentlich lesbare Zertifikate anbietet. Keine Zuordnung eines Zertifikats
zu einem bestimmten PC/SC-Leser und keine Aussage zum QES-Vertrauen.
"""
from collections import Counter
import ctypes as C
from pathlib import Path
import sys
import unicodedata


_NO_READERS = 0x8010002E
_NO_SERVICE = (0x8010001D, 0x8010001E)
_EMPTY, _PRESENT = 0x10, 0x20
_UNCERTAIN = 0x01 | 0x04 | 0x08  # IGNORE, UNKNOWN, UNAVAILABLE


def _system_library():
    if sys.platform == 'win32':
        # Ausschließlich aus dem Windows-Systemverzeichnis laden.
        return C.WinDLL('WinSCard.dll', winmode=0x800)
    if sys.platform == 'darwin':
        return C.CDLL('/System/Library/Frameworks/PCSC.framework/PCSC')
    if sys.platform.startswith('linux'):
        return C.CDLL('libpcsclite.so.1')
    raise OSError


def _probe(lib, platform):
    windows = platform == 'win32'
    wide = 'W' if windows else ''
    char = C.c_wchar if windows else C.c_char
    name = C.c_wchar_p if windows else C.c_char_p
    # pcsc-lite benutzt auch auf LP64 unsigned long. WinSCard und das
    # macOS-Framework verwenden dagegen 32-Bit-DWORDs.
    word = C.c_uint32 if windows or platform == 'darwin' else C.c_ulong
    context = C.c_size_t if windows else word

    class State(C.Structure):
        # Nur ein Eintrag pro Abfrage. Die Größe des hinteren Puffers
        # (je nach PC/SC-Version 33 oder 36 Bytes) beeinflusst keinen
        # weiteren Eintrag. Der Inhalt wird nicht ausgewertet.
        _fields_ = [('reader', name), ('user', C.c_void_p), ('current', word),
                    ('event', word), ('size', word), ('unused', C.c_ubyte * 36)]

    def api(symbol, *args):
        f = getattr(lib, symbol)
        f.argtypes = args
        f.restype = word
        return lambda *values: f(*values) & 0xFFFFFFFF

    establish = api('SCardEstablishContext', word, C.c_void_p, C.c_void_p, C.POINTER(context))
    release = api('SCardReleaseContext', context)
    listing = api('SCardListReaders' + wide, context, name, C.POINTER(char), C.POINTER(word))
    query = api('SCardGetStatusChange' + wide, context, word, C.POINTER(State), word)
    ctx = context()
    status = establish(0, None, None, C.byref(ctx))  # SCARD_SCOPE_USER
    if status:
        return ('no-service' if status in _NO_SERVICE else 'error'), []
    try:
        # Für Multi-SZ zuerst die Länge abfragen. Keine Fremdallokation.
        length = word()
        status = listing(ctx, None, None, C.byref(length))
        if status == _NO_READERS or (not status and length.value == 0):
            return 'ok', []
        if status or not 1 <= length.value <= 65536:
            return ('no-service' if status in _NO_SERVICE else 'error'), []
        buf = (char * length.value)()
        status = listing(ctx, None, buf, C.byref(length))
        if status == _NO_READERS:
            return 'ok', []
        if status or length.value > len(buf):
            return ('no-service' if status in _NO_SERVICE else 'error'), []
        result = []
        for raw in buf[:length.value].split('\0' if windows else b'\0'):
            if not raw:
                break
            if len(result) >= 128:
                return 'error', []
            # SCARD_STATE_UNAWARE mit Timeout 0, kein SCardConnect.
            state = State(reader=raw)
            status = query(ctx, 0, C.byref(state), 1)
            if status in _NO_SERVICE:
                return 'no-service', []
            flags = state.event
            present = None
            if not status and not (flags & _UNCERTAIN):
                bits = flags & (_PRESENT | _EMPTY)
                if bits in (_PRESENT, _EMPTY):
                    present = bits == _PRESENT
            text = raw if windows else raw.decode('utf-8', 'replace')
            text = ''.join(c for c in text if not unicodedata.category(c).startswith('C'))
            result.append({'name': text.strip()[:160], 'present': present})
        return 'ok', result
    finally:
        release(ctx)


def _details(cert, fingerprint, state):
    """Nur Angaben zur lokalen Auswahl. Keine Kartenkennung, Schlüssel-ID oder DER."""
    from pades import signer_name
    try:
        name = signer_name(cert)
    except (ValueError, TypeError, AttributeError):
        name = ''
        if state == 'valid':
            state = 'blocked'
    return {'name': name, 'fingerprint': fingerprint, 'state': state,
            'expires': cert.not_valid_after.date().isoformat(),
            'algorithm': cert.public_key.algorithm.upper()}


def pin_issue(flags, definitions):
    """Der dringendste Hinweis je Karte, sowohl beim Prüfen als auch vor der Freigabe."""
    for flag, code in ((definitions.USER_PIN_LOCKED, 'pin-locked'),
                       (definitions.USER_PIN_FINAL_TRY, 'pin-final'),
                       (definitions.USER_PIN_TO_BE_CHANGED, 'pin-change'),
                       (getattr(definitions, 'USER_PIN_COUNT_LOW', 0x10000), 'pin-low')):
        if flags & flag:
            return code
    return None


def signing_options(module_path, *, overview=None, issues=None):
    """Lesend prüfen. Für Diagnose und Freigabe gelten dieselben Kriterien.

    Die Zertifikate bleiben im lokalen Prozess. protected_signer wiederholt
    die Kontrolle vor der PIN-Eingabe und nach der geschützten Anmeldung.
    """
    if not module_path:
        return 'none', []
    if issues is None:
        issues = set()
    try:
        path = Path(module_path)
        if not path.is_absolute() or str(path).startswith(('//', '\\\\')):
            return 'unavailable', []
        import card
        # Derselbe Lock wie beim Signieren. Niemals parallel anmelden.
        with card._lock:
            try:
                path, driver = card._module(path)
            except card.CardError:
                return 'unavailable', []
            present = list(driver.get_slots(token_present=True))
            slots = {s.slot_id: s for s in present}
            if len(slots) != len(present):
                return 'error', []
            if not slots:
                return 'no-card', []
            inactive = []
            candidates = (card.available_certificates(path, inactive=inactive)
                          if overview is not None else card.available_certificates(path))
            protected = [c for c in candidates if c.protected]
            if len(protected) < len(candidates):
                issues.add('no-protected-path')
            if not candidates and not inactive:
                issues.add('no-public-certificate')
            for _, _, state in inactive:
                issues.add(state if state in ('expired', 'future') else 'incomplete')
            # Der Signierer kann pro Token und Schlüssel-ID nur genau
            # ein öffentlich sichtbares Zertifikat eindeutig auswählen.
            matches = Counter((c.binding, c.key_id) for c in candidates)
            usable = []
            for choice in protected:
                if matches[choice.binding, choice.key_id] != 1:
                    issues.add('ambiguous')
                    continue
                slot = slots.get(choice.binding[1])
                if slot is None:
                    return 'error', []
                token = slot.get_token()
                if card._binding(path, token) != choice.binding:
                    return 'error', []
                if not token.flags & card.F.PROTECTED_AUTHENTICATION_PATH:
                    issues.add('no-protected-path')
                    continue
                problem = pin_issue(token.flags, card.F)
                if problem:
                    issues.add(problem)
                    continue
                try:
                    card._mechanism(slot, choice.cert.public_key.algorithm)
                except card.CardError:
                    issues.add('no-sign-mechanism')
                    continue
                usable.append(choice)
            # Ein Fingerabdruck darf keine zwei verschiedenen Karten bezeichnen.
            if len(usable) > 1:
                counts = Counter(c.fingerprint for c in usable)
                if len(counts) != len(usable):
                    issues.add('ambiguous')
                usable = [c for c in usable if counts[c.fingerprint] == 1]
            if overview is not None:
                allowed = {(c.fingerprint, c.binding, c.key_id) for c in usable}
                rows = [_details(c.cert, c.fingerprint,
                                 'valid' if (c.fingerprint, c.binding, c.key_id) in allowed else 'blocked')
                        for c in candidates]
                rows.extend(_details(*item) for item in inactive)
                overview.extend(rows)
            if candidates and not protected:
                return 'no-protected-path', []
            return ('ready' if usable else 'no-cert'), usable
    except (ImportError, OSError):
        return 'unavailable', []
    except Exception:
        # Treiberfehler können lokale Pfade oder personenbezogene Daten enthalten.
        return 'error', []


def _module_status(module_path):
    status, choices = signing_options(module_path)
    return status, len(choices)


def scan_readers(module_path=None):
    """Der Modulpfad darf ausschließlich aus der lokalen Startkonfiguration stammen."""
    try:
        pcsc, readers = _probe(_system_library(), sys.platform)
    except (OSError, AttributeError):
        pcsc, readers = 'unavailable', []
    except Exception:
        pcsc, readers = 'error', []
    overview = []
    issues = set()
    module, choices = signing_options(module_path, overview=overview, issues=issues)
    result = {'readers': readers, 'pcsc': pcsc, 'module': module, 'certificates': len(choices)}
    if issues:
        result['issues'] = sorted(issues)
    if overview:
        result['options'] = overview
    return result
