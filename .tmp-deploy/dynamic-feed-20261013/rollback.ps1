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
 if((Sha $target) -ne $entry.after) { throw 'Hash drift: preserve later changes' }
 if($null -ne $entry.before -and (Sha (Join-Path $PSScriptRoot ('original/'+$entry.file))) -ne $entry.before) { throw 'Original hash mismatch' }
}
if(-not $Apply) { Write-Output 'LOCAL_ROLLBACK_PREFLIGHT_OK'; exit 0 }
foreach($entry in $manifest) {
 $target=Join-Path $root $entry.file
 if($null -eq $entry.before) { Remove-Item -LiteralPath $target; if(Test-Path -LiteralPath $target) { throw 'New file removal failed' } }
 else { Copy-Item -LiteralPath (Join-Path $PSScriptRoot ('original/'+$entry.file)) -Destination $target -Force; if((Sha $target) -ne $entry.before) { throw 'Rollback hash mismatch' } }
}
Write-Output 'LOCAL_ROLLBACK_VERIFIED: exact previous dirty source state restored'
