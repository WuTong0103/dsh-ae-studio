# Run the plugin's test suites.
#
#   pwsh scripts/check.ps1              # offline only
#   pwsh scripts/check.ps1 -Live        # + live suite (starts After Effects)
#   pwsh scripts/check.ps1 -Live -Ai 插件/dsh-ae-studio/test/fixtures/cny-1.ai   # + object split round trip (workspace-relative .ai)
#
# Workspace defaults to $env:DSH_WORKSPACE, then to the folder three levels above
# this script (<workspace>/插件/dsh-ae-studio/scripts).
param(
  [switch]$Live,
  [string]$Workspace = '',
  [string]$Ai = ''
)

$ErrorActionPreference = 'Stop'

if (-not $Workspace) { $Workspace = $env:DSH_WORKSPACE }
if (-not $Workspace) { $Workspace = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) }
Set-Location (Split-Path $PSScriptRoot -Parent)

$node = $env:DSH_NODE_EXECUTABLE
if (-not $node -or -not (Test-Path $node)) { $node = 'node' }

Write-Host "== offline suite ==" -ForegroundColor Cyan
& $node --import ./test/stubs/register.mjs test/offline.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($Live) {
  Write-Host "== live suite (starts AE) ==" -ForegroundColor Cyan
  $liveArgs = @('--import', './test/stubs/register.mjs', 'test/live-tools.mjs', $Workspace)
  if ($Ai) { $liveArgs += @('--ai', $Ai) }
  & $node @liveArgs
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  if ($Ai) {
    Write-Host "== object splitter (starts Illustrator) ==" -ForegroundColor Cyan
    & $node --import ./test/stubs/register.mjs test/split-smoke.mjs $Workspace (Join-Path $Workspace $Ai)
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }
  Write-Host "== primitives suite (time/markers/layer switches/effects/mogrt/batch) ==" -ForegroundColor Cyan
  & $node --import ./test/stubs/register.mjs test/live-extras.mjs $Workspace
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host 'OK' -ForegroundColor Green
