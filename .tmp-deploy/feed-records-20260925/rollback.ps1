param([switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$items = @(
  @{ Name='useFeedAndPoints.ts'; Target='frontend/src/hooks/useFeedAndPoints.ts'; Before='FBBAB4E8884C96FBEF075D0DE4B1AA0597BE0EAF45211B3A4027CB61FA6A7DC0'; After='E037093891C06AEE9594FDA6AF7BAD690444ACE615644988666102D43760AA0A' },
  @{ Name='MyOrders.tsx'; Target='frontend/src/pages/MyOrders.tsx'; Before='2520021712C79C6A085E7B0EBE82A12F15829FB8FDD1C80556BFC40B17C7CC88'; After='01F211AED9B9E13C22982DBBE095B923A6D5FEB6E671F76BF5A302ECE39A87D3' }
)
$newFiles = @(
  @{ Target='frontend/src/utils/feedRequest.ts'; Hash='A29871B1DF426EFE171EAD77F191ACF16124674103CAFBD0DF529ACD48C864CB' },
  @{ Target='frontend/src/utils/feedRequest.test.ts'; Hash='E0CB0CDBEED6E90D26B6108F81B0E0094766222FC904ECD1F04330A763DB5D38' }
)
foreach ($item in $items) {
  $original = Join-Path $PSScriptRoot $item.Name
  $current = Join-Path $root $item.Target
  if ((Get-FileHash -LiteralPath $original).Hash -ne $item.Before) { throw ('Backup hash mismatch: ' + $item.Name) }
  if ((Get-FileHash -LiteralPath $current).Hash -ne $item.After) { throw ('Current file changed: ' + $item.Target) }
  Write-Output ('VERIFIED ' + $item.Target)
}
foreach ($item in $newFiles) {
  $current = Join-Path $root $item.Target
  if ((Get-FileHash -LiteralPath $current).Hash -ne $item.Hash) { throw ('Current file changed: ' + $item.Target) }
  Write-Output ('VERIFIED ' + $item.Target)
}
node (Join-Path $PSScriptRoot 'rollback-remote.js') $(if ($VerifyOnly) { '--verify-only' })
if ($LASTEXITCODE -ne 0) { throw 'Remote rollback check failed' }
if ($VerifyOnly) { exit 0 }
foreach ($item in $items) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $item.Name) -Destination (Join-Path $root $item.Target) -Force
  if ((Get-FileHash -LiteralPath (Join-Path $root $item.Target)).Hash -ne $item.Before) { throw ('Restore hash mismatch: ' + $item.Name) }
}
foreach ($item in $newFiles) { Remove-Item -LiteralPath (Join-Path $root $item.Target) }
npm --prefix (Join-Path $root 'frontend') run build
if ($LASTEXITCODE -ne 0) { throw 'Restored frontend build failed' }
Write-Output 'ROLLBACK_COMPLETE'
