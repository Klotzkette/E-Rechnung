# SPDX-License-Identifier: MIT OR Apache-2.0
"""Optionaler Windows-Startknopf. Der einzige verknüpfte Vorgang ist der Formularstart."""
from pathlib import Path, PureWindowsPath
import sys

SCHEME = 'erechnung-kartenstart'
LABEL = 'Kartenstart E-Rechnung'
IDENTIFIER = 'Klotzkette.E-Rechnung/LocalStart/1/' + SCHEME
CLASSES = 'Software\\Classes\\'
SUBKEYS = ('shell', 'shell\\open', 'shell\\open\\command')


def command(folder, *, legacy=False):
    # Die aufrufende Webseite kann weder Argumente noch Dateien an den Helfer übergeben.
    folder = PureWindowsPath(folder)
    if (len(folder.drive) != 2 or not folder.is_absolute()
            or any(t in str(folder) for t in ('%', '"', '\r', '\n'))
            or '..' in folder.parts):
        raise ValueError('Bitte einen lokalen Ordner ohne Prozentzeichen verwenden.')
    if not legacy:
        python = folder / "Laufzeit" / "python.exe"
        return f'"{python}" -I -S -B "{folder / "kartenhilfe.py"}" --open'
    python = folder / '.sec-env' / 'Scripts' / 'python.exe'
    return f'"{python}" -I -B "{folder / "Startknopf.py"}" --open'


def entries(folder, *, legacy=False):
    return {'': {'': 'URL:' + LABEL, 'URL Protocol': '', 'Application': IDENTIFIER,
                 'Installation': str(folder)}, SUBKEYS[0]: {}, SUBKEYS[1]: {},
            SUBKEYS[2]: {'': command(folder, legacy=legacy)}}


def read_tree(reg, root, path):
    try:
        key = reg.OpenKey(root, path, 0, reg.KEY_READ)
    except FileNotFoundError:
        return None
    with key:
        result = {}
        for sub in ('', *SUBKEYS):
            with reg.OpenKey(root, path + ('\\' + sub if sub else ''), 0, reg.KEY_READ) as part:
                count, n, _ = reg.QueryInfoKey(part)
                if count != (0 if sub == SUBKEYS[-1] else 1):
                    raise ValueError('Andere Windows-Zuordnung gefunden. Keine Änderung.')
                fields = {}
                for j in range(n):
                    name, value, kind = reg.EnumValue(part, j)
                    if kind != reg.REG_SZ:
                        raise ValueError('Unbekannter Eintrag. Keine Änderung.')
                    fields[name] = value
                result[sub] = fields
        return result


def update(reg, folder, remove=False, confirm=input):
    key = CLASSES + SCHEME
    previous = read_tree(reg, reg.HKEY_CURRENT_USER, key)
    if previous is not None:
        old = previous[''].get('Installation')
        if not old or previous not in (entries(old), entries(old, legacy=True)):
            raise ValueError('Eine andere App verwendet diese Verknüpfung. Keine Änderung.')
    elif remove:
        print('Kein eigener Startknopf eingerichtet.')
        return
    elif read_tree(reg, reg.HKEY_CLASSES_ROOT, SCHEME) is not None:
        raise ValueError('Der Name ist bereits belegt. Keine Änderung.')
    if remove:
        print('Verknüpfung entfernen für', old)
        new = None
    else:
        new = entries(folder)
        if previous == new:
            print('Der Startknopf ist schon eingerichtet.')
            return
        if previous:
            print('Bisheriger eigener Kartenstart in', old)
        print('Neuer Kartenstart in', folder)
        print('Nur für Ihr Windows-Benutzerkonto wird der Link', SCHEME + '://start', 'eingerichtet.')
        print('Auch andere Webseiten können einen Start anfragen. Das Formular öffnet sich und prüft den Kartenleser.')
        print('Keine Anmeldung, keine PIN-Abfrage und keine automatische Signatur.')
    if confirm('Änderung bestätigen? JA eingeben, sonst Eingabetaste: ').strip() != 'JA':
        print('Keine Änderung vorgenommen.')
        return
    if read_tree(reg, reg.HKEY_CURRENT_USER, key) != previous:
        raise ValueError('Zwischenzeitliche Änderung festgestellt. Bitte erneut prüfen.')
    if remove:
        for sub in (*reversed(SUBKEYS), ''):
            reg.DeleteKey(reg.HKEY_CURRENT_USER, key + ('\\' + sub if sub else ''))
        print('Eigene Verknüpfung entfernt. Die Dateien bleiben erhalten.')
        return
    # Den Startbefehl zuletzt eintragen. Keine fremden Zweige übernehmen.
    created = []
    try:
        for sub, fields in new.items():
            dest = key + ('\\' + sub if sub else '')
            with reg.CreateKeyEx(reg.HKEY_CURRENT_USER, dest, 0, reg.KEY_WRITE) as part:
                if previous is None:
                    created.append(dest)
                for name, value in fields.items():
                    reg.SetValueEx(part, name, 0, reg.REG_SZ, value)
        if read_tree(reg, reg.HKEY_CURRENT_USER, key) != new:
            raise OSError('Windows konnte die Einrichtung nicht bestätigen.')
    except OSError:
        if previous is None:
            for dest in reversed(created):
                reg.DeleteKey(reg.HKEY_CURRENT_USER, dest)
        else:
            for sub, fields in previous.items():
                dest = key + ('\\' + sub if sub else '')
                with reg.OpenKey(reg.HKEY_CURRENT_USER, dest, 0, reg.KEY_WRITE) as part:
                    for name, value in fields.items():
                        reg.SetValueEx(part, name, 0, reg.REG_SZ, value)
        raise
    print('Eingerichtet. Öffnen Sie die HTML-Datei und wählen Sie „Kartenstart öffnen“.')


def open_form(folder):
    # Keine Parameter aus der URI auswerten, selbst wenn Windows sie anhängt.
    sys.argv[:] = [str(folder / 'start.py'), '--auto']
    import start
    start.main()


def main():
    if sys.platform != 'win32' or not sys.flags.isolated:
        raise ValueError('Bitte Kartenstart.cmd unter Windows verwenden.')
    import winreg
    folder = Path(__file__).resolve().parent
    mode = sys.argv[1:2]
    if mode == ['--remove'] and len(sys.argv) == 2:
        update(winreg, folder, remove=True)
        return
    if mode not in (['--install'], ['--open'], ['--check']):
        raise ValueError('Bitte nur über Kartenstart.cmd starten.')
    command(folder)
    exe = folder / '.sec-env' / 'Scripts' / 'python.exe'
    if not exe.is_file() or not exe.samefile(sys.executable):
        raise ValueError('Bitte Startknopf-einrichten.cmd ausführen.')
    sys.path.insert(0, str(folder))
    from boreum import _check_path, _windows_folder
    _windows_folder(folder)
    _check_path(folder)
    _check_path(exe.parent)
    if mode == ['--open']:
        open_form(folder)
        return
    if len(sys.argv) != 2:
        raise ValueError('Unerwartete Parameter.')
    import start
    from webauth import verify_pdf
    start.load_html(folder.parent)
    if mode == ['--check']:
        from genericsign import inspect_pdf
        from desktop import secsigner_status
        from reader import scan_readers
        from pades import sign_document
        print("Formular und Offline-Pakete OK.")
        print("PC/SC", scan_readers()["pcsc"], "SecSigner Web-Run", secsigner_status())
        return
    update(winreg, folder)


if __name__ == '__main__':
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print('Abgebrochen.')
    except (OSError, ValueError, ImportError) as error:
        print('Kartenstart nicht verfügbar.', error)
        if sys.argv[1:2] == ['--open'] and sys.stdin.isatty():
            input('Bitte die Anleitung prüfen. Weiter mit der Eingabetaste.')
        raise SystemExit(1)
