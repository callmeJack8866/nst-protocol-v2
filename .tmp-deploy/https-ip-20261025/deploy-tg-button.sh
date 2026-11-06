#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
stage=/opt/nst/app/frontend.tg-button-stage-20261031
backup=/opt/nst/app/frontend.before-tg-button-20261031
audit=/var/backups/nst-tg-button-20261031
test "$(readlink -f "$target")" = /opt/nst/app/frontend
test ! -e "$stage"
test ! -e "$backup"
cd "$target"
sha256sum -c /tmp/nst-https-ip-20261025-tg-button-index-before.sha256
mkdir -p "$audit"
cp /tmp/nst-https-ip-20261025-tg-button-index-before.sha256 "$audit/original-index.sha256"
cp -a "$target" "$stage"
tar -xzf /tmp/nst-https-ip-20261025-frontend-tg-button-20261031.tgz -C "$stage"
cd "$stage"
sha256sum -c /tmp/nst-https-ip-20261025-frontend-tg-button-20261031.sha256
sha256sum index.html > "$audit/published-index.sha256"
chown -R www-data:www-data "$stage"
nginx -t
mv "$target" "$backup"
mv "$stage" "$target"
curl --noproxy '*' -fsS -o "$audit/live-index.html" https://165.154.40.91/nst/profile
cmp "$target/index.html" "$audit/live-index.html"
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\nTG_BUTTON_DEPLOYED backend and binding policy unchanged\n'
