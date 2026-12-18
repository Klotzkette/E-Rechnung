# SPDX-License-Identifier: MIT OR Apache-2.0
"""Windows x64. Lokaler Aufbau ausschließlich mit dem Inhalt der Release-ZIP."""
from contextlib import contextmanager
from hashlib import file_digest, sha256
import json
import os
from pathlib import Path
import stat
import subprocess
import sys

ROOT = Path(__file__).absolute().parent
ENV = ROOT / ".sec-env"
READY = "karte-v36-bereit.txt"
LOCK = ROOT / "windows-x64.txt"
BUNDLE = ROOT / "Laufzeit" / "python.exe"
WHEELS = ROOT / "Pakete"
MANIFEST = ROOT / "Pruefsummen.json"
SMOKE = """import sys, pathlib, pythoncom, pywintypes, pypdfium2, uharfbuzz, fontTools
from pkcs11 import _pkcs11
from pyhanko.sign import signers
from pyhanko.pdf_utils.font.opentype import GlyphAccumulatorFactory
from cryptography.hazmat.primitives import hashes
from importlib.metadata import version
if not (pathlib.Path('.sec-env').samefile(sys.prefix)
        and pathlib.Path('Laufzeit').samefile(sys.base_prefix)
        and version('pyHanko') == '0.35.2'):
    raise SystemExit('Falsche lokale Python-Umgebung.')
"""


def linked(st):
    return stat.S_ISLNK(st.st_mode) or bool(getattr(st, "st_file_attributes", 0) & 0x400)


def check_path(path):
    for parent in (*reversed(path.parents), path):
        st = parent.lstat()
        if not stat.S_ISDIR(st.st_mode) or linked(st):
            raise ValueError("Lokalen Ordner ohne Links oder Umleitung verwenden.")


def checksum(path):
    st = path.lstat()
    if linked(st) or not stat.S_ISREG(st.st_mode) or st.st_size > 64 * 1024 * 1024:
        raise ValueError("Unerwartete Datei im Kartenpaket.")
    with path.open("rb") as f:
        return file_digest(f, "sha256").hexdigest()


def verify_package():
    check_path(ROOT)
    check_path(BUNDLE.parent)
    check_path(WHEELS)
    key = checksum(MANIFEST)
    expected = json.loads(MANIFEST.read_bytes())
    essential = {"Signatur/Laufzeit/python.exe", "Signatur/Laufzeit/python314.dll",
                 "Signatur/start.py", "Signatur/windows-x64.txt", "Signatur/Startknopf.py"}
    if not isinstance(expected, dict) or not essential <= expected.keys():
        raise ValueError("Das Signaturpaket ist unvollstaendig.")
    wheel_names = {k for k in expected if k.startswith("Signatur/Pakete/")}
    if len(wheel_names) != 22 or wheel_names != {"Signatur/Pakete/" + p.name for p in WHEELS.iterdir()}:
        raise ValueError("Paketdateien fehlen oder sind hinzugekommen. Bitte ZIP neu entpacken.")
    for name, digest in expected.items():
        path = ROOT.parent / name
        if not name or path.is_absolute() and not path.is_relative_to(ROOT.parent):
            raise ValueError("Unerwarteter Paketpfad.")
        if ".." in path.parts or ":" in name or "\\" in name or name.startswith("/"):
            raise ValueError("Unerwarteter Paketpfad.")
        if checksum(path) != digest:
            raise ValueError("Datei geaendert. Bitte Paket neu entpacken. " + path.name)
    return key


def save_old(env):
    if not os.path.lexists(str(env)):
        return
    check_path(env)
    if not (env / "pyvenv.cfg").is_file():
        raise ValueError("Fremder Ordner .sec-env. Bitte in einen neuen Ordner entpacken.")
    for i in range(1, 100):
        backup = env.with_name(".sec-env-alt-" + str(i))
        if not os.path.lexists(str(backup)):
            env.rename(backup)
            print("Bisherige Python-Umgebung erhalten als", backup.name)
            return
    raise ValueError("Bitte einen neuen Ordner verwenden.")


def run_python(python, *args):
    subprocess.run([str(python), "-I", "-B", *args], check=True, cwd=str(ROOT))


def env_hash(folder):
    """Prüft auch zusätzliche Skripte und DLLs, bevor die Umgebung wieder startet."""
    total = sha256()
    def fail(error):
        raise error
    for base, dirs, files in os.walk(folder, onerror=fail):
        dirs.sort()
        for sub in dirs:
            if linked((Path(base) / sub).lstat()):
                raise ValueError("Unerwartete Verknuepfung im Signaturordner.")
        for name in sorted(files):
            path = Path(base) / name
            if path == folder / READY:
                continue
            total.update(path.relative_to(folder).as_posix().encode("utf-8") + b"\0")
            total.update(checksum(path).encode("ascii"))
    return total.hexdigest()


def current(folder, key):
    if not os.path.lexists(folder):
        return False
    check_path(folder)
    marker = folder / READY
    if not marker.is_file():
        return False
    if linked(marker.lstat()) or marker.stat().st_size > 4096:
        raise ValueError("Ungueltige Startmarkierung.")
    expected = marker.read_text(encoding="utf-8").splitlines()
    if len(expected) != 3 or expected[:2] != [str(folder), key]:
        return False
    if env_hash(folder) != expected[2]:
        raise ValueError("Lokale Kartenumgebung veraendert. ZIP in einen neuen Ordner entpacken.")
    return True


@contextmanager
def setup_lock():
    # Windows gibt die Schreibsperre auch nach einem abgebrochenen Start frei.
    import msvcrt
    with (ROOT / ".einrichtung.lock").open("a+b") as lock:
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise ValueError("Kartenstart laeuft bereits. Bitte kurz warten.") from None
        try:
            yield
        finally:
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


def install(key):
    if current(ENV, key):
        return
    save_old(ENV)
    print("Erster Start. Richte die Kartenumgebung offline ein ...", flush=True)
    run_python(BUNDLE, "-m", "venv", str(ENV))
    python = ENV / "Scripts" / "python.exe"
    run_python(python, "-m", "pip", "--isolated", "--disable-pip-version-check",
               "--no-input", "install", "--no-cache-dir", "--only-binary=:all:",
               "--require-hashes", "--no-compile", "--no-index", "--find-links",
               str(WHEELS), "-r", str(LOCK))
    run_python(python, "-m", "pip", "--isolated", "--disable-pip-version-check", "check")
    run_python(python, "-c", SMOKE)
    (ENV / READY).write_text("\n".join((str(ENV), key, env_hash(ENV))), encoding="utf-8")


def main():
    if (sys.platform != "win32" or not sys.flags.isolated or not sys.flags.no_site
            or not BUNDLE.samefile(sys.executable)):
        raise ValueError("Bitte Kartenstart.cmd aus der entpackten ZIP verwenden.")
    if sys.version_info[:3] != (3, 14, 11) or sys.maxsize < 2**32:
        raise ValueError("Windows x64 mit der mitgelieferten Python-Laufzeit erforderlich.")
    if len(ROOT.drive) != 2 or "%" in str(ROOT):
        raise ValueError("Bitte lokalen Ordner ohne Prozentzeichen verwenden.")
    key = verify_package()
    os.environ["PIP_CONFIG_FILE"] = os.devnull
    os.environ["PIP_NO_INDEX"] = "1"
    with setup_lock():
        install(key)
    if sys.argv[1:2] == ["--open"]:
        # Keine URI, Dokumente oder weiteren Argumente an das Signaturprogramm reichen.
        run_python(ENV / "Scripts" / "python.exe", "Startknopf.py", "--open")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError:
        print("Kartenumgebung konnte nicht gestartet werden. Bitte Meldung oben beachten.")
        sys.exit(1)
    except (OSError, ValueError, ImportError) as error:
        print("Einrichtung fehlgeschlagen.", error)
        sys.exit(1)
