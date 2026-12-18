# SPDX-License-Identifier: MIT OR Apache-2.0
"""Aus dem Repository das lokale Formular und sein Windows-Paket bauen."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import io
import json
from pathlib import Path, PureWindowsPath
import re
import stat
from tempfile import TemporaryDirectory
import time
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
# Ausschließlich auslieferbare Dateien. Keine lokalen Umgebungen oder Nutzerdaten.
FILES = (
    "LICENSE-APACHE", "LICENSE-MIT", "Signatur/Anleitung.txt", "Signatur/DRITTANBIETER.txt",
    "Kartenstart.cmd", "Signatur/Startknopf-einrichten.cmd", "Signatur/Startknopf-entfernen.cmd",
    "Signatur/Kartenstart.cmd", "Signatur/Startknopf.py",
    "Signatur/kartenhilfe.py", "Signatur/windows-x64.txt",
    "Signatur/boreum.py", "Signatur/card.py", "Signatur/desktop.py",
    "Signatur/karte.txt", "Signatur/pades.py", "Signatur/reader.py",
    "Signatur/requirements.txt", "Signatur/start.py", "Signatur/webauth.py",
    "Signatur/webjob.py", "Signatur/genericsign.py", "Signatur/preview_pdf.py",
)


RUNTIME = "python-3.14.11.nupkg"
INPUTS = ROOT / "scripts/windows-x64.json"
ALLOWED = {".nupkg": {"api.nuget.org"}, ".whl": {"files.pythonhosted.org"},
           ".gz": {"files.pythonhosted.org", "codeload.github.com"}}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def pinned(name, entry, local=None):
    """Download only at build time. An explicit local mirror disables all requests."""
    u = urlsplit(entry["url"])
    size = entry["bytes"]
    if (not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]+", name)
            or u.scheme != "https" or u.query or u.fragment
            or u.netloc not in ALLOWED.get(Path(name).suffix, ())
            or not 1 <= size <= 32 * 1024 * 1024):
        raise ValueError(f"Unzulässige Paketquelle für {name}")
    if local is not None:
        file = local / name
        if file.is_symlink() or not file.is_file() or file.stat().st_size != size:
            raise ValueError(f"Lokale Paketdatei fehlt oder hat falsche Größe: {name}")
        data = file.read_bytes()
    else:
        for attempt in range(3):
            try:
                with build_opener(NoRedirect).open(entry["url"], timeout=45) as response:
                    if response.status != 200 or response.geturl() != entry["url"]:
                        raise ValueError(f"Ungültige Antwort für {name}")
                    data = response.read(size + 1)
                break
            except OSError:
                if attempt == 2:
                    raise
                time.sleep(2 ** attempt)
    if len(data) != size or sha256(data).hexdigest() != entry["sha256"]:
        raise ValueError(f"Prüfsumme oder Größe von {name} stimmt nicht")
    return data


def dependencies(local=None):
    spec = json.loads(INPUTS.read_bytes())
    wheels = {n: v["sha256"] for n, v in spec.items() if n.endswith(".whl")}
    hashes = re.findall(r"--hash=sha256:([a-f0-9]{64})", (ROOT / "Signatur/windows-x64.txt").read_text(encoding="utf-8"))
    if (RUNTIME not in spec or len(wheels) != 22 or sorted(hashes) != sorted(wheels.values())
            or sum(n.endswith(".tar.gz") for n in spec) != 6):
        raise ValueError("Unvollständige oder abweichende Windows-Paketliste")
    with ThreadPoolExecutor(max_workers=5) as pool:
        return dict(zip(spec, pool.map(lambda name: pinned(name, spec[name], local), spec)))


def valid_name(name):
    win = PureWindowsPath(name)
    return bool(win.parts and not win.drive and not win.root and not win.is_reserved()
                and all(part not in ("", ".", "..") and not part.endswith((" ", "."))
                        for part in name.split("/"))
                and not re.search(r'[\\:*?"<>|\x00-\x1f]', name))


def runtime(data):
    with ZipFile(io.BytesIO(data)) as package:
        members = [i for i in package.infolist() if i.filename.startswith("tools/") and not i.is_dir()]
        names = {i.filename for i in members}
        required = {"tools/python.exe", "tools/python314.dll", "tools/LICENSE.txt",
                    "tools/Lib/venv/scripts/nt/venvlauncher.exe"}
        if not required <= names or sum(i.file_size for i in members) > 80 * 1024 * 1024:
            raise ValueError("Windows-Laufzeit unvollständig oder zu groß")
        for info in members:
            if stat.S_ISLNK(info.external_attr >> 16) or not valid_name(info.filename):
                raise ValueError("Unsicherer Laufzeitpfad")
            yield "Signatur/Laufzeit/" + info.filename[len("tools/"):], package.read(info)


def package(archive, inputs, html):
    seen, hashes = set(), {}

    def add(name, data, compress=ZIP_DEFLATED):
        if not valid_name(name) or name.casefold() in seen:
            raise ValueError(f"Ungültiger oder doppelter Dateiname: {name}")
        seen.add(name.casefold())
        entry = ZipInfo(name)
        entry.create_system = 0
        archive.writestr(entry, data, compress)
        if not name.startswith("Signatur/Quellen/"):
            hashes[name] = sha256(data).hexdigest()

    add("E-Rechnung.html", html)
    for name in FILES:
        p = ROOT / name
        if p.is_symlink() or not p.resolve().is_relative_to(ROOT):
            raise ValueError("Unerwartete Verknüpfung im Paket")
        data = p.read_bytes()
        if name.endswith(".cmd"):
            data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
        if name == "Signatur/start.py" and sha256(html).hexdigest().encode() not in data:
            raise ValueError("HTML und Kartenstart passen nicht zusammen")
        add(name, data)
    for name, data in runtime(inputs[RUNTIME]):
        add(name, data)
    for name, data in sorted(inputs.items()):
        if name.endswith(".whl"):
            add("Signatur/Pakete/" + name, data, ZIP_STORED)
        elif name.endswith(".tar.gz"):
            add("Signatur/Quellen/" + name, data, ZIP_STORED)
        elif name != RUNTIME:
            raise ValueError("Unbekannte Paketart")
    add("Signatur/Pruefsummen.json", json.dumps(hashes, sort_keys=True, indent=1).encode("ascii"))


def build(local=None):
    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    inputs = dependencies(local)
    html = (ROOT / "docs/index.html").read_bytes()
    with TemporaryDirectory(dir=dist) as tmp:
        output = Path(tmp) / "E-Rechnung-Signatur.zip"
        with ZipFile(output, "w") as archive:
            package(archive, inputs, html)
        with ZipFile(output) as archive:
            if archive.testzip() is not None:
                raise ValueError("Fehler in der erzeugten Signatur-ZIP")
        (dist / "E-Rechnung.html").write_bytes(html)
        output.replace(dist / output.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", type=Path, metavar="ORDNER", help="Geprüfte Originalpakete lokal lesen")
    build(parser.parse_args().offline)
