param([switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$original = Join-Path $PSScriptRoot 'MyOrders.tsx'
$page = Join-Path $root 'frontend/src/pages/MyOrders.tsx'
$originalHash = '01F211AED9B9E13C22982DBBE095B923A6D5FEB6E671F76BF5A302ECE39A87D3'
$changedHash = 'E75B947DD43C7ADE67FB72A1C3BB6493E3B97F58B196405DF1C6F59E40FD558A'
$newFiles = @(
  @{ Target='frontend/src/utils/holdingPnl.ts'; Hash='569A6085713CDFE4210159C2E0C35EEFA521BF36EACE9F667785AA74D1831831' },
  @{ Target='frontend/src/utils/holdingPnl.test.ts'; Hash='F50BF5356C199EE376373D7A974F010BDB29843AA11A2C3065367EA16AA78B98' }
)
if ((Get-FileHash -LiteralPath $original).Hash -ne $originalHash) { throw 'Backup hash mismatch' }
if ((Get-FileHash -LiteralPath $page).Hash -ne $changedHash) { throw 'Current page changed' }
Write-Output 'VERIFIED frontend/src/pages/MyOrders.tsx'
foreach ($item in $newFiles) {
  $current = Join-Path $root $item.Target
  if ((Get-FileHash -LiteralPath $current).Hash -ne $item.Hash) { throw ('Current file changed: ' + $item.Target) }
  Write-Output ('VERIFIED ' + $item.Target)
}
node (Join-Path $PSScriptRoot 'rollback-remote.js') $(if ($VerifyOnly) { '--verify-only' })
if ($LASTEXITCODE -ne 0) { throw 'Remote rollback check failed' }
if ($VerifyOnly) { exit 0 }
Copy-Item -LiteralPath $original -Destination $page -Force
if ((Get-FileHash -LiteralPath $page).Hash -ne $originalHash) { throw 'Page restore hash mismatch' }
foreach ($item in $newFiles) { Remove-Item -LiteralPath (Join-Path $root $item.Target) }
npm --prefix (Join-Path $root 'frontend') run build
if ($LASTEXITCODE -ne 0) { throw 'Restored frontend build failed' }
Write-Output 'ROLLBACK_COMPLETE'
