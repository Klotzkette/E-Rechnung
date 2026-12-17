@echo off
setlocal
cd /d "%~dp0" || exit /b 1
echo Lokaler Signaturstart fuer das Rechnungsformular
echo.
echo 1  Leser pruefen, SecSigner oder DATA Boreum
echo 2  Zusaetzlich direkte Karte mit bekanntem PKCS#11-Modul
echo 3  Startknopf in der HTML-Datei einmalig einrichten
echo 4  Eigene Windows-Verknuepfung entfernen
echo 5  Beenden
choice /c 12345 /n /m "Auswahl [1/2/3/4/5] "
if errorlevel 5 exit /b
if errorlevel 4 goto remove
if errorlevel 3 goto install
if errorlevel 2 goto hardware
if not errorlevel 1 exit /b
set "MODE=--secsigner"
goto soft
:install
set "MODE=install"
:soft
set "DEPS=requirements.txt"
set "ENV=.sec-env"
goto run
:hardware
set "MODE="
set "DEPS=karte.txt"
set "ENV=.karte-env"
:run
if exist "%ENV%\bereit.txt" if exist "%ENV%\Scripts\python.exe" goto start
echo Fuer den ersten Start wird aktuelles Python ab 3.12.4 empfohlen.
echo Die Installation laedt Python-Pakete aus dem Internet. Es werden keine Rechnungen gesendet.
choice /c JN /m "Pakete in eine lokale Umgebung im entpackten Ordner installieren"
if errorlevel 2 exit /b
if not errorlevel 1 exit /b
py -3 -I -m venv "%ENV%" || goto problem
"%ENV%\Scripts\python.exe" -I -m pip install --only-binary=:all: -r "%DEPS%" || goto problem
echo OK>"%ENV%\bereit.txt"
:start
if "%MODE%"=="install" goto register
"%ENV%\Scripts\python.exe" start.py %MODE%
if errorlevel 1 goto problem
exit /b
:register
".sec-env\Scripts\python.exe" -I -B Startknopf.py --install || goto problem
pause
exit /b
:remove
py -3 -I -B Startknopf.py --remove || goto problem
pause
exit /b
:problem
echo Bitte Anleitung und Fehlermeldung pruefen. Alternativ die HTML direkt oeffnen und extern signieren.
pause
exit /b 1
