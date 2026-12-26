@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Edit a LOCAL copy only. Leave blank fields for Setup. Use ; between remote IDs.
rem To include a literal percent sign in a BAT value write it twice.
set "BASEURL=https://hil-erica.github.io/ninjutsu/kagebunshin.html"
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

rem Keep credentials out of HTTP requests. Never echo the launch URL.
powershell.exe -NoLogo -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference='Stop'; try {" ^
  "$paths=@($env:ProgramFiles,${env:ProgramFiles(x86)},$env:LOCALAPPDATA);" ^
  "$chrome=$paths | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Google\Chrome\Application\chrome.exe' } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1;" ^
  "if (!$chrome) { Write-Host 'Google Chrome was not found.'; exit 1 };" ^
  "$config=[ordered]@{myuserid=$env:MYID; myroomid=$env:MYROOMID; remoteuserid=$env:REMOTEID; appid=$env:APPID; apikey=$env:APIKEY; capturesize=$env:CAPTURESIZE; websocketurl=$env:WEBSOCKETURL; autowebsockconnect=$env:AUTOWEBSOCKCONNECT; streaming2local=$env:STREAMING2LOCAL; streamingwebsocketurl=$env:STREAMINGWEBSOCKETURL};" ^
  "$pairs=foreach ($item in $config.GetEnumerator()) { if ($item.Value) { $item.Key+'='+[Uri]::EscapeDataString($item.Value) } };" ^
  "$url=$env:BASEURL+'#robot?'+($pairs -join '&');" ^
  "$env:APPID=$null; $env:APIKEY=$null;" ^
  "Start-Process -FilePath $chrome -ArgumentList $url" ^
  "} catch { Write-Host 'Could not open the robot page. Check the local BAT settings.'; exit 1 }"
if errorlevel 1 (
  pause
  exit /b 1
)
endlocal
