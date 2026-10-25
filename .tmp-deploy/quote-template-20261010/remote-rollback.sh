#!/usr/bin/env bash
set -euo pipefail
backup="$1"
mode="${2:---verify}"
[[ "$backup" =~ ^/opt/nst/app/frontend\.backup-[0-9]{8}-[0-9]{6}$ ]]
test -f "$backup/index.html"
grep -q 'index-D9Iu1ow6.js' "$backup/index.html"
test "$(sha256sum "$backup/assets/index-D9Iu1ow6.js" | cut -d' ' -f1)" = 'a9dfe1a3670c5c2d0ef6ff051ef0582b172b3b3bde282081d11a1112d56ccb0c'
grep -q 'index-BSekCspd.js' /opt/nst/app/frontend/index.html
if [[ "$mode" = '--verify' ]]; then
 echo "REMOTE_ROLLBACK_PREFLIGHT_OK $backup"
elif [[ "$mode" = '--apply' ]]; then
 target=/opt/nst/app/frontend
 preserved="/opt/nst/app/frontend.template-rollback-$(date +%Y%m%d-%H%M%S)"
 test -d "$target"
 test ! -e "$preserved"
 mv "$target" "$preserved"
 cp -a "$backup" "$target"
 chown -R www-data:www-data "$target"
 nginx -t
 systemctl reload nginx
 echo "REMOTE_ROLLBACK_OK preserved=$preserved"
else
 exit 2
fi
