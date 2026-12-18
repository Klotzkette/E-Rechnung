# SPDX-License-Identifier: MIT OR Apache-2.0
# Im Projektordner mit PowerShell 7 auf Windows x64 ausführen.
param([string]$Zip = 'dist/E-Rechnung-Signatur.zip')
$ErrorActionPreference = 'Stop'
$dir = Join-Path ([IO.Path]::GetTempPath()) ('ER ' + [IO.Path]::GetRandomFileName())
[IO.Compression.ZipFile]::ExtractToDirectory((Resolve-Path -LiteralPath $Zip).Path, $dir)
Push-Location -LiteralPath $dir
$vars = 'PATH','HTTP_PROXY','HTTPS_PROXY','PIP_NO_INDEX','ERECHNUNG_PKCS11'
$saved = @{}
foreach ($key in $vars) { $saved[$key] = [Environment]::GetEnvironmentVariable($key) }
try {
    $env:PATH = "$env:SystemRoot\System32"
    $env:HTTP_PROXY = $env:HTTPS_PROXY = 'http://127.0.0.1:1'
    $env:PIP_NO_INDEX = '1'
    $env:ERECHNUNG_PKCS11 = $null
    if (Get-Command python.exe,py.exe -ErrorAction SilentlyContinue) { throw 'Python im Suchpfad' }
    $python = '.\Signatur\.sec-env\Scripts\python.exe'
    if (Test-Path $python) { throw 'Die ZIP enthält eine vorinstallierte Umgebung.' }
    foreach ($pass in 1,2) {
        & $env:ComSpec /d /c 'Kartenstart.cmd pruefen < NUL'
        if ($LASTEXITCODE -ne 0) { throw "Kartenstart fehlgeschlagen (Lauf $pass)." }
        $created = (Get-Item $python).CreationTimeUtc
        if ($pass -eq 1) { $first = $created }
        elseif ($created -ne $first) { throw 'Zweiter Start hat die Umgebung neu angelegt.' }
    }
    @'
from pathlib import Path
from http.client import HTTPConnection
from importlib.metadata import version
from threading import Thread
from urllib.parse import urlsplit
import sys, pythoncom, pywintypes, pypdfium2, uharfbuzz, fontTools
from pkcs11 import _pkcs11
from pyhanko.sign import signers

root = Path.cwd()
helpers = root / 'Signatur'
assert sys.version_info[:3] == (3, 14, 11)
assert Path(sys.base_prefix).samefile(helpers / 'Laufzeit')
assert Path(sys.prefix).samefile(helpers / '.sec-env')
assert version('pyHanko') == '0.35.2'
sys.path.insert(0, str(helpers))
import start
html = start.load_html(root)
with start.make_server(html, b'') as server:
    url = urlsplit(server.url)
    assert url.hostname == '127.0.0.1'
    worker = Thread(target=server.serve_forever, daemon=True)
    worker.start()
    conn = HTTPConnection(url.hostname, url.port, timeout=8)
    try:
        conn.request('GET', url.path)
        reply = conn.getresponse()
        assert reply.status == 200 and reply.getheader('Cache-Control') == 'no-store'
        assert reply.read() == html.replace(b'content="off"', b'content="secsigner"', 1)
    finally:
        conn.close()
        server.shutdown()
        worker.join()
print('OK: Windows x64, Python', sys.version.split()[0], 'und lokales Formular')
'@ | & $python -I -B -
    if ($LASTEXITCODE -ne 0) { throw 'Lokaler Formulartest fehlgeschlagen.' }
}
finally {
    foreach ($key in $vars) { [Environment]::SetEnvironmentVariable($key, $saved[$key]) }
    Pop-Location
    Remove-Item -LiteralPath $dir -Recurse -Force
}
