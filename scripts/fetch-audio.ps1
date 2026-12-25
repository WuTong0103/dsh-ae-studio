# 从 Freesound 按关键词搜音频，按许可证/时长过滤，下载 preview MP3 并记录来源。
#
#   pwsh scripts/fetch-audio.ps1 -Query "gong" -Kind 音效 -Count 3 -License cc0
#   pwsh scripts/fetch-audio.ps1 -Query "chinese new year" -Kind 音乐 -Count 2 -MaxDuration 200
#
# Token 读取顺序：-Token → $env:FREESOUND_TOKEN → $TokenFile。
# 只在 CC0 / CC-BY 之间选；cc-by 必须保住署名（记录在本脚本写出的 CSV 里）。
param(
    [Parameter(Mandatory = $true)][string]$Query,
    [ValidateSet('cc0', 'cc-by', 'any')][string]$License = 'cc0',
    [ValidateSet('音效', '音乐')][string]$Kind = '音效',
    [int]$Count = 3,
    [double]$MinDuration = 0,
    [double]$MaxDuration = 120,
    [string]$OutDir = '',
    [string]$TokenFile = "$env:USERPROFILE\.dsh-ae\freesound.token",
    [string]$Token = ''
)

$ErrorActionPreference = 'Stop'

if (-not $OutDir) {
    $ws = $env:DSH_WORKSPACE
    if (-not $ws) { $ws = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) }
    $OutDir = Join-Path $ws 'AE\素材库\音频\_候选'
}

$token = $Token
if (-not $token) { $token = $env:FREESOUND_TOKEN }
if (-not $token -and (Test-Path $TokenFile)) { $token = (Get-Content $TokenFile -Raw).Trim() }
if (-not $token) {
    throw "找不到 Freesound token：设置环境变量 FREESOUND_TOKEN，或写入 $TokenFile"
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$recordPath = Join-Path (Split-Path $OutDir -Parent) '来源记录.csv'

$pageSize = [Math]::Min(150, [Math]::Max($Count * 5, 15))
$fields = 'id,name,license,duration,previews,tags,username'
$url = 'https://freesound.org/apiv2/search/text/?query=' + [uri]::EscapeDataString($Query) +
    '&fields=' + $fields + '&page_size=' + $pageSize + '&token=' + $token

$headers = @{ 'User-Agent' = 'DSH-AE-Studio/1.0' }
$response = Invoke-RestMethod -Uri $url -Headers $headers -TimeoutSec 40

function Test-License($licenseUrl) {
    $l = [string]$licenseUrl
    if ($License -eq 'cc0') { return $l -match 'publicdomain/zero' }
    if ($License -eq 'cc-by') { return ($l -match '/licenses/by/') -and ($l -notmatch 'nc') }
    # any：只放行 CC0 与 CC-BY，NC 一律不要
    return ($l -match 'publicdomain/zero|/licenses/by/') -and ($l -notmatch 'nc')
}

function Get-SafeName($text) {
    $name = [string]$text
    $name = $name -replace '[^0-9A-Za-z\u4e00-\u9fff]+', '_'
    $name = $name -replace '_+', '_'
    $name = $name.Trim('_', ' ')
    if ($name.Length -gt 40) { $name = $name.Substring(0, 40) }
    if ($name -eq '') { $name = 'sound' }
    return $name
}

$picked = @($response.results | Where-Object {
        $_.duration -ge $MinDuration -and $_.duration -le $MaxDuration -and (Test-License $_.license)
    } | Select-Object -First $Count)

if ($picked.Count -eq 0) {
    Write-Host "没有符合条件的音频（query=$Query license=$License ${MinDuration}-${MaxDuration}s）"
    exit 1
}

$rows = @()
foreach ($item in $picked) {
    $preview = $item.previews.'preview-hq-mp3'
    if (-not $preview) { $preview = $item.previews.'preview-lq-mp3' }
    if (-not $preview) { continue }
    $file = '{0}_{1}_{2}.mp3' -f $Kind, (Get-SafeName $item.name), $item.id
    $dest = Join-Path $OutDir $file
    try {
        Invoke-WebRequest -Uri $preview -Headers $headers -OutFile $dest -TimeoutSec 90
    } catch {
        Write-Host "下载失败 $($item.id): $($_.Exception.Message)"
        continue
    }
    $licenseShort = if ([string]$item.license -match 'publicdomain/zero') { 'CC0' } else { 'CC-BY' }
    $rows += [pscustomobject]@{
        id          = $item.id
        name        = $item.name
        license     = $licenseShort
        licenseUrl  = $item.license
        durationSec = [math]::Round($item.duration, 1)
        file        = $file
        author      = $item.username
    }
    Write-Host ("OK  {0}  {1}s  [{2}]  {3}" -f $file, [math]::Round($item.duration, 1), $licenseShort, $item.name)
}

if ($rows.Count -eq 0) { Write-Host '一个都没下载成功'; exit 1 }

$csv = $rows | ConvertTo-Csv -NoTypeInformation
if (Test-Path $recordPath) {
    $csv | Select-Object -Skip 1 | Add-Content -Path $recordPath -Encoding utf8
} else {
    $csv | Set-Content -Path $recordPath -Encoding utf8
}

Write-Host ""
Write-Host "落盘: $OutDir"
Write-Host "来源记录: $recordPath"
