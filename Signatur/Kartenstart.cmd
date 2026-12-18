@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
title E-Rechnung - Kartenstart
echo E-Rechnung - Kartenstart
echo Bitte den Leser anschliessen und die Signaturkarte einstecken.
echo Dieses Fenster offen lassen. Die PIN niemals hier eingeben.
if "%~1"=="entfernen" goto remove
set "PY=.sec-env\Scripts\python.exe"
if exist ".sec-env\v34-bereit.txt" if exist "%PY%" goto ready
echo Erster Start: Python ab 3.12.4 mit dem Windows-Launcher py empfohlen.
echo Lade die benoetigten Python-Pakete in den lokalen Signaturordner.
py -3 -I -m venv .sec-env || goto problem
"%PY%" -I -m pip --disable-pip-version-check install --only-binary=:all: -r requirements.txt || goto problem
echo OK>".sec-env\v34-bereit.txt"
:ready
if not defined ERECHNUNG_PKCS11 goto start
if exist ".sec-env\karte-v34-bereit.txt" goto start
echo Richte die Schnittstelle fuer das angegebene Kartenmodul ein.
"%PY%" -I -m pip --disable-pip-version-check install --only-binary=:all: -r karte.txt || goto fallback
echo OK>".sec-env\karte-v34-bereit.txt"
goto start
:fallback
echo Kartenmodul nicht verfuegbar. Weiter mit SecSigner.
:start
if "%~1"=="einrichten" goto register
"%PY%" -I -B Startknopf.py --open
if errorlevel 1 goto problem
exit /b 0
:register
"%PY%" -I -B Startknopf.py --install || goto problem
pause
exit /b 0
:remove
py -3 -I -B Startknopf.py --remove || goto problem
pause
exit /b 0
:problem
echo Kartenstart abgebrochen. Python und entpackten Ordner pruefen.
echo Die HTML-Datei kann auch ohne lokalen Helfer geoeffnet werden.
pause
exit /b 1
