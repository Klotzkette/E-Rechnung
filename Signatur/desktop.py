# SPDX-License-Identifier: MIT OR Apache-2.0
"""Öffnet ausschließlich einen zuvor selbst erzeugten lokalen SecSigner-Auftrag."""
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path, PureWindowsPath


def _association(kind):
    """Über die Windows-Shell dieselbe Öffnen-Aktion abfragen wie beim Start."""
    import ctypes
    from ctypes import wintypes
    query = ctypes.WinDLL('shlwapi.dll', winmode=0x800).AssocQueryStringW
    query.argtypes = [wintypes.DWORD, ctypes.c_int, wintypes.LPCWSTR, wintypes.LPCWSTR,
                      wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
    query.restype = ctypes.c_long
    buffer = ctypes.create_unicode_buffer(32768)
    size = wintypes.DWORD(len(buffer))
    hr = query(0x20, kind, '.secsignerwr', 'open', buffer, ctypes.byref(size))  # NOTRUNCATE
    if hr & 0xFFFFFFFF in (0x80070483, 0x80070002):  # NO_ASSOCIATION / FILE_NOT_FOUND
        return ''
    if hr:
        raise OSError('Dateizuordnung nicht feststellbar.')
    return buffer.value


def secsigner_status():
    """Nur eine Zuordnungsdiagnose. Kein Echtheitsnachweis und kein Programmstart."""
    if sys.platform != 'win32':
        return 'unknown'
    try:
        exe = _association(2)  # ASSOCSTR_EXECUTABLE
        if not exe:
            return 'missing'
        path = PureWindowsPath(exe.strip('"'))
        if not path.is_absolute() or len(path.drive) != 2 or path.suffix.lower() != '.exe':
            return 'other'
        if re.fullmatch(r'sec[ _-]?signer(?:[ _-]?(?:web[ _-]?run|launcher|win|x64|[0-9.]{1,14})){0,4}',
                        path.stem, re.I):
            return 'ready' if os.path.isfile(str(path)) else 'missing'
        if path.stem.lower() in ('java', 'javaw'):
            command = _association(1)  # ASSOCSTR_COMMAND
            if re.search(r'(?:^|[\\/";\s])(?:secsigner\.jar|seccommerce\.secsignersigg\.SecSigner)(?=$|[";\s])',
                         command, re.I):
                return 'ready' if os.path.isfile(str(path)) else 'missing'
        return 'other'
    except (OSError, AttributeError, ValueError):
        return 'unknown'


def _launch(file):
    if sys.platform == 'win32':
        if secsigner_status() != 'ready':
            raise OSError('Bitte den Auftrag direkt in SecSigner öffnen.')
        os.startfile(str(file), 'open')
        return
    if sys.platform == 'darwin':
        command = '/usr/bin/open'
    elif sys.platform.startswith('linux') and os.path.isfile('/usr/bin/xdg-open'):
        command = '/usr/bin/xdg-open'
    else:
        raise OSError('Kein unterstützter Desktop.')
    subprocess.Popen([command, str(file)], stdin=subprocess.DEVNULL,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, shell=False)


def open_request(payload):
    """Der Aufrufer hält den Ordner bis zur Rückgabe, zum Abbruch oder zum Ablauf."""
    if not payload.startswith(b'-Init off\r\n-DocumentBase64 ') or len(payload) > 46 * 1024 * 1024:
        raise ValueError('Ungültiger Auftrag.')
    folder = tempfile.TemporaryDirectory(prefix='E-Rechnung-', ignore_cleanup_errors=True)
    try:
        base = Path(folder.name)
        if sys.platform == 'win32':
            from boreum import _windows_folder, _check_path
            _windows_folder(base)
            _check_path(base)
        file = base / 'Rechnung.secsignerwr'
        with os.fdopen(os.open(file, os.O_CREAT | os.O_EXCL | os.O_WRONLY |
                               getattr(os, 'O_BINARY', 0), 0o600), 'wb') as stream:
            stream.write(payload)
        _launch(file)
        return folder
    except Exception:
        folder.cleanup()
        raise
