@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Fill APPID and APIKEY on this PC only. Never share this configured BAT.
rem Use %% for a literal percent sign in a value. Blank fields can be entered in Setup.
set "APPID="
set "APIKEY="
rem Leave MYROOMID blank to use a fresh shared room on each start.
set "MYROOMID="
set "OPERATORID=operator"
set "ROBOTID=robot"
set "CAPTURESIZE=720"
rem Control WebSocket is optional and independent of the SkyWay data stream.
rem The settings below apply only to the robot window.
set "WEBSOCKETURL=wss://127.0.0.1:8000"
set "AUTOWEBSOCKCONNECT=false"
"%~dp0ninjutsu-local.exe" --skyway-debug
if errorlevel 1 pause
