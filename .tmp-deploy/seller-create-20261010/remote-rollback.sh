#!/usr/bin/env bash
set -euo pipefail
backup="$1"
mode="${2:---verify}"
[[ "$backup" =~ ^/opt/nst/app/frontend\.backup-[0-9]{8}-[0-9]{6}$ ]]
test -f "$backup/index.html"
grep -q 'index-BziHX4HL.js' "$backup/index.html"
test "$(sha256sum "$backup/assets/index-BziHX4HL.js" | cut -d' ' -f1)" = 'beefc0e6f02750d4ecf2b147d49a831be9717ec137ab7ae8019d972fa7434d10'
if [[ "$mode" = '--verify' ]]; then
  echo "REMOTE_ROLLBACK_PREFLIGHT_OK $backup"
elif [[ "$mode" = '--apply' ]]; then
  target=/opt/nst/app/frontend
  preserved="/opt/nst/app/frontend.gas-rollback-$(date +%Y%m%d-%H%M%S)"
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
