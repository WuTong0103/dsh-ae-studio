# Off-machine-proof archive of the plugin source.
#
#   pwsh -File scripts/archive.ps1 [-Workspace <workspace>] [-Keep 20] [-Mirror <bare-repo>]
#
# Workspace defaults to $env:DSH_WORKSPACE, then to the folder three levels above
# this script (<workspace>/插件/dsh-ae-studio/scripts). Mirror defaults to
# $env:DSH_ARCHIVE_MIRROR; pass -Mirror '' to skip the mirror step.
#
# Why this exists: on 2026-12-06 the plugin directory vanished during a DSH
# upgrade and had to be rebuilt from a session replay (see PROVENANCE.md). A
# git repository on the same disk would not have helped, so this script writes
# a self-contained git bundle PLUS a zip of the working tree into
# <workspace>/归档/AE插件归档/, which can live on a NAS, a second disk or a
# USB stick.
#
# A bundle is a single-file clone: `git clone dsh-ae-studio-<stamp>.bundle`
# restores every commit and branch. The zip restores the working tree as-is.
param(
  [string]$Workspace = '',
  [string]$PluginDir = '',
  [int]$Keep = 20,
  [string]$Mirror = ''
)

$ErrorActionPreference = 'Stop'

if (-not $Workspace) { $Workspace = $env:DSH_WORKSPACE }
if (-not $Workspace) { $Workspace = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) }
if (-not $Mirror) { $Mirror = $env:DSH_ARCHIVE_MIRROR }

if (-not $PluginDir) {
  $PluginDir = Split-Path -Parent $PSScriptRoot
}
if (-not (Test-Path (Join-Path $PluginDir 'package.json'))) {
  throw "not a dsh-ae-studio checkout: $PluginDir"
}
if (-not (Test-Path (Join-Path $PluginDir '.git'))) {
  throw "no git repository in $PluginDir (the bundle needs one commit)"
}

$version = (Get-Content (Join-Path $PluginDir 'package.json') -Raw | ConvertFrom-Json).version
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$root = Join-Path $Workspace '归档\AE插件归档'
New-Item -ItemType Directory -Force -Path $root | Out-Null

$bundle = Join-Path $root "dsh-ae-studio-$version-$stamp.bundle"
$zip = Join-Path $root "dsh-ae-studio-$version-$stamp.zip"

# 1. Every commit, branch and tag in one file.
$head = (git -C $PluginDir rev-parse --abbrev-ref HEAD).Trim()
git -C $PluginDir bundle create $bundle --all
if ($LASTEXITCODE -ne 0) { throw 'git bundle create failed' }

# 2. The working tree (uncommitted edits included), minus generated leftovers.
$staging = Join-Path $env:TEMP "dsh-ae-archive-$stamp"
if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
New-Item -ItemType Directory -Force -Path $staging | Out-Null
$exclude = @('.git', 'node_modules', '.venv', '.local-backup', '.dsh-market')
Get-ChildItem $PluginDir -Force | Where-Object { $exclude -notcontains $_.Name } |
  ForEach-Object { Copy-Item $_.FullName -Destination $staging -Recurse -Force }
Compress-Archive -Path (Join-Path $staging '*') -DestinationPath $zip -CompressionLevel Optimal
Remove-Item $staging -Recurse -Force

$bundleSize = [math]::Round((Get-Item $bundle).Length / 1KB, 1)
$zipSize = [math]::Round((Get-Item $zip).Length / 1KB, 1)
$commits = (git -C $PluginDir rev-list --count HEAD).Trim()
"archived dsh-ae-studio $version (branch $head, $commits commits)"
"  bundle $bundleSize KB -> $bundle"
"  zip    $zipSize KB -> $zip"

# 3. Keep the newest $Keep pairs; -Keep 0 keeps everything.
if ($Keep -gt 0) {
  Get-ChildItem $root -File | Where-Object { $_.Name -match '^dsh-ae-studio-.*\.(bundle|zip)$' } |
    Sort-Object LastWriteTime -Descending |
    Select-Object -Skip ($Keep * 2) |
    ForEach-Object {
      Remove-Item $_.FullName -Force
      "pruned $($_.Name)"
    }
}

# 4. Mirror to a second disk as a real git remote: the folder can disappear,
#    the other volume usually does not. Pass -Mirror '' to skip.
if ($Mirror -and (Test-Path (Split-Path $Mirror -Qualifier))) {
  $mirrorParent = Split-Path $Mirror -Parent
  if ($mirrorParent -and -not (Test-Path $mirrorParent)) {
    New-Item -ItemType Directory -Force -Path $mirrorParent | Out-Null
    "created $mirrorParent"
  }
  if (-not (Test-Path $Mirror)) {
    git init --bare $Mirror | Out-Null
    "created bare mirror $Mirror"
  }
  # A fresh bare repo defaults to master; keep its HEAD on the branch we push
  # (also repairs a mirror created before this line existed).
  $branch = (git -C $PluginDir rev-parse --abbrev-ref HEAD).Trim()
  git -C $Mirror symbolic-ref HEAD "refs/heads/$branch"
  $remotes = @(git -C $PluginDir remote)
  if ($remotes -notcontains 'mirror') {
    git -C $PluginDir remote add mirror $Mirror
    "added remote 'mirror' -> $Mirror"
  }
  # --mirror pushes every ref (branches + tags) in one go; --all --tags is invalid
  git -C $PluginDir push --mirror mirror 2>&1 | Select-Object -Last 3
  if ($LASTEXITCODE -ne 0) { throw "git push to $Mirror failed" }
  "mirrored to $Mirror"
}
