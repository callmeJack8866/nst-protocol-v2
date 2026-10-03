param([switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$items = @(
  @{ Name='MyOrders.tsx'; Target='frontend/src/pages/MyOrders.tsx'; Hash='9E523B06A39D87764B84F8F8EC339CB9E080A645CCD84A6B1DF7AC78816A8367' },
  @{ Name='feedResultProcessor.ts'; Target='scripts/keeper/feedResultProcessor.ts'; Hash='977C786784732F37A0CD1CDB05C5A9095C405E6EDCEB0BEE42BB8D36EED7E449' },
  @{ Name='marginKeeper.ts'; Target='scripts/keeper/marginKeeper.ts'; Hash='E64B82FDE6CF085F6B961848F5D2C2723593083EE4B7FAFBB0FB75EAA6AD8546' },
  @{ Name='marginKeeper.test.ts'; Target='scripts/keeper/marginKeeper.test.ts'; Hash='9F5992484079F4876825FA1AC05CD58AF9334955DB0716FD5A035B91E7D5DDAE' },
  @{ Name='utils.ts'; Target='scripts/keeper/utils.ts'; Hash='5960207A30409F766F3F1BFABD18C9DAEE4DC2F9EBC8195432B5A065DF600A7A' },
  @{ Name='frontend.env.production'; Target='frontend/.env.production'; Hash='752DCF9CE1A477F1A04FE8808684BA5DBB2B2C3104D16DC504710B0EC4FD715D' },
  @{ Name='frontend.env'; Target='frontend/.env'; Hash='53E7D659932EA202984617D8D045501EF0E04FEC5558B3DFB0A4AF8D373AA282' },
  @{ Name='root.env'; Target='.env'; Hash='FB8CD816DDD0CAB3BCA59A1F648CB6BFDA0271070C796626B1DA1FD24299626B' },
  @{ Name='deployed-addresses.json'; Target='deployed-addresses.bscTestnet.uups.json'; Hash='EBC9A4A89FF4F0801E1156D5FDEFCD6828578E4E0B7D5545B34DE7822B8D4BBB' }
)
foreach ($item in $items) {
  $source = Join-Path $PSScriptRoot $item.Name
  if ((Get-FileHash -LiteralPath $source).Hash -ne $item.Hash) { throw ('Backup hash mismatch: ' + $item.Name) }
  $destination = if ($VerifyOnly) { Join-Path $PSScriptRoot ('verified-' + $item.Name) } else { Join-Path $root $item.Target }
  if ($VerifyOnly) {
    Copy-Item -LiteralPath $source -Destination $destination -Force
    if ((Get-FileHash -LiteralPath $destination).Hash -ne $item.Hash) { throw ('Verify copy mismatch: ' + $item.Name) }
  }
  Write-Output ('VERIFIED ' + $item.Name)
}
if ($VerifyOnly) {
  node (Join-Path $PSScriptRoot 'rollback-remote.js') --verify-only
  if ($LASTEXITCODE -ne 0) { throw 'Remote rollback readiness failed' }
  node (Join-Path $PSScriptRoot 'rollback-chain.js') --verify-only
  if ($LASTEXITCODE -ne 0) { throw 'Chain rollback readiness failed' }
  exit 0
}
node (Join-Path $PSScriptRoot 'rollback-remote.js')
if ($LASTEXITCODE -ne 0) { throw 'Remote rollback failed' }
node (Join-Path $PSScriptRoot 'rollback-chain.js')
if ($LASTEXITCODE -ne 0) { throw 'Chain rollback failed' }
foreach ($item in $items) {
  $source = Join-Path $PSScriptRoot $item.Name
  $destination = Join-Path $root $item.Target
  Copy-Item -LiteralPath $source -Destination $destination -Force
  if ((Get-FileHash -LiteralPath $destination).Hash -ne $item.Hash) { throw ('Restore hash mismatch: ' + $item.Name) }
}
npm --prefix (Join-Path $root 'frontend') run build
if ($LASTEXITCODE -ne 0) { throw 'Restored frontend build failed' }
Write-Output 'ROLLBACK_COMPLETE'
