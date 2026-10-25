$ErrorActionPreference='Stop'
$root=$PSScriptRoot
$feed='F:/Unstandardized_Products/FeedEngine/feed-engine-backend'
$stage=Join-Path $root 'server-package'
New-Item -ItemType Directory -Force "$stage/frontend", "$stage/backend/dist/services", "$stage/backend/src/services", "$stage/keeper" | Out-Null
Copy-Item -Path 'F:/Unstandardized_Products/NST/frontend/dist/*' -Destination "$stage/frontend" -Recurse -Force
foreach($name in @('nst-sync.service','event-listener.service','nst-request-state')) {
  Copy-Item -Path "$feed/dist/services/$name.*" -Destination "$stage/backend/dist/services" -Force
  Copy-Item -LiteralPath "$feed/src/services/$name.ts" -Destination "$stage/backend/src/services" -Force
}
Copy-Item -Path "$root/keeper-build/*" -Destination "$stage/keeper" -Recurse -Force
Copy-Item -LiteralPath "$root/keeper-entry.js" -Destination "$stage/keeper/runInitialFeedKeeper.js" -Force
$files=@(Get-ChildItem -LiteralPath $stage -File -Recurse | ForEach-Object {
 [pscustomobject]@{path=$_.FullName.Substring($stage.Length+1).Replace('\','/'); sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLower()}
})
$files | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath "$root/server-package-manifest.json" -Encoding utf8
tar -czf "$root/server-package.tgz" -C $stage .
if($LASTEXITCODE-ne 0){throw 'Package failed'}
Get-FileHash -Algorithm SHA256 -LiteralPath "$root/server-package.tgz"
