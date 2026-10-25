param([switch]$Apply, [switch]$Sandbox)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$manifest=Get-Content (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json
function Check-Hash($path, $expected) {
  $algorithm=[System.Security.Cryptography.SHA256]::Create()
  try { $hash=([BitConverter]::ToString($algorithm.ComputeHash([System.IO.File]::ReadAllBytes($path)))).Replace('-','').ToLower() }
  finally { $algorithm.Dispose() }
  if ($hash -ne $expected) { throw "File changed since release: $path" }
}
$targetRoot=$root
if ($Sandbox) { $targetRoot=Join-Path $PSScriptRoot 'patch-rehearsal' }
foreach($item in $manifest.changed) {
  Check-Hash (Join-Path $PSScriptRoot "original/$($item.backup)") $item.originalHash
  Check-Hash (Join-Path $targetRoot $item.file) $item.modifiedHash
}
foreach($item in $manifest.additions) { Check-Hash (Join-Path $targetRoot $item.file) $item.modifiedHash }
if ($Apply -or $Sandbox) {
  foreach($item in $manifest.changed) {
    $target=Join-Path $targetRoot $item.file
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "original/$($item.backup)") -Destination $target
    Check-Hash $target $item.originalHash
  }
  foreach($item in $manifest.additions) { Remove-Item -LiteralPath (Join-Path $targetRoot $item.file) }
  Write-Output 'LOCAL_ROLLBACK_VERIFIED: original dirty files restored; task additions removed; other work preserved'
} else { Write-Output 'LOCAL_ROLLBACK_PREFLIGHT_OK' }
