param([switch]$Apply)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$files = @(
  'contracts/feed/FeedProtocol.sol',
  'contracts/feed/VolumeBasedFeed.sol',
  'frontend/src/hooks/useContracts.ts',
  'frontend/src/hooks/useFeedAndPoints.ts',
  'frontend/src/pages/MyOrders.tsx',
  'frontend/src/pages/BuyerHall.tsx',
  'frontend/src/pages/OrderDetail.tsx',
  'frontend/src/pages/SubmitQuotePage.tsx',
  'frontend/src/utils/holdingPnl.ts',
  'frontend/src/utils/holdingPnl.test.ts',
  'test/FeedProtocol.test.ts',
  'test/VolumeBasedFeed.test.ts'
)

foreach ($file in $files) {
  $live = Join-Path $root $file
  $snapshot = Join-Path (Join-Path $PSScriptRoot 'current') $file
  $original = Join-Path (Join-Path $PSScriptRoot 'original') $file
  if (!(Test-Path -LiteralPath $original) -or !(Test-Path -LiteralPath $snapshot) -or !(Test-Path -LiteralPath $live)) {
    throw "Rollback file is missing: $file"
  }
  if ((Get-FileHash -LiteralPath $live -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $snapshot -Algorithm SHA256).Hash) {
    throw "File changed since this release; inspect before rollback: $file"
  }
}
Write-Output "LOCAL_ROLLBACK_$($(if ($Apply) {'READY'} else {'DRY_RUN_OK'})) files=$($files.Count)"

Push-Location $root
try {
  $env:HARDHAT_NETWORK = 'bscTestnet'
  if ($Apply) {
    node -r ts-node/register (Join-Path $PSScriptRoot 'rollback-chain.js') --apply
    if ($LASTEXITCODE -ne 0) { throw 'Chain rollback failed' }
    node (Join-Path $PSScriptRoot 'rollback-frontend.js') --apply
    if ($LASTEXITCODE -ne 0) { throw 'Frontend rollback failed' }
    foreach ($file in $files) {
      Copy-Item -LiteralPath (Join-Path (Join-Path $PSScriptRoot 'original') $file) -Destination (Join-Path $root $file)
    }
    Write-Output 'LOCAL_ROLLBACK_APPLIED'
  } else {
    node -r ts-node/register (Join-Path $PSScriptRoot 'rollback-chain.js')
    if ($LASTEXITCODE -ne 0) { throw 'Chain rollback dry run failed' }
    node (Join-Path $PSScriptRoot 'rollback-frontend.js')
    if ($LASTEXITCODE -ne 0) { throw 'Frontend rollback dry run failed' }
  }
} finally {
  Pop-Location
}
