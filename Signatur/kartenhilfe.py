# SPDX-License-Identifier: MIT OR Apache-2.0
"""Lokalen Windows-Kartenstart vorbereiten, auch wenn der Launcher ein altes Python findet."""
from hashlib import sha256
import io
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import urllib.request
from zipfile import ZipFile, BadZipFile

VERSION = "3.14.11"
URL = "https://api.nuget.org/v3-flatcontainer/python/{0}/python.{0}.nupkg".format(VERSION)
SIZE = 15875752
DIGEST = "8a4fa1ea5416120d30b6488ac4757cd0ccca3f132e3b7da22d696ccad30090ae"
ROOT = Path(__file__).absolute().parent
ENV = ROOT / ".sec-env"
READY = "karte-v35-bereit.txt"
LOCK = ROOT / "windows-x64.txt"
BUNDLE = ROOT / "Laufzeit" / "python.exe"
WHEELS = ROOT / "Pakete"
CHECK = """import sys, sysconfig, struct, venv, ensurepip, ssl
ok = (sys.implementation.name == 'cpython' and sys.version_info.releaselevel == 'final'
      and (3,12,4) <= sys.version_info[:3] < (3,15)
      and struct.calcsize('P') == 8 and sysconfig.get_platform() == 'win-amd64'
      and not sysconfig.get_config_var('Py_GIL_DISABLED'))
if ok: print(sys.version.split()[0])
sys.exit(0 if ok else 1)
"""
SMOKE = """import pythoncom, pywintypes, pypdfium2, uharfbuzz, fontTools
from pkcs11 import _pkcs11
from pyhanko.sign import signers
from pyhanko.pdf_utils.font.opentype import GlyphAccumulatorFactory
from cryptography.hazmat.primitives import hashes
"""


def check_path(path):
    for parent in (*reversed(path.parents), path):
        st = parent.lstat()
        if not stat.S_ISDIR(st.st_mode) or getattr(st, "st_file_attributes", 0) & 0x400:
            raise ValueError("Lokalen Ordner ohne Links oder Umleitung verwenden.")


def probe(command):
    try:
        job = subprocess.run([*command, "-I", "-S", "-B", "-c", CHECK],
                             capture_output=True, timeout=12, stdin=subprocess.DEVNULL)
        if job.returncode == 0:
            return job.stdout.strip().decode("ascii")
    except (OSError, UnicodeError, subprocess.TimeoutExpired):
        pass
    return None


def extract_runtime(data, target):
    if len(data) != SIZE or sha256(data).hexdigest() != DIGEST:
        raise ValueError("Pruefsumme der Python-Laufzeit stimmt nicht. Start gestoppt.")
    # Nur die unveränderten PSF-Laufzeitdateien aus dem festgelegten Paket.
    with ZipFile(io.BytesIO(data)) as archive:
        for info in archive.infolist():
            if info.filename.startswith("tools/"):
                archive.extract(info, target)
    if not (target / "tools" / "python.exe").is_file():
        raise ValueError("Unvollstaendige Python-Laufzeit.")


def local_runtime():
    print("Lade Python", VERSION, "x64 von NuGet nur in den Formularordner.", flush=True)
    with urllib.request.urlopen(URL, timeout=60) as response:
        if response.geturl() != URL:
            raise ValueError("Unerwartete Weiterleitung beim Python-Download.")
        data = response.read(SIZE + 1)
    target = ROOT / (".python-" + VERSION)
    with tempfile.TemporaryDirectory(dir=str(ROOT), prefix=".aufbau-") as tmp:
        extract_runtime(data, Path(tmp))
        (Path(tmp) / "tools").rename(target)
    return target / "python.exe"


def select_runtime():
    portable = ROOT / (".python-" + VERSION) / "python.exe"
    if BUNDLE.is_file():
        check_path(BUNDLE.parent)
        options = [[str(BUNDLE)]]
    else:
        options = [[sys.executable]]
        if portable.is_file():
            check_path(portable.parent)
            options.insert(0, [str(portable)])
        options += [["py", "-3." + minor] for minor in ("14", "13", "12")]
    for command in options:
        version = probe(command)
        if version:
            print("Verwende Python", version, "x64.")
            return command
    if not BUNDLE.is_file() and not portable.parent.exists():
        print("Das gefundene Python", sys.version.split()[0], "eignet sich nicht fuer die Kartenpakete.")
        command = [str(local_runtime())]
        if probe(command):
            return command
    raise ValueError("Python nicht lauffaehig. ZIP in einen neuen kurzen lokalen Pfad entpacken.")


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


def run_python(command, *args):
    subprocess.run([*command, "-I", "-B", *args], check=True, cwd=str(ROOT))


def install():
    command = select_runtime()
    offline = BUNDLE.is_file()
    if offline:
        if not WHEELS.is_dir():
            raise ValueError("Pakete fehlen. Bitte die gesamte ZIP entpacken.")
        check_path(WHEELS)
    save_old(ENV)
    print("Richte die lokale Kartenumgebung ein. Dies kann einen Moment dauern.", flush=True)
    run_python(command, "-m", "venv", str(ENV))
    python = [str(ENV / "Scripts" / "python.exe")]
    if not probe(python):
        raise ValueError("Die neue Python-Umgebung konnte nicht gestartet werden.")
    if offline:
        print("Installiere die mitgelieferten Pakete ohne Internet.", flush=True)
        source = ["--no-index", "--find-links", str(WHEELS)]
    else:
        print("Lade die festgelegten Pakete von PyPI und pruefe SHA-256.", flush=True)
        source = ["--index-url", "https://pypi.org/simple"]
    run_python(python, "-m", "pip", "--isolated", "--disable-pip-version-check",
               "--no-input", "install", "--no-cache-dir", "--only-binary=:all:",
               "--require-hashes", "--no-compile", *source, "-r", str(LOCK))
    run_python(python, "-m", "pip", "--isolated", "--disable-pip-version-check", "check")
    run_python(python, "-c", SMOKE)
    (ENV / READY).write_text("OK\n", encoding="ascii")


def main():
    if sys.platform != "win32" or not sys.flags.isolated:
        raise ValueError("Bitte Kartenstart.cmd unter Windows verwenden.")
    if len(ROOT.drive) != 2 or "%" in str(ROOT):
        raise ValueError("Bitte lokalen Ordner ohne Prozentzeichen verwenden.")
    arch = os.environ.get("PROCESSOR_ARCHITEW6432") or os.environ.get("PROCESSOR_ARCHITECTURE", "")
    if arch.upper() != "AMD64":
        raise ValueError("Der automatische Kartenstart braucht Windows x64.")
    check_path(ROOT)
    for var in ("PYLAUNCHER_ALLOW_INSTALL", "PYLAUNCHER_ALWAYS_INSTALL"):
        os.environ.pop(var, None)
    os.environ["PIP_CONFIG_FILE"] = os.devnull
    print("Python beim Start", sys.version.split()[0])
    install()


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError:
        print("Die Kartenpakete konnten nicht eingerichtet werden. Bitte Meldung oben beachten.")
        sys.exit(1)
    except (OSError, ValueError, BadZipFile) as error:
        print("Einrichtung fehlgeschlagen.", error)
        sys.exit(1)
