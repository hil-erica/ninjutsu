param([switch]$SkyWay,[switch]$RobotOnly,[switch]$Setup,[switch]$Stop,[switch]$Verify,[switch]$ViewerTest,[switch]$SkipWslReady)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$playerPath=Join-Path $PSScriptRoot 'ProjectionBuild\Release\MiracleHuman.exe'
function Get-LocalSession {
    if(Test-Path -LiteralPath './session.pid'){
        $n=[int](Get-Content -LiteralPath './session.pid' -First 1)
        $entry=Get-CimInstance Win32_Process -Filter "ProcessId=$n"
        if ($entry.Name -eq 'node.exe' -and $entry.CommandLine -like "*$PSScriptRoot\session.cjs*"){return $entry}
    }
}
$existing=Get-LocalSession
if ($Stop){
    if($existing){
        'stop' | Set-Content -LiteralPath ./stop.flag
        Wait-Process -Id $existing.ProcessId -Timeout 22 -ErrorAction SilentlyContinue
        if(Get-LocalSession){throw 'Please close the N2H Chrome window and try again.'}
    }
    if(Test-Path -LiteralPath ./player.pid){
        $n=[int](Get-Content -LiteralPath ./player.pid -First 1)
        $entry=Get-CimInstance Win32_Process -Filter "ProcessId=$n"
        if($entry.ExecutablePath -eq $playerPath -and $entry.CommandLine -like '*-localdebug -selectrobot N2H -env reception*'){
            $player=Get-Process -Id $n
            $null=$player.CloseMainWindow()
            if(!$player.WaitForExit(6000)){ Write-Host 'Close the N2H player window to finish.' }
        }
    }
    Write-Host 'N2H session stopped.'
    exit 0
}
if($existing){Write-Host 'N2H is already running. Use Stop.cmd before changing mode.';exit 0}
# Confirm configuration before starting Unity, WSL or a browser.
$nodeExe=(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$mode=if($SkyWay -and !$Setup){'--auto'}else{'--manual'}
$account=& $nodeExe (Join-Path $PSScriptRoot 'settings.cjs') $mode
if($LASTEXITCODE -ne 0 -or !$account){throw 'Check the private BAT or use SkyWay-Setup.cmd with N2H_USER set.'}
$env:N2H_USER=$account
if(!$env:N2H_DISTRO){$env:N2H_DISTRO='WorldTracker-22.04'}
if(!$env:NINJUTSU_ROOT){$env:NINJUTSU_ROOT=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\github\ninjutsu'))}
if(!(Test-Path -LiteralPath (Join-Path $env:NINJUTSU_ROOT 'dist\kagebunshin.html'))){throw 'Check NINJUTSU_ROOT and run npm run build.'}
if($Verify -or $ViewerTest){[IO.Directory]::CreateDirectory((Join-Path $PSScriptRoot 'verification-unity')) | Out-Null}
# Load the existing WSL startup services before competing for memory with Unity and Chrome.
if (!$Setup -and !$SkipWslReady) {
    & "$PSScriptRoot\Wait-WslReady.ps1" -Distribution $env:N2H_DISTRO -User $env:N2H_USER -StartupProcess ttssrv
}
& "$PSScriptRoot\player.ps1" -Verify:$Verify
if(Test-Path -LiteralPath ./stop.flag){Remove-Item -LiteralPath ./stop.flag}
$opts=@(('"' + $PSScriptRoot + '\session.cjs"'))
if($SkyWay){
    $window=@(Get-Process | Where-Object { $_.MainWindowTitle -ceq 'MiracleHuman' })
    if($window.Count -ne 1 -or $window[0].MainWindowHandle -eq 0){throw 'Expected one visible MiracleHuman window'}
    $player=Get-CimInstance Win32_Process -Filter "ProcessId=$($window[0].Id)"
    if($player.ExecutablePath -ne $playerPath -or $player.CommandLine -notlike '*-localdebug -selectrobot N2H -env reception*'){throw 'Unexpected Unity player'}
    $opts+='--skyway'
    $opts+="--unity-window=$($window[0].MainWindowHandle.ToInt64())"
}
if($Verify -or $ViewerTest){$opts+='--verify'}
if($ViewerTest){$opts+='--viewer'}
if($RobotOnly){$opts+='--robot-only'}
if($Setup){$opts+='--setup'}
$node=Start-Process -FilePath $nodeExe -WorkingDirectory $PSScriptRoot -ArgumentList $opts -WindowStyle Hidden -RedirectStandardOutput "$PSScriptRoot\session.log" -RedirectStandardError "$PSScriptRoot\error.log" -PassThru
Write-Host 'Connecting WSL and Chrome ...'
for($i=0;$i -lt 270;$i++){
    Start-Sleep -Milliseconds 500
    if($node.HasExited){ throw 'N2H launch failed. See error.log and ros.log.' }
    if(Select-String ' READY v2 |Waiting for SkyWay' -CaseSensitive -Quiet -LiteralPath ./session.log){Write-Host "N2H ready (PID $($node.Id))";if($RobotOnly){Write-Host 'Open Room.txt locally to share the current Room ID.'};exit 0}
}
throw 'Open session.log and ros.log to check startup.'
