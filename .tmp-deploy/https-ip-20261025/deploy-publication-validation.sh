#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
stage=/opt/nst/app/frontend.publication-validation-stage-20261104
backup=/opt/nst/app/frontend.before-publication-validation-20261104
audit=/var/backups/nst-publication-validation-20261104
test "$(readlink -f "$target")" = /opt/nst/app/frontend
test ! -e "$stage"; test ! -e "$backup"; test ! -e "$audit"
cd "$target"; sha256sum -c /tmp/nst-https-ip-20261025-publication-validation-before.sha256
install -d -m 700 "$audit"
sha256sum /etc/nst-alerts/alerts.env /etc/nginx/sites-enabled/feedengine /etc/nginx/sites-available/ageofmagic.org > "$audit/protected.before.sha256"
systemctl show nst-alerts-api.service nst-alerts-worker.service -p MainPID -p ActiveState > "$audit/services.before"
cp /tmp/nst-https-ip-20261025-publication-validation-before.sha256 "$audit/original-index.sha256"
cp -a "$target" "$stage"
tar -xzf /tmp/nst-https-ip-20261025-frontend-publication-validation-20261104.tgz -C "$stage"
cd "$stage"; sha256sum -c /tmp/nst-https-ip-20261025-publication-validation-20261104.sha256
sha256sum index.html > "$audit/published-index.sha256"
chown -R www-data:www-data "$stage"
nginx -t
mv "$target" "$backup"; mv "$stage" "$target"
curl --noproxy '*' -fsS -o "$audit/live-index.html" https://165.154.40.91/nst/create-buyer-rfq
cmp "$target/index.html" "$audit/live-index.html"
sha256sum -c "$audit/protected.before.sha256"
systemctl show nst-alerts-api.service nst-alerts-worker.service -p MainPID -p ActiveState > "$audit/services.after"
cmp "$audit/services.before" "$audit/services.after"
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\nPUBLICATION_VALIDATION_DEPLOYED frontend only; services/config unchanged\n'
