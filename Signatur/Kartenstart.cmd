@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
title E-Rechnung - Kartenstart
echo E-Rechnung - Kartenstart
echo Bitte den Leser anschliessen und die Signaturkarte einstecken.
echo Dieses Fenster offen lassen. Die PIN niemals hier eingeben.
set "PY=.sec-env\Scripts\python.exe"
if "%~1"=="entfernen" if exist "%PY%" goto remove
if not exist ".sec-env\karte-v35-bereit.txt" goto prepare
if not exist "%PY%" goto prepare
"%PY%" -I -B -c "import sys; sys.exit(0)" >nul 2>nul
if not errorlevel 1 goto start
:prepare
set "BOOT=py -3"
if exist "Laufzeit\python.exe" goto bundle
py -3 -I -S -c "import sys; sys.exit(sys.version_info < (3,8))" >nul 2>nul
if not errorlevel 1 goto setup
set "BOOT=python"
python -I -S -c "import sys; sys.exit(sys.version_info < (3,8))" >nul 2>nul
if not errorlevel 1 goto setup
echo Python fehlt. Bitte Python 3.14 x64 mit Launcher von python.org installieren.
goto problem
:bundle
set "BOOT=Laufzeit\python.exe"
:setup
if "%~1"=="entfernen" goto removeboot
%BOOT% -I -B -S kartenhilfe.py || goto problem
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
"%PY%" -I -B Startknopf.py --remove || goto problem
pause
exit /b 0
:removeboot
%BOOT% -I -B Startknopf.py --remove || goto problem
pause
exit /b 0
:problem
echo Kartenstart abgebrochen. Bei Problemen die ZIP vollstaendig in einen
echo neuen kurzen Ordner entpacken. Bitte die Meldung oben beachten.
echo Die HTML-Datei kann auch ohne lokalen Helfer geoeffnet werden.
pause
exit /b 1
