#!/usr/bin/env bash
set -euo pipefail
backup="$1"
mode="${2:---verify}"
[[ "$backup" =~ ^/opt/nst/app/frontend\.backup-[0-9]{8}-[0-9]{6}$ ]]
test -f "$backup/index.html"
grep -q 'index-BH8uEP_7.js' "$backup/index.html"
expected=909a12f4f88262d5be26c4e78ec562ccc7c68c8f2f68a7bed61dc10d4d217762
actual=$(sha256sum "$backup/assets/index-BH8uEP_7.js" | cut -d' ' -f1)
test "$actual" = "$expected"
if [[ "$mode" = '--verify' ]]; then
  echo "REMOTE_ROLLBACK_PREFLIGHT_OK $backup $actual"
elif [[ "$mode" = '--apply' ]]; then
  target=/opt/nst/app/frontend
  preserved="/opt/nst/app/frontend.buyer-hall-quotes-rollback-$(date +%Y%m%d-%H%M%S)"
  test -d "$target"
  mv "$target" "$preserved"
  cp -a "$backup" "$target"
  chown -R www-data:www-data "$target"
  nginx -t
  systemctl reload nginx
  echo "REMOTE_ROLLBACK_OK preserved=$preserved"
else
  exit 2
fi
