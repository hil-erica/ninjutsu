$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
if (!(Test-Path -LiteralPath $compiler)) { throw 'Windows .NET Framework compiler required' }
$build = Join-Path $root ('artifacts/ninjutsu-local-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$bundle = Join-Path $build 'ninjutsu-local'
[System.IO.Directory]::CreateDirectory($bundle) | Out-Null
$web = Join-Path $build 'site.zip'
$dist = Join-Path $root 'dist'
$archive = [System.IO.Compression.ZipFile]::Open($web, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in (Get-ChildItem -LiteralPath $dist -Recurse -File)) {
        $name = [System.IO.Path]::GetRelativePath($dist, $file.FullName).Replace('\', '/')
        if ($name -match '^utils/') { continue }
        if ($name -notmatch '^([a-z]+\.html|assets/[\w-]+\.(js|css)|docs/kagebunshin_optionbuttons(_gaze)?\.json|pics/(gestures/)?[^/]+\.(gif|png|svg|ico)|sounds/[^/]+\.mp3|videos/teleoperation\.mp4)$') {
            throw "Unexpected file $name"
        }
        if ($name -eq 'kagebunshin.html') {
            $html = [System.IO.File]::ReadAllText($file.FullName)
            # The portable server has its own launchers. Do not offer the Pages launchers here.
            $html = $html -replace '<a href="\./utils/kagebunshin2launcher(_robot)?\.bat" download>[^<]*</a>', ''
            $html = $html.Replace('<title>影分身 | Ninjutsu</title>', '<title>影分身 | Ninjutsu Local</title>')
            if ($html.Contains('kagebunshin2launcher')) { throw 'Unexpected Pages launcher' }
            $stream = $archive.CreateEntry($name).Open()
            try { $stream.Write([System.Text.Encoding]::UTF8.GetBytes($html)) } finally { $stream.Dispose() }
        } else {
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $name) | Out-Null
        }
    }
} finally { $archive.Dispose() }

$exe = Join-Path $bundle 'ninjutsu-local.exe'
& $compiler /nologo /target:exe /platform:anycpu /optimize+ /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll "/resource:$web,site.zip" "/out:$exe" (Join-Path $PSScriptRoot 'LocalSite.cs')
if ($LASTEXITCODE -ne 0) { throw 'Local server compilation failed' }
foreach ($name in 'start-local.bat','start-robot-local.bat','start-debug.bat','stop-local.bat','start-skyway-debug.bat','stop-skyway-debug.bat',
    'start-device-preview.bat','stop-device-preview.bat') {
    $content = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot $name)).ReplaceLineEndings("`r`n")
    if ($content -match '(?i)(?:appid|apikey)=[^"]') { throw 'Remove credentials from the BAT template' }
    [System.IO.File]::WriteAllText((Join-Path $bundle $name), $content, [System.Text.Encoding]::ASCII)
}
$buttons = Join-Path $bundle 'docs'
[System.IO.Directory]::CreateDirectory($buttons) | Out-Null
foreach ($name in 'kagebunshin_optionbuttons.json','kagebunshin_optionbuttons_gaze.json') {
    Copy-Item -LiteralPath (Join-Path $dist "docs/$name") -Destination $buttons
}
Copy-Item -LiteralPath (Join-Path $root 'docs/02_LOCAL.md') -Destination (Join-Path $bundle 'README.txt')
Copy-Item -LiteralPath (Join-Path $root 'docs/THREE_VIEWER.md') -Destination (Join-Path $bundle 'THREE_VIEWER.md')
Copy-Item -LiteralPath (Join-Path $root 'node_modules/three/LICENSE') -Destination (Join-Path $bundle 'Three-LICENSE.txt')
& (Join-Path $root 'scripts/manual/build.ps1') -OutputPath (Join-Path $bundle 'USER_GUIDE.html')
$output = $build + '.zip'
[System.IO.Compression.ZipFile]::CreateFromDirectory($bundle, $output)
$checksum = (Get-FileHash -LiteralPath $output -Algorithm SHA256).Hash
[System.IO.File]::WriteAllText($output + '.sha256', "$checksum  " + [System.IO.Path]::GetFileName($output) + [System.Environment]::NewLine)
Write-Output $output
Write-Output "SHA256 $checksum"
