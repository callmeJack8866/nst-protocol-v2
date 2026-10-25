param([switch]$Apply)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$records=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json
function Hash($p){(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
foreach($record in $records){
  $target=[IO.Path]::GetFullPath((Join-Path $root $record.path))
  if(-not $target.StartsWith($root+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Rollback target left workspace'}
  if((Hash $target) -ne $record.after){throw "File changed since packaging: $($record.path)"}
  if($record.before -and (Hash (Join-Path $PSScriptRoot "original/$($record.path)")) -ne $record.before){throw 'Original hash mismatch'}
}
foreach($record in $records){
  $target=if($Apply){[IO.Path]::GetFullPath((Join-Path $root $record.path))}else{Join-Path $PSScriptRoot "rollback-rehearsal/$($record.path)"}
  New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
  if(-not $Apply){Copy-Item -LiteralPath (Join-Path $PSScriptRoot "current/$($record.path)") -Destination $target -Force}
  if($record.before){
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "original/$($record.path)") -Destination $target -Force
    if((Hash $target) -ne $record.before){throw 'Rollback hash mismatch'}
  }else{
    Remove-Item -LiteralPath $target
    if(Test-Path -LiteralPath $target){throw 'New component removal failed'}
  }
}
if($Apply){'SOURCE_ROLLBACK_OK: previous seller-margin version restored; no remote or contract changes.'}
else{'ROLLBACK_REHEARSAL_OK: 4 files; workspace and published seller-margin release unchanged.'}
