# 从 Mixkit 按标签抓 BGM 候选（Mixkit 没有 API，这里抓标签页）。
# 下载的是 Mixkit 的完整试听 MP3；许可为 Mixkit Free License（免费商用、免署名）。
#
#   pwsh scripts/fetch-music.ps1 -Tag chinese -Count 1
#   pwsh scripts/fetch-music.ps1 -Tag festive -Count 3 -Query "new year"
#
# 下载记录追加到 素材库\音频\来源记录.csv（source=mixkit）。
param(
    [Parameter(Mandatory = $true)][string]$Tag,
    [int]$Count = 2,
    [string]$Query = '',
    [string]$OutDir = '',
    [string]$UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
)

$ErrorActionPreference = 'Stop'

if (-not $OutDir) {
    $ws = $env:DSH_WORKSPACE
    if (-not $ws) { $ws = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) }
    $OutDir = Join-Path $ws 'AE\素材库\音频\_候选'
}
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$recordPath = Join-Path (Split-Path $OutDir -Parent) '来源记录.csv'
$pageUrl = "https://mixkit.co/free-stock-music/tag/$Tag/"

$html = (Invoke-WebRequest -Uri $pageUrl -UseBasicParsing -Headers @{ 'User-Agent' = $UserAgent } -TimeoutSec 40).Content

# 每张卡片：audio-player 的 preview URL + h2 标题（中间可能隔着大段 HTML）
$cards = [regex]::Matches(
    $html,
    'data-audio-player-preview-url-value="(https://assets\.mixkit\.co/music/[^"]+\.mp3)"[\s\S]{0,8000}?<h2 class="item-grid-card__title">\s*([^<]+?)\s*</h2>'
)

function Get-SafeName($text) {
    $name = [string]$text
    $name = $name -replace '[^0-9A-Za-z\u4e00-\u9fff]+', '_'
    $name = $name -replace '_+', '_'
    $name = $name.Trim('_', ' ')
    if ($name -eq '') { $name = 'bgm' }
    if ($name.Length -gt 40) { $name = $name.Substring(0, 40) }
    return $name
}

$picked = @()
foreach ($card in $cards) {
    $title = $card.Groups[2].Value.Trim()
    if ($Query -ne '' -and $title -notmatch [regex]::Escape($Query)) { continue }
    $picked += [pscustomobject]@{ Title = $title; Url = $card.Groups[1].Value }
    if ($picked.Count -ge $Count) { break }
}

if ($picked.Count -eq 0) {
    Write-Host "Mixkit tag '$Tag' 下没找到匹配 '$Query' 的曲目"
    exit 1
}

$rows = @()
foreach ($track in $picked) {
    $id = [regex]::Match($track.Url, '/music/(\d+)/').Groups[1].Value
    $file = '音乐_{0}_{1}.mp3' -f (Get-SafeName $track.Title), $id
    $dest = Join-Path $OutDir $file
    try {
        Invoke-WebRequest -Uri $track.Url -Headers @{ 'User-Agent' = $UserAgent } -OutFile $dest -TimeoutSec 120
    } catch {
        Write-Host "下载失败 $($track.Title): $($_.Exception.Message)"
        continue
    }
    $rows += [pscustomobject]@{
        id           = ''
        name         = $track.Title
        license      = 'Mixkit Free'
        licenseUrl   = 'https://mixkit.co/license/'
        durationSec  = ''
        file         = $file
        author       = ''
        source       = 'mixkit'
        downloadedAt = (Get-Date).ToString('o')
    }
    Write-Host ("OK  {0}  {1}" -f $file, $track.Title)
}

if ($rows.Count -eq 0) { Write-Host '一个都没下载成功'; exit 1 }

$csv = $rows | ConvertTo-Csv -NoTypeInformation
if (Test-Path $recordPath) {
    $csv | Select-Object -Skip 1 | Add-Content -Path $recordPath -Encoding utf8
} else {
    $csv | Set-Content -Path $recordPath -Encoding utf8
}

Write-Host ''
Write-Host "落盘: $OutDir"
Write-Host "来源记录: $recordPath"
