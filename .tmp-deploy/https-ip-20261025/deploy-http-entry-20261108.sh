#!/bin/bash
set -euo pipefail
target=/etc/nginx/sites-enabled/feedengine
audit=/var/backups/nst-http-entry-20261108
incoming=/tmp/nst-https-ip-20261025
test "$(readlink -f "$target")" = "$target"
echo 'ab5b96be9bf64b248ac38a122abf9fc913359eee819afd18371f0ebadbd5c7a1  /etc/nginx/sites-enabled/feedengine' | sha256sum -c -
echo 'e4242b4486b3fbdef616b4767848fdfe21aec727ba4bbb16be37dc8cb5bfe96d  /tmp/nst-https-ip-20261025-feedengine-http-entry-20261108.conf' | sha256sum -c -
if [[ ! -e "$audit" ]]; then
    install -d -m 700 "$audit"
    cp -a "$target" "$audit/original.conf"
else
    echo 'ab5b96be9bf64b248ac38a122abf9fc913359eee819afd18371f0ebadbd5c7a1  /var/backups/nst-http-entry-20261108/original.conf' | sha256sum -c -
fi
install -m 600 "$incoming-feedengine-http-entry-20261108.conf" "$audit/candidate.conf"
sha256sum /etc/nst-alerts/alerts.env /etc/nginx/sites-available/ageofmagic.org > "$audit/protected.sha256"
find /opt/nst/app/frontend -type f -print0 | sort -z | xargs -0 sha256sum > "$audit/frontend.before"
systemctl show nginx nst-alerts-api.service nst-alerts-worker.service -p MainPID -p ActiveState > "$audit/services.before"
nginx -t -c "$incoming-http-entry-baseline-20261108.conf"
nginx -t -c "$incoming-http-entry-candidate-20261108.conf"
restore_on_error() {
    cp -a "$audit/original.conf" "$target"
    nginx -t && systemctl reload nginx
}
trap restore_on_error ERR
install -m 644 "$audit/candidate.conf" "$target"
nginx -t
systemctl reload nginx
status=0
for attempt in 1 2 3 4 5 6 7 8 9 10; do
    status=$(curl --noproxy '*' -sS --max-time 5 -D "$audit/http.headers" -o "$audit/http.body" -w '%{http_code}' 'http://165.154.40.91/nst/market?source=old')
    if [[ "$status" == 308 ]]; then break; fi
    sleep 0.2
done
printf 'HTTP status after reload: %s\n' "$status"
test "$status" = 308
tr -d '\r' < "$audit/http.headers" | grep -Fx 'Location: https://165.154.40.91/nst/market?source=old'
curl --noproxy '*' -fsS --max-time 10 https://165.154.40.91/nst/market -o "$audit/https.html"
cmp /opt/nst/app/frontend/index.html "$audit/https.html"
sha256sum -c "$audit/protected.sha256"
find /opt/nst/app/frontend -type f -print0 | sort -z | xargs -0 sha256sum > "$audit/frontend.after"
cmp "$audit/frontend.before" "$audit/frontend.after"
systemctl show nginx nst-alerts-api.service nst-alerts-worker.service -p MainPID -p ActiveState > "$audit/services.after"
cmp "$audit/services.before" "$audit/services.after"
bash "$incoming-rollback-http-entry-20261108.sh" --check
trap - ERR
printf 'HTTP_ENTRY_FIXED only NST web redirects; frontend/configured backends unchanged\n'
