param([switch]$VerifyOnly)
$ErrorActionPreference='Stop'
foreach($name in @('MyOrders.tsx','CreateBuyerRFQ.tsx')){
  $source=Join-Path $PSScriptRoot $name
  $target=if($VerifyOnly){Join-Path $PSScriptRoot ("verified-"+$name)}else{Join-Path 'F:\Unstandardized_Products\NST\frontend\src\pages' $name}
  Copy-Item -LiteralPath $source -Destination $target -Force
  if((Get-FileHash $source).Hash -ne (Get-FileHash $target).Hash){throw 'Rollback hash mismatch'}
}
'Rollback source hashes verified'
# Rebuild and deploy normally after actual source rollback.
