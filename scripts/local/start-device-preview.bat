@echo off
setlocal
"%~dp0ninjutsu-local.exe" --devices
if errorlevel 1 pause
