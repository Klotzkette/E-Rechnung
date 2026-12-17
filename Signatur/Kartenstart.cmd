@echo off
setlocal
cd /d "%~dp0" || exit /b 1
echo Lokaler Signaturstart fuer das Rechnungsformular
echo.
echo 1  Leser pruefen, SecSigner oder DATA Boreum
echo 2  Zusaetzlich direkte Karte mit bekanntem PKCS#11-Modul
echo 3  Beenden
choice /c 123 /n /m "Auswahl [1/2/3] "
if errorlevel 3 exit /b
if errorlevel 2 goto hardware
set "MODE=--secsigner"
set "DEPS=requirements.txt"
set "ENV=.sec-env"
goto run
:hardware
set "MODE="
set "DEPS=karte.txt"
set "ENV=.karte-env"
:run
if exist "%ENV%\bereit.txt" if exist "%ENV%\Scripts\python.exe" goto start
echo Fuer den ersten Start wird Python 3.12.4 oder neuer empfohlen.
echo Die Installation laedt Python-Pakete aus dem Internet. Es werden keine Rechnungen gesendet.
choice /c JN /m "Pakete in eine lokale Umgebung im entpackten Ordner installieren"
if errorlevel 2 exit /b
py -3 -m venv "%ENV%" || goto problem
"%ENV%\Scripts\python.exe" -m pip install --only-binary=:all: -r "%DEPS%" || goto problem
echo OK>"%ENV%\bereit.txt"
:start
"%ENV%\Scripts\python.exe" start.py %MODE%
if errorlevel 1 goto problem
exit /b
:problem
echo Bitte Anleitung und Fehlermeldung pruefen. Alternativ die HTML direkt oeffnen und extern signieren.
pause
exit /b 1
