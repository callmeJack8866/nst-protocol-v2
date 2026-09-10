param([switch]$VerifyOnly)
$ErrorActionPreference='Stop'
$source=Join-Path $PSScriptRoot 'MyOrders.tsx'
$target=if($VerifyOnly){Join-Path $PSScriptRoot 'verified-MyOrders.tsx'}else{'F:\Unstandardized_Products\NST\frontend\src\pages\MyOrders.tsx'}
Copy-Item -LiteralPath $source -Destination $target -Force
if((Get-FileHash $source).Hash -ne (Get-FileHash $target).Hash){throw 'Rollback hash mismatch'}
'Rollback source hashes verified'
# Rebuild and deploy normally after actual source rollback.
