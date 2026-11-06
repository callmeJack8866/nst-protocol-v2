#!/bin/bash
set -euo pipefail
base=/var/backups/nst-ip-https-20261025
target=/etc/nginx/sites-enabled/feedengine
candidate=/tmp/nst-https-ip-20261025-feedengine-acme.conf
cmp -s "$target" "$base/feedengine.original" || cmp -s "$target" "$candidate"
cp -a "$target" "$base/feedengine.before-acme"
install -m 644 "$candidate" "$target"
if ! nginx -t; then cp -a "$base/feedengine.before-acme" "$target"; exit 1; fi
systemctl reload nginx
sha256sum "$target" > "$base/acme.sha256"
install -m 644 /tmp/nst-https-ip-20261025-probe.txt /var/lib/nst-ip-acme/www/.well-known/acme-challenge/nst-https-probe
for attempt in 1 2 3 4 5; do
  probe=$(curl --noproxy '*' -fsS http://165.154.40.91/.well-known/acme-challenge/nst-https-probe | tr -d '\r\n')
  [ "$probe" = NST_IP_ACME_READY_20261025 ] && break
  sleep 1
done
test "$probe" = NST_IP_ACME_READY_20261025
curl --noproxy '*' -fsS -o /dev/null -w 'NST_HTTP=%{http_code}\n' http://165.154.40.91/nst/orders
printf 'ACME_HTTP_ROUTE_VERIFIED\n'
