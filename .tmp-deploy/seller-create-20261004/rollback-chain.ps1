param([switch]$Apply)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$previous=$env:SELLER_RELEASE_MODE
try {
  $env:SELLER_RELEASE_MODE=if($Apply){'rollback'}else{'rollback-check'}
  Push-Location $root
  try {
    node node_modules/hardhat/internal/cli/cli.js run --no-compile (Join-Path $PSScriptRoot 'chain-release.ts') --network bscTestnet
    if($LASTEXITCODE -ne 0){throw 'Chain rollback check failed'}
  } finally { Pop-Location }
} finally {
  if($null -eq $previous){Remove-Item Env:SELLER_RELEASE_MODE -ErrorAction SilentlyContinue}else{$env:SELLER_RELEASE_MODE=$previous}
}
