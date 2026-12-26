$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$artifactDir = Join-Path $root 'artifacts'
[System.IO.Directory]::CreateDirectory($artifactDir) | Out-Null
$files = [ordered]@{
    'start-robot-test.bat' = 'scripts/p8/start-robot-test.bat'
    'README.md' = 'docs/LOCAL_RECEIVER.md'
    'scripts/p8/stand.mjs' = 'scripts/p8/stand.mjs'
    'scripts/p8/receiver.mjs' = 'scripts/p8/receiver.mjs'
    'node_modules/ws/package.json' = 'node_modules/ws/package.json'
    'node_modules/ws/LICENSE' = 'node_modules/ws/LICENSE'
    'node_modules/ws/index.js' = 'node_modules/ws/index.js'
    'node_modules/ws/wrapper.mjs' = 'node_modules/ws/wrapper.mjs'
}
foreach ($dir in @('dist', 'node_modules/ws/lib')) {
    foreach ($file in (Get-ChildItem -LiteralPath (Join-Path $root $dir) -File -Recurse | Sort-Object FullName)) {
        $relative = [System.IO.Path]::GetRelativePath($root, $file.FullName).Replace('\', '/')
        if ($relative -notmatch '^(dist/([a-z]+\.html|assets/[^/]+\.(js|css)|docs/kagebunshin_optionbuttons(_gaze)?\.json|pics/(gestures/)?[^/]+\.(gif|png|svg|ico)|sounds/[^/]+\.mp3|videos/teleoperation\.mp4|utils/kagebunshin2launcher(_robot)?\.bat)|node_modules/ws/lib/[\w-]+\.js)$') {
            throw "Unexpected artifact $relative"
        }
        $files[$relative] = $relative
    }
}
if (!$files.Contains('dist/kagebunshin.html')) { throw 'Build missing' }
$zipName = 'ninjutsu-p8-robot-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.zip'
$output = Join-Path $artifactDir $zipName
$zip = [System.IO.Compression.ZipFile]::Open($output, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($pair in $files.GetEnumerator()) {
        $path = Join-Path $root $pair.Value
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $path, $pair.Key) | Out-Null
    }
} finally { $zip.Dispose() }
$checksum = (Get-FileHash -LiteralPath $output -Algorithm SHA256).Hash
[System.IO.File]::WriteAllText($output + '.sha256', "$checksum  $zipName" + [System.Environment]::NewLine)
Write-Output $output
Write-Output "SHA256 $checksum"
