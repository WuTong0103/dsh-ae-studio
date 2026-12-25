# Back up the DSH desktop profile before an upgrade / plugin install.
#
#   pwsh -File scripts/backup-profile.ps1 [-Keep 20] [-Workspace <workspace>]
#
# Workspace defaults to $env:DSH_WORKSPACE, then to the folder three levels above
# this script (<workspace>/插件/dsh-ae-studio/scripts).
#
# Copies package.json and cordis.patch.yml (the two files a plugin manager or
# an upgrade rewrites) into <workspace>/归档/profile-<yyyyMMdd-HHmmss>/.
# These are the files whose loss orphans a linked plugin like dsh-ae-studio.
param(
  [int]$Keep = 20,
  [string]$Workspace = ''
)

$ErrorActionPreference = 'Stop'

if (-not $Workspace) { $Workspace = $env:DSH_WORKSPACE }
if (-not $Workspace) { $Workspace = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) }

$profileDir = $env:DSH_PROFILE_DIR
if (-not $profileDir) {
  throw 'DSH_PROFILE_DIR is not set: run this from a DSH shell, or pass -ProfileDir.'
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$root = Join-Path $Workspace '归档\profile快照'
$target = Join-Path $root "profile-$stamp"
New-Item -ItemType Directory -Force -Path $target | Out-Null

$copied = @()
foreach ($name in @('package.json', 'cordis.patch.yml', 'pnpm-lock.yaml')) {
  $source = Join-Path $profileDir $name
  if (Test-Path $source) {
    Copy-Item $source $target -Force
    $copied += $name
  }
}

$copied | ForEach-Object { "copied $_" }
"-> $target"

# Prune old snapshots, keeping the newest $Keep.
$all = Get-ChildItem $root -Directory -Filter 'profile-*' |
  Sort-Object Name -Descending
$all | Select-Object -Skip $Keep | ForEach-Object {
  Remove-Item $_.FullName -Recurse -Force
  "pruned $($_.Name)"
}
