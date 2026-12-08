#!/bin/bash
set -euo pipefail
config=$(readlink -f /etc/nginx/sites-enabled/feedengine)
case "$config" in /etc/nginx/sites-available/feedengine|/etc/nginx/sites-enabled/feedengine) ;; *) exit 2;; esac
printf 'CONFIG %s\n' "$config"
sha256sum "$config"
sed -n '1,240p' "$config"
nginx -t
systemctl show nginx nst-alerts-api.service nst-alerts-worker.service -p MainPID -p ActiveState
printf '\nHTTP ENTRY HEADERS\n'
curl --noproxy '*' -fsSI --max-time 10 http://165.154.40.91/nst/market
printf '\nHTTPS ENTRY HEADERS\n'
curl --noproxy '*' -fsSI --max-time 10 https://165.154.40.91/nst/market
cp "$config" /tmp/nst-https-ip-20261025-export-feedengine-before-http-entry-20261108.conf
