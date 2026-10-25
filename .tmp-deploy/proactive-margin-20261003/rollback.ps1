param([switch]$Apply, [switch]$CheckOnline)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$records = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json
function Hash($path) { (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() }
foreach ($record in $records) {
  $target = [IO.Path]::GetFullPath((Join-Path $root $record.path))
  if (-not $target.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Rollback path left workspace' }
  if ((Hash $target) -ne $record.after) { throw "File changed since release: $($record.path)" }
  if ($record.before -and (Hash (Join-Path $PSScriptRoot "original/$($record.path)")) -ne $record.before) { throw "Original hash mismatch: $($record.path)" }
}
$rehearsal = Join-Path $PSScriptRoot 'rollback-rehearsal'
foreach ($record in $records) {
  $copy = Join-Path $rehearsal $record.path
  New-Item -ItemType Directory -Path (Split-Path $copy) -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot "current/$($record.path)") -Destination $copy -Force
  if ($record.before) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "original/$($record.path)") -Destination $copy -Force
    if ((Hash $copy) -ne $record.before) { throw 'Rollback rehearsal hash mismatch' }
  } else {
    Remove-Item -LiteralPath $copy
    if (Test-Path -LiteralPath $copy) { throw 'New-file rollback rehearsal failed' }
  }
}
"SOURCE_ROLLBACK_REHEARSAL_OK: $($records.Count) files; .specstory and upgrade manifest preserved."
if ($CheckOnline -or $Apply) {
  Push-Location $root
  try {
    $env:MARGIN_RELEASE_MODE = 'rollback-check'
    npx.cmd hardhat run --no-compile (Join-Path $PSScriptRoot 'chain-release.ts') --network bscTestnet
    if ($LASTEXITCODE) { throw 'Contract rollback simulation failed' }
    node (Join-Path $PSScriptRoot 'remote-rollback.js')
    if ($LASTEXITCODE) { throw 'Web rollback preflight failed' }
    if ($Apply) {
      $env:MARGIN_RELEASE_MODE = 'rollback'
      npx.cmd hardhat run --no-compile (Join-Path $PSScriptRoot 'chain-release.ts') --network bscTestnet
      if ($LASTEXITCODE) { throw 'Contract rollback failed; source preserved' }
      node (Join-Path $PSScriptRoot 'remote-rollback.js') --apply
      if ($LASTEXITCODE) { throw 'Web rollback failed; source preserved' }
    }
  } finally { Remove-Item Env:MARGIN_RELEASE_MODE -ErrorAction SilentlyContinue; Pop-Location }
}
if ($Apply) {
  foreach ($record in $records) {
    $target = [IO.Path]::GetFullPath((Join-Path $root $record.path))
    if ($record.before) {
      Copy-Item -LiteralPath (Join-Path $PSScriptRoot "original/$($record.path)") -Destination $target -Force
      if ((Hash $target) -ne $record.before) { throw 'Source rollback verification failed' }
    } else { Remove-Item -LiteralPath $target }
  }
  'RELEASE_ROLLBACK_OK'
} else { 'VERIFY_ONLY: live release unchanged; use -Apply for actual rollback.' }
