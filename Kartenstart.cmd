@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
if /i "%~1"=="pruefen" goto check
Signatur\Kartenstart.cmd
exit /b 1
:check
Signatur\Kartenstart.cmd pruefen
