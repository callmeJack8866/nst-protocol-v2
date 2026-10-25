#!/usr/bin/env bash
set -euo pipefail
backup="$1"
mode="${2:---verify}"
[[ "$backup" =~ ^/opt/nst/app/frontend\.backup-[0-9]{8}-[0-9]{6}$ ]]
test -f "$backup/index.html"
grep -q 'index-cV9oglJP.js' "$backup/index.html"
expected=4cbb907026016895ddd1e946b64accb7de4016f046b787c985ad2fd69aa9e792
actual=$(sha256sum "$backup/assets/index-cV9oglJP.js" | cut -d' ' -f1)
test "$actual" = "$expected"
if [[ "$mode" = '--verify' ]]; then
  echo "REMOTE_ROLLBACK_PREFLIGHT_OK $backup $actual"
elif [[ "$mode" = '--apply' ]]; then
  target=/opt/nst/app/frontend
  preserved="/opt/nst/app/frontend.option-margin-rollback-$(date +%Y%m%d-%H%M%S)"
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
