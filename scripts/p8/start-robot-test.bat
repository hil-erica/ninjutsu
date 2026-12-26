@echo off
setlocal
cd /d "%~dp0"
node scripts\p8\stand.mjs
if errorlevel 1 pause
