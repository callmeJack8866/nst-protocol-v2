#!/bin/bash
set -euo pipefail
base=/var/backups/nst-ip-https-20261025
target=/etc/nginx/sites-enabled/feedengine
test "$(sha256sum "$base/feedengine.original" | cut -d' ' -f1)" = 51b69ba47d7fd641fd15da2fd8991b2dc57e9172dcafec6a18f05690cc2ba946
current=$(sha256sum "$target" | cut -d' ' -f1)
allowed=false
for record in "$base/acme.sha256" "$base/https.sha256"; do
  if [ -f "$record" ] && [ "$current" = "$(cut -d' ' -f1 "$record")" ]; then allowed=true; fi
done
test "$allowed" = true
if [ "${1:---check}" != --apply ]; then printf 'ROLLBACK_PREFLIGHT_OK no live change\n'; exit 0; fi
cp -a "$target" "$base/feedengine.before-rollback"
cp -a "$base/feedengine.original" "$target"
if ! nginx -t; then cp -a "$base/feedengine.before-rollback" "$target"; exit 1; fi
systemctl reload nginx
if systemctl cat nst-ip-cert-renew.timer >/dev/null 2>&1; then systemctl disable --now nst-ip-cert-renew.timer; fi
cmp "$base/feedengine.original" "$target"
curl --noproxy '*' -fsS -o /dev/null -w 'RESTORED_HTTP=%{http_code}\n' http://165.154.40.91/nst/orders
sha256sum -c "$base/baseline.sha256"
printf 'ROLLBACK_LIVE_REHEARSAL_VERIFIED certificates and audit retained; unrelated services unchanged\n'
