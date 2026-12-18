# SPDX-License-Identifier: MIT OR Apache-2.0
"""Aus dem Repository das lokale Formular und sein Windows-Paket bauen."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
# Ausschließlich auslieferbare Dateien. Keine lokalen Umgebungen oder Nutzerdaten.
FILES = (
    "LICENSE-APACHE", "LICENSE-MIT", "Signatur/Anleitung.txt",
    "Kartenstart.cmd", "Signatur/Startknopf-einrichten.cmd", "Signatur/Startknopf-entfernen.cmd",
    "Signatur/Kartenstart.cmd", "Signatur/Startknopf.py",
    "Signatur/kartenhilfe.py", "Signatur/windows-x64.txt",
    "Signatur/boreum.py", "Signatur/card.py", "Signatur/desktop.py",
    "Signatur/karte.txt", "Signatur/pades.py", "Signatur/reader.py",
    "Signatur/requirements.txt", "Signatur/start.py", "Signatur/webauth.py",
    "Signatur/webjob.py", "Signatur/genericsign.py", "Signatur/preview_pdf.py",
)


def build():
    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    html = (ROOT / "docs/index.html").read_bytes()
    (dist / "E-Rechnung.html").write_bytes(html)
    with ZipFile(dist / "E-Rechnung-Signatur.zip", "w") as archive:
        archive.writestr(ZipInfo("E-Rechnung.html"), html, ZIP_DEFLATED)
        for name in FILES:
            data = (ROOT / name).read_bytes()
            if name.endswith(".cmd"):
                data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            archive.writestr(ZipInfo(name), data, ZIP_DEFLATED)


if __name__ == "__main__":
    build()
