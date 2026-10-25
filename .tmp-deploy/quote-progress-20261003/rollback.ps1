param([switch]$Sandbox, [switch]$Apply)
$ErrorActionPreference = 'Stop'
$base = $PSScriptRoot
$workspace = (Resolve-Path (Join-Path $base '../..')).Path
$manifest = Get-Content -LiteralPath (Join-Path $base 'files.json') -Raw | ConvertFrom-Json
$targetRoot = $workspace
if ($Sandbox) {
  $targetRoot = Join-Path $base 'rollback-rehearsal'
  New-Item -ItemType Directory -Force -Path $targetRoot | Out-Null
  foreach($entry in $manifest) {
    $dest = Join-Path $targetRoot $entry.path
    New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
    Copy-Item -LiteralPath (Join-Path $workspace $entry.path) -Destination $dest
  }
}
foreach($entry in $manifest) {
  $dest = [IO.Path]::GetFullPath((Join-Path $targetRoot $entry.path))
  if (!$dest.StartsWith($targetRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Target leaves workspace' }
  $current = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($current -ne $entry.modified) { throw "Changed since verification: $($entry.path)" }
  if ($Sandbox -or $Apply) {
    if ($entry.original) {
      Copy-Item -LiteralPath (Join-Path $base ('original/' + $entry.path)) -Destination $dest
      if ((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant() -ne $entry.original) { throw 'Original hash mismatch' }
    } else { Remove-Item -LiteralPath $dest }
  }
}
if ($Sandbox) { 'ROLLBACK_REHEARSAL_OK: prior dirty files restored; only new task files removed in isolated copy' }
elseif ($Apply) { 'LOCAL_ROLLBACK_OK' }
else { 'ROLLBACK_PREFLIGHT_OK: use -Apply to restore only this change; -Sandbox rehearses without changing workspace' }
