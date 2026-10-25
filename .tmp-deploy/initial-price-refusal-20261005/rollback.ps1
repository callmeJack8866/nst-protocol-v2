param([string]$Workspace = 'F:\Unstandardized_Products\NST', [switch]$Apply)
$ErrorActionPreference = 'Stop'
function Get-Sha256([string]$Path) {
    $stream = [IO.File]::OpenRead($Path)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLower() }
    finally { $stream.Dispose(); $sha.Dispose() }
}
$root = [IO.Path]::GetFullPath($Workspace).TrimEnd('\')
$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json
foreach ($entry in $manifest) {
    $target = [IO.Path]::GetFullPath((Join-Path $root $entry.file))
    if (-not $target.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Rollback path exceeds workspace' }
    if (-not (Test-Path -LiteralPath $target)) { throw "Missing modified file: $($entry.file)" }
    if ((Get-Sha256 $target) -ne $entry.after) { throw "Later changes preserved; rollback stopped: $($entry.file)" }
    if ($null -ne $entry.before) {
        $source = Join-Path $PSScriptRoot ('original/' + $entry.file)
        if ((Get-Sha256 $source) -ne $entry.before) { throw 'Original backup hash mismatch' }
    }
}
if (-not $Apply) { Write-Output 'ROLLBACK_PREFLIGHT_OK: no workspace or chain changes'; exit 0 }
foreach ($entry in $manifest) {
    $target = Join-Path $root $entry.file
    if ($null -eq $entry.before) { Remove-Item -LiteralPath $target }
    else { Copy-Item -LiteralPath (Join-Path $PSScriptRoot ('original/' + $entry.file)) -Destination $target -Force }
}
foreach ($entry in $manifest) {
    $target = Join-Path $root $entry.file
    if ($null -eq $entry.before) {
        if (Test-Path -LiteralPath $target) { throw 'New file rollback failed' }
    } elseif ((Get-Sha256 $target) -ne $entry.before) { throw 'Rollback verification failed' }
}
Write-Output 'ROLLBACK_VERIFIED: task baseline restored; earlier dirty changes preserved; no chain changes'
