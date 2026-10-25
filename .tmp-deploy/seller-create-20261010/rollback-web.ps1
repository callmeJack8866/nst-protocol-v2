param([switch]$Apply)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$release=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'release.json') -Raw | ConvertFrom-Json
if($release.backup -notmatch '^/opt/nst/app/frontend\.backup-\d{8}-\d{6}$') { throw 'Unexpected backup' }
$helper=Join-Path $root '.tmp-deploy/funding-ledger-20261003/remote.cjs'
$remote='/tmp/nst-gas-rollback-20261010.sh'
& 'E:\nodejs\node.exe' $helper --upload (Join-Path $PSScriptRoot 'remote-rollback.sh') $remote
if($LASTEXITCODE -ne 0) { throw 'Rollback script upload failed' }
$mode=if($Apply) { '--apply' } else { '--verify' }
& 'E:\nodejs\node.exe' $helper --sudo "bash $remote $($release.backup) $mode"
if($LASTEXITCODE -ne 0) { throw 'Web rollback failed' }
