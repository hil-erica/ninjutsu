param([switch]$Verify)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$release=Join-Path $PSScriptRoot 'ProjectionBuild\Release'
$exe=Join-Path $release 'MiracleHuman.exe'
$player=@(Get-CimInstance Win32_Process -Filter "Name='MiracleHuman.exe'")
if ($player.Count -eq 0) {
    $used=@([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object {$_.Port -in 9100,21000,22000})
    if ($used.Count -gt 0) {throw "Unity TCP port in use"}
    $view=@('-tele-view','19427')
    if($Verify){$view+='-tele-reference'}
    $run=Start-Process -FilePath $exe -WorkingDirectory $release -WindowStyle Normal -ArgumentList ($view+@('-localdebug','-selectrobot','N2H','-env','reception','-screen-fullscreen','0','-screen-width','960','-screen-height','600','-logFile',('"' + $PSScriptRoot + '\player.log"'))) -PassThru
    $run.Id | Set-Content -LiteralPath './player.pid' -Encoding ASCII
    $playerId=$run.Id
} elseif ($player.Count -eq 1 -and $player[0].ExecutablePath -eq $exe -and $player[0].CommandLine -like '*-localdebug -selectrobot N2H -env reception*') {
    $playerId=$player[0].ProcessId
} else {throw 'Another MiracleHuman player is open.'}
for ($i=0;$i -lt 35;$i++){
    if(!(Get-Process -Id $playerId -ErrorAction SilentlyContinue)){throw 'Unity exited'}
    $ports=@(Get-NetTCPConnection -State Listen -OwningProcess $playerId -ErrorAction SilentlyContinue | Select-Object -ExpandProperty LocalPort)
    if(9100 -in $ports -and 21000 -in $ports){ Write-Host "N2H.reception ready. PID $playerId";return }
    Start-Sleep -Milliseconds 500
}
throw 'Unity ports are missing'
