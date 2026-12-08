#!/bin/bash
set -euo pipefail
target=/etc/nginx/sites-enabled/feedengine
audit=/var/backups/nst-http-entry-20261108
test "$(readlink -f "$target")" = "$target"
echo 'ab5b96be9bf64b248ac38a122abf9fc913359eee819afd18371f0ebadbd5c7a1  /var/backups/nst-http-entry-20261108/original.conf' | sha256sum -c -
echo 'e4242b4486b3fbdef616b4767848fdfe21aec727ba4bbb16be37dc8cb5bfe96d  /etc/nginx/sites-enabled/feedengine' | sha256sum -c -
nginx -t -c /tmp/nst-https-ip-20261025-http-entry-baseline-20261108.conf
mode=--check
if [[ "$#" -gt 0 ]]; then mode="$1"; fi
if [[ "$mode" == --check ]]; then printf 'HTTP_ENTRY_ROLLBACK_READY no mutation\n'; exit 0; fi
test "$mode" = --apply
cp -a "$target" "$audit/before-rollback.conf"
restore_on_error() {
    cp -a "$audit/before-rollback.conf" "$target"
    nginx -t && systemctl reload nginx
}
trap restore_on_error ERR
cp -a "$audit/original.conf" "$target"
nginx -t
systemctl reload nginx
cmp "$audit/original.conf" "$target"
trap - ERR
printf 'HTTP_ENTRY_ROLLED_BACK NST entry only\n'
