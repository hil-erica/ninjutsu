@echo off
setlocal
"%~dp0ninjutsu-local.exe" --local
if errorlevel 1 pause
