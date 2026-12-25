# 从 Mixkit 音效页抓候选（无 API）。许可：Mixkit Free License（免费商用、免署名）。
#
#   pwsh scripts/fetch-sfx.ps1 -Tag gong -Count 3
#   pwsh scripts/fetch-sfx.ps1 -Tag fireworks -Count 2 -OutDir AE/素材库/音频/_候选
#
# 下载记录追加到 素材库\音频\来源记录.csv（source=mixkit）。
param(
    [Parameter(Mandatory = $true)][string]$Tag,
    [int]$Count = 3,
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
$pageUrl = "https://mixkit.co/free-sound-effects/$Tag/"

$html = (Invoke-WebRequest -Uri $pageUrl -UseBasicParsing -Headers @{ 'User-Agent' = $UserAgent } -TimeoutSec 40).Content
$urls = [regex]::Matches($html, 'https://assets\.mixkit\.co/active_storage/sfx/[0-9]+/[0-9]+-preview\.mp3') |
    ForEach-Object { $_.Value } | Select-Object -Unique | Select-Object -First $Count

if (-not $urls -or $urls.Count -eq 0) {
    Write-Host "Mixkit tag '$Tag' 下没抓到音效（页面结构可能变了）"
    exit 1
}

$rows = @()
foreach ($url in $urls) {
    $id = [regex]::Match($url, '/sfx/(\d+)/').Groups[1].Value
    $file = '音效_{0}_{1}.mp3' -f $Tag, $id
    $dest = Join-Path $OutDir $file
    try {
        Invoke-WebRequest -Uri $url -Headers @{ 'User-Agent' = $UserAgent } -OutFile $dest -TimeoutSec 60
    } catch {
        Write-Host "下载失败 $url : $($_.Exception.Message)"
        continue
    }
    $rows += [pscustomobject]@{
        id           = $id
        name         = $Tag
        license      = 'Mixkit Free'
        licenseUrl   = 'https://mixkit.co/license/'
        durationSec  = ''
        file         = $file
        author       = 'Mixkit'
        source       = 'mixkit'
        downloadedAt = (Get-Date).ToString('o')
    }
    Write-Host ("OK  {0}" -f $file)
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
