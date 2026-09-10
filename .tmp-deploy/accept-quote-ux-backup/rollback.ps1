param([switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$root = 'F:\Unstandardized_Products\NST'
$pairs = @(
  @('MyOrders.tsx', 'frontend/src/pages/MyOrders.tsx'),
  @('useContracts.ts', 'frontend/src/hooks/useContracts.ts')
)
foreach ($pair in $pairs) {
  $source = Join-Path $PSScriptRoot $pair[0]
  $target = if ($VerifyOnly) { Join-Path $PSScriptRoot ('verified-' + $pair[0]) } else { Join-Path $root $pair[1] }
  Copy-Item -LiteralPath $source -Destination $target -Force
  if ((Get-FileHash $source).Hash -ne (Get-FileHash $target).Hash) { throw 'Rollback hash mismatch' }
}
Write-Output 'Rollback source hashes verified'
# After a real rollback rebuild the frontend and deploy through the normal uploader.
