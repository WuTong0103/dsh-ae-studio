# AE 目录结构与交付完整性检查（交付门禁）
# 用法：pwsh scripts/check-ae-layout.ps1 [-Workspace <workspace>]
# Workspace 默认取 $env:DSH_WORKSPACE，其次取脚本上三级的目录（<workspace>/插件/dsh-ae-studio/scripts）。
# 退出码 0 = 结构完整；1 = 有越界/缺件/不自包含的交付包。
#
# 只查结构与交付完整性，不检查命名风格（命名与归类见 AE\命名规范.md，通用做法）。

param([string]$Workspace = '')

if (-not $Workspace) { $Workspace = $env:DSH_WORKSPACE }
if (-not $Workspace) { $Workspace = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) }


$ae = Join-Path $Workspace 'AE'
if (!(Test-Path $ae)) {
    Write-Host "AE not found: $ae"
    exit 1
}

$allowedRoot = @('_模板', '项目', '素材库', '归档', 'README.md', '命名规范.md')
$requiredDirs = @('01_工程', '02_素材', '03_预览', '04_成片', '05_交付', '06_脚本与文档', '07_归档')
$problems = @()

# ---- 根目录：白名单 ----
Get-ChildItem $ae -Force | ForEach-Object {
    if ($allowedRoot -notcontains $_.Name) {
        $problems += "根目录越界: AE\$($_.Name)"
    }
}

# ---- 素材库：必须有索引 ----
$library = Join-Path $ae '素材库'
if ((Test-Path $library) -and -not (Test-Path (Join-Path $library 'README.md'))) {
    $problems += '素材库缺少 README.md（目录/内容/来源/被哪些项目使用）'
}

# ---- 项目：七目录齐全 + 根干净 + 说明非空 + 交付自包含 ----
$projects = @(Get-ChildItem (Join-Path $ae '项目') -Directory -ErrorAction SilentlyContinue)
foreach ($project in $projects) {
    $prefix = "项目\$($project.Name)"
    $entries = @(Get-ChildItem $project.FullName -Force)

    foreach ($required in $requiredDirs) {
        if (-not (Test-Path (Join-Path $project.FullName $required))) {
            $problems += "缺少目录: $prefix\$required"
        }
    }

    foreach ($entry in $entries) {
        if ($entry.PSIsContainer) {
            if ($requiredDirs -notcontains $entry.Name) {
                $problems += "项目目录越界: $prefix\$($entry.Name)"
            }
        } elseif ($entry.Name -ne '00_说明.md') {
            $problems += "项目根散落文件: $prefix\$($entry.Name)"
        }
    }

    $note = Join-Path $project.FullName '00_说明.md'
    if (-not (Test-Path $note)) {
        $problems += "缺少说明: $prefix\00_说明.md"
    } elseif ((Get-Item $note).Length -lt 32) {
        $problems += "说明过短（<32 字节）: $prefix\00_说明.md"
    }

    $delivery = Join-Path $project.FullName '05_交付'
    if (Test-Path $delivery) {
        foreach ($pack in @(Get-ChildItem $delivery -Force)) {
            if (-not $pack.PSIsContainer) {
                $problems += "交付包不是目录: $prefix\05_交付\$($pack.Name)"
                continue
            }
            if (-not (Test-Path (Join-Path $pack.FullName 'manifest.json'))) {
                $problems += "交付包不自包含（缺 manifest.json）: $prefix\05_交付\$($pack.Name)"
            }
            if (-not (Test-Path (Join-Path $pack.FullName '交付说明.md'))) {
                $problems += "交付包缺 交付说明.md: $($pack.Name)"
            }
        }
    }

    # 网络音频必须有来源记录（合成 wav 不受限，只查下载来的 mp3）
    $audioRecord = Join-Path $Workspace 'AE\素材库\音频\来源记录.csv'
    $audioCsv = if (Test-Path $audioRecord) { Get-Content $audioRecord -Raw -Encoding utf8 } else { '' }
    $mp3s = @()
    $assetMp3 = Join-Path $project.FullName '02_素材'
    if (Test-Path $assetMp3) { $mp3s += @(Get-ChildItem $assetMp3 -File -Filter *.mp3 -ErrorAction SilentlyContinue) }
    $pkgRoot = Join-Path $project.FullName '05_交付'
    if (Test-Path $pkgRoot) { $mp3s += @(Get-ChildItem $pkgRoot -Recurse -File -Filter *.mp3 -ErrorAction SilentlyContinue) }
    foreach ($mp3 in $mp3s) {
        $name = [regex]::Escape($mp3.Name)
        if ($audioCsv -notmatch $name) {
            $problems += "音频缺来源记录: $($mp3.Name)（写入 素材库\音频\来源记录.csv：来源/许可/作者）"
        }
    }
}

# ---- 归档：只要求存在，不套项目规则 ----
if (-not (Test-Path (Join-Path $ae '归档'))) {
    $problems += '缺少 AE\归档（跨项目历史专用）'
}

if ($problems.Count -eq 0) {
    Write-Host "AE LAYOUT OK: root + $($projects.Count) project(s) comply"
    exit 0
}

$problems | ForEach-Object { Write-Host "LAYOUT: $_" }
Write-Host "AE LAYOUT FAILED: $($problems.Count) issue(s)."
exit 1
