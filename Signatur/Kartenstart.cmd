@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
title E-Rechnung - Kartenstart
echo E-Rechnung - Kartenstart
echo Dieses Fenster offen lassen. Die PIN niemals hier eingeben.
set "BASE=Laufzeit\python.exe"
set "PY=.sec-env\Scripts\python.exe"
if not exist "%BASE%" goto incomplete
if "%~1"=="entfernen" goto remove
echo Pruefe die mitgelieferten Dateien ...
"%BASE%" -I -S -B kartenhilfe.py || goto problem
if /i "%~1"=="pruefen" goto check
if "%~1"=="einrichten" goto register
echo Bitte den Leser anschliessen und die Signaturkarte einstecken.
"%PY%" -I -B Startknopf.py --open
if errorlevel 1 goto problem
exit /b 0
:check
"%PY%" -I -B Startknopf.py --check || goto problem
exit /b 0
:register
"%PY%" -I -B Startknopf.py --install || goto problem
pause
exit /b 0
:remove
"%BASE%" -I -S -B Startknopf.py --remove || goto problem
pause
exit /b 0
:incomplete
echo Die mitgelieferte Windows-Laufzeit fehlt. Bitte E-Rechnung-Signatur.zip
echo von der Release-Seite herunterladen und vollstaendig entpacken.
:problem
echo Kartenstart abgebrochen. Die Meldung oben beachten. Bei Bedarf die ZIP
echo in einen neuen, kurzen lokalen Ordner entpacken und erneut starten.
if /i "%~1"=="pruefen" exit /b 1
pause
exit /b 1
