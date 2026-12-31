@echo off
setlocal EnableExtensions DisableDelayedExpansion
node.exe "%~dp0settings.cjs" --check
if errorlevel 1 (
  echo Check private\start-skyway-debug.bat.
  if /i not "%~1"=="--quiet" pause
  exit /b 1
)
if /i not "%~1"=="--quiet" pause
exit /b 0
