param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$release = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'release.json') -Raw | ConvertFrom-Json
if ($release.backup -notmatch '^/opt/nst/app/frontend\.backup-\d{8}-\d{6}$') { throw 'Unexpected web backup path' }
$helper = Join-Path $root '.tmp-deploy/funding-ledger-20261003/remote.cjs'
$remote = '/tmp/nst-quote-progress-rollback-20261003.sh'
node $helper --upload (Join-Path $PSScriptRoot 'remote-rollback.sh') $remote
if ($LASTEXITCODE -ne 0) { throw 'Rollback upload failed' }
$mode = if ($Apply) { '--apply' } else { '--verify' }
node $helper --sudo "bash $remote $($release.backup) $mode"
if ($LASTEXITCODE -ne 0) { throw 'Web rollback failed' }
