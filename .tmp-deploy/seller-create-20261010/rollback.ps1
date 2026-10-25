param([string]$Workspace='F:\Unstandardized_Products\NST',[switch]$Apply)
$ErrorActionPreference='Stop'
function Sha([string]$Path) {
  $stream=[IO.File]::OpenRead($Path); $sha=[Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','').ToLower() }
  finally { $stream.Dispose(); $sha.Dispose() }
}
$root=[IO.Path]::GetFullPath($Workspace).TrimEnd('\')
$manifest=(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json).manifest
foreach($entry in $manifest) {
  $target=[IO.Path]::GetFullPath((Join-Path $root $entry.file))
  if(-not $target.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Path exceeds workspace' }
  $original=if($entry.original) { $entry.original } else { 'original/'+$entry.file }
  if((Sha $target) -ne $entry.after -or (Sha (Join-Path $PSScriptRoot $original)) -ne $entry.before) { throw 'Hash drift: preserve later changes' }
}
if(-not $Apply) { Write-Output 'LOCAL_ROLLBACK_PREFLIGHT_OK'; exit 0 }
foreach($entry in $manifest) {
  $original=if($entry.original) { $entry.original } else { 'original/'+$entry.file }
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $original) -Destination (Join-Path $root $entry.file) -Force
  if((Sha (Join-Path $root $entry.file)) -ne $entry.before) { throw 'Rollback hash mismatch' }
}
Write-Output 'LOCAL_ROLLBACK_VERIFIED: previous dirty source state restored; no live changes'
