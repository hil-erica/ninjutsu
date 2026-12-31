# Start WSL before the desktop application competes with model loading and paging.
# No changes to the distribution, background services, memory limits or caches.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_.-]+$')][string]$Distribution,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_.-]+$')][string]$User,
    [ValidatePattern('^[a-zA-Z0-9_.-]+$')][string]$StartupProcess,
    [ValidateRange(0,1048576)][int]$MinAvailableMiB = 4096,
    [ValidateRange(1,1000000)][int]$MaxPageReads = 1500,
    [ValidateRange(1,30)][int]$StableSamples = 3,
    [ValidateRange(1,600)][int]$TimeoutSeconds = 90,
    [switch]$RequireReady
)

$ErrorActionPreference = 'Stop'
$wslArgs = @('--distribution',$Distribution,'--user',$User,'--exec')
$timer = [Diagnostics.Stopwatch]::StartNew()
$previous = $null
$steady = 0
$ready = $false
Write-Host "Preparing $Distribution before starting Unity ..."
do {
    if ($StartupProcess) {
        $rows = @(wsl.exe @wslArgs ps -C $StartupProcess -o rss=)
        if ($LASTEXITCODE -notin @(0,1)) { throw 'WSL process query failed.' }
        $resident = 0
        foreach ($line in $rows) {
            if ($line -match '^\s*(\d+)\s*$') { $resident += [int64]$Matches[1] }
        }
        $resident = [Math]::Round($resident / 1024)
    } else {
        wsl.exe @wslArgs /bin/true
        if ($LASTEXITCODE -ne 0) { throw 'Cannot start WSL.' }
        $resident = 0
    }
    $memory = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory -Property AvailableMBytes,PagesInputPersec
    $free = [int64]$memory.AvailableMBytes
    $pages = [int64]$memory.PagesInputPersec
    $loaded = !$StartupProcess -or ($resident -gt 0 -and $null -ne $previous -and [Math]::Abs($resident-$previous) -le 16)
    $previous = $resident
    if ($loaded -and $free -ge $MinAvailableMiB -and $pages -le $MaxPageReads) {
        $steady++
    } else {
        $steady = 0
    }
    Write-Verbose "availableMiB=$free pagesInPerSec=$pages startupRSSMiB=$resident steady=$steady"
    if ($steady -ge $StableSamples) { $ready = $true; break }
    Start-Sleep -Milliseconds 1500
} while ($timer.Elapsed.TotalSeconds -lt $TimeoutSeconds)

$state = "after $([int]$timer.Elapsed.TotalSeconds)s (availableMiB=$free pagesInPerSec=$pages startupRSSMiB=$resident)"
if ($ready) {
    Write-Host "WSL ready $state"
} elseif ($RequireReady) {
    throw "Startup resources not stable $state"
} else {
    Write-Warning "Startup resources not stable $state. Continuing without a readiness guarantee."
}
# Bridge the gap to the first ROS process, including slow Unity scene loads.
Start-Process -FilePath wsl.exe -ArgumentList ($wslArgs + @('/bin/sleep','30')) -WindowStyle Hidden
