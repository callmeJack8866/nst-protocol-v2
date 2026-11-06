#!/bin/bash
set -euo pipefail
base=/var/backups/nst-ip-https-20261025
target=/etc/nginx/sites-enabled/feedengine
test "$(sha256sum "$target" | cut -d' ' -f1)" = "$(cut -d' ' -f1 "$base/acme.sha256")"
openssl x509 -in /etc/nst-ip-acme/production/live/nst-public-ip/fullchain.pem -noout -checkip 165.154.40.91
openssl x509 -in /etc/nst-ip-acme/production/live/nst-public-ip/fullchain.pem -checkend 86400 -noout
cp -a "$target" "$base/feedengine.before-https"
install -m 644 /tmp/nst-https-ip-20261025-feedengine-https.conf "$target"
if ! nginx -t; then cp -a "$base/feedengine.before-https" "$target"; exit 1; fi
systemctl reload nginx
sha256sum "$target" > "$base/https.sha256"
install -m 700 /tmp/nst-https-ip-20261025-reload-nginx.sh /opt/nst-ip-acme/reload-nginx.sh
install -m 644 /tmp/nst-https-ip-20261025-nst-ip-cert-renew.service /etc/systemd/system/nst-ip-cert-renew.service
install -m 644 /tmp/nst-https-ip-20261025-nst-ip-cert-renew.timer /etc/systemd/system/nst-ip-cert-renew.timer
systemd-analyze verify /etc/systemd/system/nst-ip-cert-renew.service /etc/systemd/system/nst-ip-cert-renew.timer
systemctl daemon-reload
systemctl enable --now nst-ip-cert-renew.timer
curl --noproxy '*' --retry 5 --retry-delay 1 --retry-all-errors --fail --silent --show-error -o /dev/null -w 'HTTPS_STATUS=%{http_code} TLS_VERIFY=%{ssl_verify_result}\n' https://165.154.40.91/nst/orders
curl --noproxy '*' --fail --silent --show-error -o /dev/null -w 'HTTP_RETAINED=%{http_code}\n' http://165.154.40.91/nst/orders
sha256sum -c "$base/frontend.sha256" | tail -3
test "$(sha256sum /etc/nginx/sites-available/ageofmagic.org | cut -d' ' -f1)" = f59b2b86bf21346fdb872ca3a5fd85982e211048bc64a9023cce4e386cf04759
printf 'FRONTEND_AND_OTHER_SITE_UNCHANGED\n'
systemctl list-timers nst-ip-cert-renew.timer --all --no-pager
