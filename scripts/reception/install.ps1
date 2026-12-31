# Deploy only the reviewed launcher files. Secrets, Unity, WSL and logs are separate.
[CmdletBinding()]
param(
    [string]$Destination,
    [switch]$Update
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
if (!$Destination) {
    $Destination = Join-Path (Split-Path (Split-Path $repo -Parent) -Parent) 'N2H-reception'
}
$target = [IO.Path]::GetFullPath($Destination).TrimEnd('\')
if (!$target -or $target -eq [IO.Path]::GetPathRoot($target).TrimEnd('\') -or
    ($target+'\').StartsWith($repo+'\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose a deployment directory outside the repository.'
}
$files = @('SkyWay.cmd','SkyWay-Setup.cmd','SkyWay-Robot.cmd','Start.cmd','Stop.cmd',
           'launch.ps1','player.ps1','Wait-WslReady.ps1','session.cjs','replay-test.cjs',
           'settings.cjs','Check-SkyWay.cmd','start-skyway-debug.example.bat')
foreach ($name in $files) {
    if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot $name) -PathType Leaf)) { throw "Missing $name" }
    $to = Join-Path $target $name
    if (Test-Path -LiteralPath $to) {
        if (!$Update) { throw "Already deployed: $name. Stop the session before using -Update." }
        if ((Get-Item -LiteralPath $to -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Cannot update a link: $name"
        }
    }
}
$private = Join-Path $target 'private'
foreach ($folder in @($target,$private)) {
    if ((Test-Path -LiteralPath $folder) -and
        ((Get-Item -LiteralPath $folder -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Choose a regular directory.'
    }
}
[IO.Directory]::CreateDirectory($private) | Out-Null
# A copied private folder should remain ignored even in a different checkout.
$ignore = Join-Path $private '.gitignore'
if (!(Test-Path -LiteralPath $ignore)) {
    [IO.File]::WriteAllText($ignore, "*"+[Environment]::NewLine, [Text.Encoding]::ASCII)
}
foreach ($name in $files) {
    [IO.File]::Copy((Join-Path $PSScriptRoot $name), (Join-Path $target $name), $Update.IsPresent)
}
Write-Host "Installed public launchers in $target"
Write-Host 'Copy your private folder here or create private\start-skyway-debug.bat from the example.'
Write-Host 'Check-SkyWay.cmd validates the BAT without starting any service.'
