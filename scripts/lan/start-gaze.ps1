param(
  [string]$Address,
  [string]$OperatorIP,
  [string]$ReceptionDir="D:\Workspace\N2H-reception",
  [switch]$Rehearse
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot\..\..").Path
$node=Join-Path $env:ProgramFiles 'nodejs\node.exe'
if (!(Test-Path -LiteralPath $node)) { $node=(Get-Command node.exe -ErrorAction Stop).Source }
if (!(Test-Path "$root\dist\kagebunshin.html")){throw 'Build ninjutsu first with npm run build.'}
if (!$Address) {
  $ips=@(Get-NetIPConfiguration | Where-Object {$_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up'} |
    ForEach-Object {$_.IPv4Address.IPAddress} | Where-Object {$_ -match '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)'})
  if ($ips.Count -ne 1) {throw 'Specify this PC LAN address with -Address.'}
  $Address=$ips[0]
}
if(!(Get-NetIPAddress -AddressFamily IPv4 -IPAddress $Address -ErrorAction SilentlyContinue) -or
   $Address -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)'){throw 'Choose a local private IPv4 address.'}
if($OperatorIP -and $OperatorIP -notmatch '^\d+\.\d+\.\d+\.\d+$'){throw 'Invalid operator address'}
if(Get-NetTCPConnection -LocalPort 8443 -State Listen -ErrorAction SilentlyContinue){throw 'TCP 8443 is already in use.'}
$existing=$null
if(Test-Path "$ReceptionDir\session.pid"){
  $n=[int](Get-Content "$ReceptionDir\session.pid" -First 1)
  $entry=Get-CimInstance Win32_Process -Filter "ProcessId=$n"
  if ($entry -and $entry.Name -eq 'node.exe' -and $entry.CommandLine -like "*$ReceptionDir\session.cjs*"){
    if ($entry.CommandLine -notlike '*--skyway*' -or $entry.CommandLine -match '--robot-only|--setup|--verify'){
      throw 'Close the other N2H session first.'
    }
    $existing=$entry
  }
}
Push-Location $ReceptionDir
try {
  & "$ReceptionDir\player.ps1"
  if ($existing) {
    Write-Host 'Pausing the N2H SkyWay test session.'
    'stop' | Set-Content -LiteralPath "$ReceptionDir\stop.flag"
    Wait-Process -Id $existing.ProcessId -Timeout 28 -ErrorAction SilentlyContinue
    if (Get-Process -Id $existing.ProcessId -ErrorAction SilentlyContinue){throw 'SkyWay has not stopped.'}
    Start-Sleep -Seconds 2
  }
  Set-Location -LiteralPath $root
  $options=@('scripts/lan/verify-gaze.mjs',$Address)
  if ($Rehearse){$options+='--test-launcher'}elseif($OperatorIP){$options+=$OperatorIP}
  & $node @options
  $code=$LASTEXITCODE
} finally {
  Pop-Location
  if ($existing -and !(Get-Process -Id $existing.ProcessId -ErrorAction SilentlyContinue)){
    Write-Host 'Restoring the previous N2H SkyWay mode.'
    & powershell.exe -NoProfile -NonInteractive -File "$ReceptionDir\launch.ps1" -SkyWay
  }
}
exit $code
