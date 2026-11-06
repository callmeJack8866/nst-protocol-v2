#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
tag=seller-order-refresh-20261106
stage="/opt/nst/app/frontend.stage-$tag"
backup="/opt/nst/app/frontend.before-$tag"
audit="/var/backups/nst-$tag"
incoming=/tmp/nst-https-ip-20261025
test "$(readlink -f "$target")" = "$target"
test ! -e "$stage"; test ! -e "$backup"; test ! -e "$audit"
cd "$target"
sha256sum -c "$incoming-$tag-before.sha256"
install -d -m 700 "$audit"
cp "$incoming-$tag-before.sha256" "$audit/before.sha256"
cp "$incoming-$tag.sha256" "$audit/after.sha256"
sha256sum /etc/nst-alerts/alerts.env /etc/nginx/sites-enabled/feedengine > "$audit/protected.sha256"
systemctl show nst-alerts-api.service nst-alerts-worker.service -p MainPID -p ActiveState > "$audit/services.before"
cp -a "$target" "$stage"
tar -xzf "$incoming-frontend-$tag.tgz" -C "$stage"
cd "$stage"; sha256sum -c "$audit/after.sha256"
chown -R www-data:www-data "$stage"
nginx -t
cd /opt/nst/app
restore_on_error() {
    if [[ -d "$backup" ]]; then
        if [[ -e "$target" ]]; then mv "$target" "$stage"; fi
        mv "$backup" "$target"
    fi
}
trap restore_on_error ERR
mv "$target" "$backup"
mv "$stage" "$target"
curl --noproxy '*' -fsS --max-time 15 -o "$audit/live-index.html" https://165.154.40.91/nst/orders
cmp "$target/index.html" "$audit/live-index.html"
sha256sum -c "$audit/protected.sha256"
systemctl show nst-alerts-api.service nst-alerts-worker.service -p MainPID -p ActiveState > "$audit/services.after"
cmp "$audit/services.before" "$audit/services.after"
trap - ERR
printf 'SELLER_ORDER_REFRESH_DEPLOYED frontend only\n'
