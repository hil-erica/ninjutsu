@echo off
if /i not "%~1"=="--settings" setlocal EnableExtensions DisableDelayedExpansion
rem Edit only the private copy. Use %% for a literal percent. Keep the quotes.
set "N2H_USER="
set "APPID="
set "APIKEY="
rem The options below apply only to the standalone debug windows.
set "MYROOMID="
set "OPERATORID=operator"
set "ROBOTID=robot"
set "CAPTURESIZE=720"
set "WEBSOCKETURL=wss://127.0.0.1:8000"
set "AUTOWEBSOCKCONNECT=false"
if /i "%~1"=="--settings" exit /b 0
if /i not "%~nx0"=="start-skyway-debug.bat" (
  echo Copy this sample to private\start-skyway-debug.bat before editing.
  exit /b 1
)
if not exist "%~dp0..\local\ninjutsu-local.exe" (
  echo For standalone debug, unpack ninjutsu-local into the deployment's local folder.
  exit /b 1
)
"%~dp0..\local\ninjutsu-local.exe" --skyway-debug
if errorlevel 1 pause
