param([switch]$Apply)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$file = 'frontend/src/pages/MyOrders.tsx'
$live = Join-Path $root $file
$original = Join-Path (Join-Path $PSScriptRoot 'original') $file
$snapshot = Join-Path (Join-Path $PSScriptRoot 'current') $file

foreach ($path in @($live, $original, $snapshot)) {
  if (!(Test-Path -LiteralPath $path)) { throw "Missing rollback file: $path" }
}
if ((Get-FileHash -LiteralPath $live -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $snapshot -Algorithm SHA256).Hash) {
  throw 'MyOrders.tsx changed since this release; inspect before rollback.'
}

Push-Location $root
try {
  if ($Apply) {
    node (Join-Path $PSScriptRoot 'rollback-frontend.js') --apply
    if ($LASTEXITCODE -ne 0) { throw 'Frontend rollback failed.' }
    Copy-Item -LiteralPath $original -Destination $live
    Write-Output 'LOCAL_ROLLBACK_APPLIED'
  } else {
    Write-Output 'LOCAL_ROLLBACK_DRY_RUN_OK files=1'
    node (Join-Path $PSScriptRoot 'rollback-frontend.js')
    if ($LASTEXITCODE -ne 0) { throw 'Frontend rollback dry run failed.' }
  }
} finally {
  Pop-Location
}
