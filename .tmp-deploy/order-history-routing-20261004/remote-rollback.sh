#!/usr/bin/env bash
set -euo pipefail
backup="$1"
mode="${2:---verify}"
[[ "$backup" =~ ^/opt/nst/app/frontend\.backup-[0-9]{8}-[0-9]{6}$ ]]
test -f "$backup/index.html"
grep -q 'index-DPld5Xib.js' "$backup/index.html"
expected=2c67906ee6af1fb1e2ce9aacb325ea8e9aaf1a1689051ff4163efa42477002ad
actual=$(sha256sum "$backup/assets/index-DPld5Xib.js" | cut -d' ' -f1)
test "$actual" = "$expected"
if [[ "$mode" = '--verify' ]]; then
  echo "REMOTE_ROLLBACK_PREFLIGHT_OK $backup $actual"
elif [[ "$mode" = '--apply' ]]; then
  target=/opt/nst/app/frontend
  preserved="/opt/nst/app/frontend.order-history-routing-rollback-$(date +%Y%m%d-%H%M%S)"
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
