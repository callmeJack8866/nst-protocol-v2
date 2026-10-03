param([switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$items = @(
  @{ Name='Header.tsx'; Target='frontend/src/components/Header.tsx'; Hash='023597048EE6E61E5C3A686E55ABD45E189FDEB75011C06F535DD88B4FA9017A' },
  @{ Name='WalletContext.tsx'; Target='frontend/src/context/WalletContext.tsx'; Hash='B0375C990C622D261977593BD6F3C654D2A317712B5D57B39A3F07FB83D11267' }
)
foreach ($item in $items) {
  $source = Join-Path $PSScriptRoot $item.Name
  if ((Get-FileHash -LiteralPath $source).Hash -ne $item.Hash) { throw 'Backup hash mismatch' }
  $target = if ($VerifyOnly) { Join-Path $PSScriptRoot ('verified-' + $item.Name) } else { Join-Path $root $item.Target }
  Copy-Item -LiteralPath $source -Destination $target -Force
  if ((Get-FileHash -LiteralPath $target).Hash -ne $item.Hash) { throw 'Restore verification failed' }
  Write-Output ('VERIFIED ' + $item.Name)
}
if (!$VerifyOnly) {
  # New helper/test may remain; restored components no longer import them.
  Write-Output 'Source restored. Rebuild and redeploy to restore the served frontend.'
}
