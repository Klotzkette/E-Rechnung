"""Lokale Übergabe einer bereits geprüften PDF. SPDX-License-Identifier: MIT OR Apache-2.0"""
from datetime import date
import os
from pathlib import Path
import secrets
import stat
import subprocess
import sys

_SIGN = "DATA Boreum - Signieren"


def _check_path(directory):
    # Die Anwendung übergibt ihren absoluten eigenen Ordner, nie einen Browserpfad.
    if not directory.is_absolute() or ".." in directory.parts:
        raise ValueError("Ein lokaler Anwendungsordner wird benötigt.")
    for parent in (*reversed(directory.parents), directory):
        st = parent.lstat()
        if (not stat.S_ISDIR(st.st_mode)
                or getattr(st, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise ValueError("Verknüpfungen und umgeleitete Ordner sind nicht zulässig.")
    return st


def _windows_folder(folder):
    import ctypes
    # mkdir(0o700) setzt erst ab diesen Python-Versionen eine private Windows-ACL.
    ver = sys.version_info[:3]
    if (ver < (3, 10, 15) or (3, 11, 0) <= ver < (3, 11, 10)
            or (3, 12, 0) <= ver < (3, 12, 4)):
        raise ValueError("Bitte eine aktuelle Python-Version mit geschützter Ordneranlage verwenden.")
    system = ctypes.WinDLL("kernel32")
    if len(folder.drive) != 2 or system.GetDriveTypeW(folder.anchor) not in (2, 3, 6):
        raise ValueError("Ein lokales Laufwerk wird benötigt.")
    flags = ctypes.c_uint32()
    if not (system.GetVolumeInformationW(folder.anchor, None, 0, None, None,
                                         ctypes.byref(flags), None, 0)
            and flags.value & 8):  # FILE_PERSISTENT_ACLS
        raise ValueError("Das Laufwerk muss geschützte Zugriffsrechte unterstützen.")


def _windows_sign(path):
    # Die Menüaktion ist im DATA Boreum-Handbuch 11.1.1, Abb. 31, dokumentiert.
    # Bei anderer Beschriftung, Mehrdeutigkeit oder fehlendem pywin32 manuell öffnen.
    try:
        import pythoncom
        from win32com.client import Dispatch
        pythoncom.CoInitializeEx(pythoncom.COINIT_APARTMENTTHREADED)
        try:
            shell = Dispatch("Shell.Application")
            item = shell.NameSpace(str(path.parent)).ParseName(path.name)
            matches = [verb for verb in item.Verbs() if verb.Name == _SIGN]
            if len(matches) != 1:
                return False
            matches[0].DoIt()
            return True
        finally:
            pythoncom.CoUninitialize()
    except Exception:
        # COM-Rückgaben hängen von der installierten Shell-Erweiterung ab.
        return False


def _show_folder(folder):
    try:
        if sys.platform == "win32":
            import ctypes
            buffer = ctypes.create_unicode_buffer(32768)
            size = ctypes.WinDLL("kernel32").GetWindowsDirectoryW(buffer, len(buffer))
            if not 0 < size < len(buffer):
                return
            viewer = str(Path(buffer.value) / "explorer.exe")
        else:
            viewer = "/usr/bin/open" if sys.platform == "darwin" else "/usr/bin/xdg-open"
        subprocess.Popen([viewer, str(folder)], shell=False, stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)
    except OSError:
        pass  # Der Auftrag bleibt auch ohne Dateimanager im angezeigten Unterordner.


def handoff(pdf: bytes, app_dir: Path) -> dict:
    """Nur nach ausdrücklichem Klick aufrufen. started meldet lediglich die Übergabe."""
    if not isinstance(pdf, bytes) or not pdf.startswith(b"%PDF-"):
        raise ValueError("Bitte eine gültige Rechnung übergeben.")
    app_dir = Path(app_dir)
    if sys.platform == "win32":
        _windows_folder(app_dir)
    _check_path(app_dir)
    root = app_dir / "Signaturauftraege"
    try:
        root.mkdir(mode=0o700)
    except FileExistsError:
        pass
    st = _check_path(root)
    if os.name == "posix" and (st.st_uid != os.geteuid() or st.st_mode & 0o022):
        raise ValueError("Der Auftragsordner darf nicht für andere beschreibbar sein.")
    folder = root / (date.today().isoformat() + "-" + secrets.token_hex(16))
    folder.mkdir(mode=0o700)
    st = _check_path(folder)
    if os.name == "posix" and st.st_mode & 0o077:
        raise ValueError("Das Laufwerk muss private Verzeichnisse unterstützen.")
    filename = "Rechnung-UNSIGNIERT.pdf"
    file = folder / filename
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0)
    if os.name == "posix":
        fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            if not os.path.samestat(st, os.fstat(fd)):
                raise ValueError("Der Ordner wurde während der Übergabe verändert.")
            output = os.open(filename, flags | os.O_NOFOLLOW, 0o600, dir_fd=fd)
        finally:
            os.close(fd)
    else:
        output = os.open(file, flags, 0o600)
    with os.fdopen(output, "wb") as stream:
        stream.write(pdf)
        stream.flush()
        os.fsync(stream.fileno())
        saved = os.fstat(stream.fileno())
    _check_path(folder)
    if not os.path.samestat(saved, file.lstat()) or saved.st_size != len(pdf):
        raise ValueError("Die Übergabedatei wurde verändert oder unvollständig gespeichert.")
    started = sys.platform == "win32" and _windows_sign(file)
    if not started:
        _show_folder(folder)
    return {"started": started, "folder": folder.name}
