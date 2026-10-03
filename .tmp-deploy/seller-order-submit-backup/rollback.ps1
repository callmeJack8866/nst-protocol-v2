param([switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$source = Join-Path $PSScriptRoot 'useContracts.ts'
$expected = 'D38EB12A9A7E2358D9095F570631CA0A5E58A6700AB855D2E2CE4D7F25EAA60D'
if ((Get-FileHash -LiteralPath $source).Hash -ne $expected) { throw 'Backup hash mismatch' }
$target = if ($VerifyOnly) { Join-Path $PSScriptRoot 'verified-useContracts.ts' } else { Join-Path $root 'frontend/src/hooks/useContracts.ts' }
Copy-Item -LiteralPath $source -Destination $target -Force
if ((Get-FileHash -LiteralPath $target).Hash -ne $expected) { throw 'Restore hash mismatch' }
Write-Output ('VERIFIED ' + $target)
if (!$VerifyOnly) { Write-Output 'Restore source verified. Rebuild and redeploy the frontend to roll back online behavior.' }
