@echo off
setlocal
"%~dp0ninjutsu-local.exe" --pair
if errorlevel 1 pause
