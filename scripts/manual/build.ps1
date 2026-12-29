# Build from the repository's single Markdown source with PowerShell 7 (Markdig).
param([string]$OutputPath)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
if (!$OutputPath) { $OutputPath = Join-Path $root 'artifacts/ninjutsu-user-guide.html' }
$docs = Join-Path $root 'docs'
$body = (ConvertFrom-Markdown -Path (Join-Path $docs '01_USER_GUIDE.md')).Html

# Use the explicit Markdown anchors for navigation on GitHub and offline.
$chapters = [regex]::Matches($body, '<p><a id="([\w-]+)"></a></p>\s*<h2[^>]*>([^<]+)</h2>')
if (!$chapters.Count) { throw 'No manual chapters found' }
$links = foreach ($chapter in $chapters) {
    $id = $chapter.Groups[1].Value
    $title = $chapter.Groups[2].Value
    $body = $body.Replace($chapter.Value, "<h2 id=""$id"">$title</h2>")
    "<a href=""#$id"">$title</a>"
}
foreach ($match in [regex]::Matches($body, 'href="#([^"]+)"')) {
    $anchor = $match.Groups[1].Value
    if (!$body.Contains("id=""$anchor""")) { throw "Unknown anchor $anchor" }
}
$body = $body -replace '<p>(<a href="#[\w-]+">[^<]+</a> ・ ){4,}<a href="#[\w-]+">[^<]+</a></p>', ''
$body = $body -replace '<p>(<img [^>]+>)</p>\s*<p><em>(図[^<]+)</em></p>', '<figure>$1<figcaption>$2</figcaption></figure>'
$body = $body -replace 'src="(manual/images/[\w-]+\.png)"', {
    $bytes = [IO.File]::ReadAllBytes((Join-Path $docs $_.Groups[1].Value))
    'src="data:image/png;base64,' + [Convert]::ToBase64String($bytes) + '"'
}
if ($body -match 'src="(?!data:image/png;base64,)') { throw 'The manual must be available offline' }

$style = @'
*{box-sizing:border-box}
html{scroll-padding:24px}
body{margin:0;background:#f4f7f7;color:#172f40;font:16px/1.86 "Yu Gothic UI","Meiryo",sans-serif;overflow-wrap:anywhere}
main{max-width:1310px;margin:auto;display:grid;grid-template-columns:268px minmax(0,1fr);align-items:start}
nav{position:sticky;top:0;max-height:100vh;overflow:auto;padding:42px 12px 24px}
nav b{display:block;letter-spacing:.14em;color:#14685e;font-size:13px;padding:0 10px 20px}
a{color:#006961;text-underline-offset:3px}
nav a{display:block;text-wrap:pretty;text-decoration:none;padding:7px 10px;font-size:14px;line-height:1.6;color:#29475b;border-radius:5px}
nav a:hover,nav a[aria-current]{background:#d8eee9;color:#054e48}
nav small{display:block;color:#516576;margin:24px 10px 0}
article{min-width:0;background:#fff;padding:46px clamp(20px,4vw,66px) 64px}
h1,h2,h3{line-height:1.45;letter-spacing:.015em;text-wrap:pretty}
h1{font-size:clamp(25px,3vw,37px);margin:0}
h1+p strong,h2{color:#066e64}
h2{margin:54px 0 18px;border-top:1px solid #c2d7d8;padding-top:25px;font-size:1.55em}
h3{margin:32px 0 12px;font-size:1.19em}
p{margin:14px 0}
li{margin:.54em 0}
ul,ol{padding-left:1.65em}
li::marker{color:#066e64;font-weight:700}
code{font: .92em/1.6 Consolas,monospace;background:#eef3f5;border-radius:4px;padding:.1em .28em}
blockquote{margin:24px 0;padding:2px 18px;background:#fff6e7;border-left:4px solid #d19a42;color:#5f430e}
table{width:100%;border-collapse:collapse;font-size:.94em;line-height:1.75}
th,td{padding:.68em .85em;vertical-align:top;text-align:left;border-bottom:1px solid #d9e3e7}
thead{background:#e3f2ef;color:#135451}
tr>:first-child{width:27%}
figure{margin:24px auto;text-align:center}
figure img{display:block;margin:auto;max-width:100%;max-height:665px;object-fit:contain;border-radius:6px;box-shadow:0 0 0 1px #d3dee2,0 6px 18px #12283b0e;cursor:zoom-in}
figcaption{color:#4c6374;font-size:.9em;margin-top:12px;line-height:1.7}
dialog{border:0;border-radius:8px;padding:10px;max-width:96vw;max-height:96vh;cursor:zoom-out}
dialog::backdrop{background:#051621dd}
dialog img{display:block;max-width:max(90vw,1040px);max-height:max(82vh,800px)}
dialog button{position:sticky;top:0;left:0;display:block;margin:0 0 8px auto;padding:6px 14px;background:#0a675d;border:0;border-radius:4px;color:#fff;cursor:pointer}
@media(max-width:880px){main{display:block}nav{position:static;max-height:none;padding:16px}nav b{padding-bottom:6px}nav a{display:inline-block;padding:5px 8px}nav small{margin-top:8px}article{padding-top:25px}body{font-size:15px}h2{font-size:1.28em}th,td{padding:7px 5px;font-size:.95em}}
@media print{@page{margin:15mm}body{font-size:10pt;background:#fff}main{display:block}nav,dialog{display:none}article{padding:0}figure img{max-height:140mm;box-shadow:none}figure,blockquote,tr{break-inside:avoid}h2,h3{break-after:avoid}h2{margin-top:24px}}
'@
$script = @'
const dialog=document.querySelector('dialog'), large=dialog.querySelector('img')
for (const image of document.querySelectorAll('figure img')) {
  image.tabIndex=0
  image.setAttribute('role','button')
  image.setAttribute('aria-label','拡大表示　'+image.alt)
  image.onclick=()=>{large.src=image.src;large.alt=image.alt;dialog.showModal();dialog.scrollTo(0,0)}
  image.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();image.click()}}
}
dialog.onclick=()=>dialog.close()
const links=document.querySelectorAll('nav a')
function mark(){for(const a of links)a.hash===(location.hash||'#top')?a.setAttribute('aria-current','location'):a.removeAttribute('aria-current')}
addEventListener('hashchange',mark)
mark()
'@
$html = @"
<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>影分身 統合操作マニュアル ｜ ninjutsu</title><style>$style</style></head>
<body id="top"><main><nav aria-label="目次"><b>NINJUTSU　/　操作ガイド</b>
<a href="#top">はじめに</a>
$($links -join [Environment]::NewLine)
<small>画像をクリックすると拡大します。<br>Esc で元に戻ります。</small></nav>
<article>$body</article></main>
<dialog aria-label="画面の拡大"><button autofocus>閉じる</button><img alt=""></dialog>
<script>$script</script></body></html>
"@
$full = [IO.Path]::GetFullPath($OutputPath, $PWD.Path)
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($full)) | Out-Null
[IO.File]::WriteAllText($full, $html)
