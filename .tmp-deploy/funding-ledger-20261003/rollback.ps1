param([string]$TargetRoot, [switch]$Server, [switch]$VerifyOnly)
$ErrorActionPreference='Stop'
if($Server){
  $mode=if($VerifyOnly){'--verify'}else{'--restore'}
  & node (Join-Path $PSScriptRoot 'remote.cjs') --sudo "bash /tmp/nst-funding-rollback-20261003.sh $mode"
  if($LASTEXITCODE -ne 0){throw 'Server rollback check failed'}
  exit 0
}
if(-not $TargetRoot){throw 'Specify an isolated artifact TargetRoot or use -Server'}
$root=[IO.Path]::GetFullPath($TargetRoot).TrimEnd('\','/')
$records=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json
foreach($record in $records){
  $target=[IO.Path]::GetFullPath((Join-Path $root $record.path))
  if(-not $target.StartsWith($root+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Rollback path escaped target'}
  if(-not(Test-Path -LiteralPath $target)-or (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant() -ne $record.after){throw "Modified hash mismatch: $($record.path)"}
}
if($VerifyOnly){Write-Output 'LOCAL_ROLLBACK_PREFLIGHT_OK';exit 0}
foreach($record in $records){
  $target=Join-Path $root $record.path
  if($record.before){
    $original=Join-Path $PSScriptRoot ('original/'+$record.path)
    if((Get-FileHash -LiteralPath $original -Algorithm SHA256).Hash.ToLowerInvariant() -ne $record.before){throw 'Original hash mismatch'}
    Copy-Item -LiteralPath $original -Destination $target
    if((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant() -ne $record.before){throw 'Restored hash mismatch'}
  }else{Remove-Item -LiteralPath $target; if(Test-Path -LiteralPath $target){throw 'New artifact was not removed'}}
}
Write-Output "ROLLBACK_REPLAY_OK: $($records.Count) roles restored; original hashes verified"
