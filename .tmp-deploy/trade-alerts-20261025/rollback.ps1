param([string]$Workspace='F:\Unstandardized_Products\NST',[switch]$Apply)
$ErrorActionPreference='Stop'
function Sha([string]$Path) {
  $stream=[IO.File]::OpenRead($Path); $sha=[Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','').ToLower() }
  finally { $stream.Dispose(); $sha.Dispose() }
}
$root=[IO.Path]::GetFullPath($Workspace).TrimEnd('\')
$entries=(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json).manifest
foreach($entry in $entries) {
  $target=[IO.Path]::GetFullPath((Join-Path $root $entry.file))
  if(-not $target.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Path exceeds workspace' }
  if((Sha $target) -ne $entry.after) { throw 'Hash drift: preserve later edits' }
  if($null -ne $entry.before -and (Sha (Join-Path $PSScriptRoot ('original/'+$entry.file))) -ne $entry.before) { throw 'Original hash mismatch' }
}
if(-not $Apply) { Write-Output 'LOCAL_ROLLBACK_PREFLIGHT_OK no files changed'; exit 0 }
foreach($entry in $entries) {
  $target=[IO.Path]::GetFullPath((Join-Path $root $entry.file))
  if(-not $target.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Path exceeds workspace' }
  if($null -eq $entry.before) { Remove-Item -LiteralPath $target }
  else { Copy-Item -LiteralPath (Join-Path $PSScriptRoot ('original/'+$entry.file)) -Destination $target -Force }
  if($null -eq $entry.before) { if(Test-Path -LiteralPath $target) { throw 'New file removal failed' } }
  elseif((Sha $target) -ne $entry.before) { throw 'Rollback hash mismatch' }
}
Write-Output 'LOCAL_ROLLBACK_VERIFIED baseline restored; databases, env and unrelated files retained'
