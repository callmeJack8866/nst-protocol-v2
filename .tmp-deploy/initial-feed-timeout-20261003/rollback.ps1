param([switch]$Apply)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$records=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json
function Hash($p){(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
foreach($record in $records){
  $target=[IO.Path]::GetFullPath((Join-Path $root $record.path))
  if(-not $target.StartsWith($root+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Rollback target left workspace'}
  if((Hash $target) -ne $record.after){throw "File changed after packaging: $($record.path)"}
  if($record.before -and (Hash (Join-Path $PSScriptRoot "original/$($record.path)")) -ne $record.before){throw 'Original hash mismatch'}
}
foreach($record in $records){
  $target=if($Apply){[IO.Path]::GetFullPath((Join-Path $root $record.path))}else{Join-Path $PSScriptRoot "rollback-rehearsal/$($record.path)"}
  $full=[IO.Path]::GetFullPath($target)
  $allowed=if($Apply){$root}else{[IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'rollback-rehearsal'))}
  if(-not $full.StartsWith($allowed+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Rollback target left intended directory'}
  New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
  if(-not $Apply){Copy-Item -LiteralPath (Join-Path $PSScriptRoot "current/$($record.path)") -Destination $target -Force}
  if($record.before){
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "original/$($record.path)") -Destination $target -Force
    if((Hash $target) -ne $record.before){throw 'Rollback hash mismatch'}
  }else{
    Remove-Item -LiteralPath $full
    if(Test-Path -LiteralPath $full){throw 'New file removal failed'}
  }
}
if($Apply){'SOURCE_ROLLBACK_OK: prior margin and funding changes retained. Recompile before using generated contract artifacts. No chain/server changes.'}
else{"ROLLBACK_REHEARSAL_OK: $($records.Count) source files restored in isolated copy; workspace, chain and server unchanged."}
