# SPDX-License-Identifier: MIT OR Apache-2.0
"""Öffnet ausschließlich einen zuvor selbst erzeugten lokalen SecSigner-Auftrag."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path


def _launch(file):
    if sys.platform == 'win32':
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
