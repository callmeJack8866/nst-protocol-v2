#!/usr/bin/env bash
set -euo pipefail
backup="$1"
mode="${2:---verify}"
[[ "$backup" =~ ^/opt/nst/app/frontend\.backup-[0-9]{8}-[0-9]{6}$ ]]
test -f "$backup/index.html"
grep -q 'index-9n-pIoVX.js' "$backup/index.html"
expected=d38cc43504acc78c1fbbe5f3621bfd528dd64e6cbf21db7a34e96d76767a8490
actual=$(sha256sum "$backup/assets/index-9n-pIoVX.js" | cut -d' ' -f1)
test "$actual" = "$expected"
if [[ "$mode" = '--verify' ]]; then
  echo "REMOTE_ROLLBACK_PREFLIGHT_OK $backup $actual"
elif [[ "$mode" = '--apply' ]]; then
  target=/opt/nst/app/frontend
  preserved="/opt/nst/app/frontend.quote-collapse-rollback-$(date +%Y%m%d-%H%M%S)"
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
