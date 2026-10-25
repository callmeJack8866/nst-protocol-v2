param([switch]$Apply, [switch]$Sandbox)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$manifest=Get-Content (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json
function Check-Hash($path, $expected) {
  $algorithm=[System.Security.Cryptography.SHA256]::Create()
  try { $hash=([BitConverter]::ToString($algorithm.ComputeHash([System.IO.File]::ReadAllBytes($path)))).Replace('-','').ToLower() }
  finally { $algorithm.Dispose() }
  if ($hash -ne $expected) { throw "Hash changed: $path" }
}
$source=Join-Path $PSScriptRoot 'original/MyOrders.root.tsx'
$original=$manifest.files | Where-Object {$_.file -like '*/original/MyOrders.root.tsx'}
$modified=$manifest.files | Where-Object {$_.file -eq 'frontend/src/pages/MyOrders.tsx'}
Check-Hash $source $original.sha256
$target=Join-Path $root 'frontend/src/pages/MyOrders.tsx'
if ($Sandbox) { $target=Join-Path $PSScriptRoot 'rehearsal/frontend/src/pages/MyOrders.tsx' }
Check-Hash $target $modified.sha256
if ($Apply -or $Sandbox) {
  Copy-Item -LiteralPath $source -Destination $target
  Check-Hash $target $original.sha256
  if ($Apply -and -not $Sandbox) {
    $test=$manifest.files | Where-Object {$_.file -eq 'test/option-buyer-margin.test.cjs'}
    $testPath=Join-Path $root $test.file
    Check-Hash $testPath $test.sha256
    Remove-Item -LiteralPath $testPath
  }
  Write-Output 'LOCAL_ROLLBACK_VERIFIED: restored original dirty source without resetting other work'
} else { Write-Output 'LOCAL_ROLLBACK_PREFLIGHT_OK' }
