@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Optional robot settings. Leave credentials blank to enter them on the Setup screen.
rem Use ; for multiple remote IDs. Double a literal percent sign in BAT values.
set "MYID=robot"
set "MYROOMID="
set "REMOTEID=operator"
set "APPID="
set "APIKEY="
set "CAPTURESIZE=720"
set "WEBSOCKETURL=wss://127.0.0.1:8000"
set "AUTOWEBSOCKCONNECT=false"
set "STREAMING2LOCAL=false"
set "STREAMINGWEBSOCKETURL=wss://127.0.0.1"
"%~dp0ninjutsu-local.exe" --robot
if errorlevel 1 pause
