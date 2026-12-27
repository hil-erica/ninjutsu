@echo off
setlocal
"%~dp0ninjutsu-local.exe" --stop-devices
if errorlevel 1 pause
