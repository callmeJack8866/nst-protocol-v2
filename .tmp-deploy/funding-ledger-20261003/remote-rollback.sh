#!/usr/bin/env bash
set -euo pipefail
app=/opt/feedengine/app/feed-engine-backend
backup="$app/.funding-backup-20261003-184058"
web=/opt/nst/app/frontend
webbackup=/opt/nst/app/frontend.backup-20261003-184123
cd "$app"
sha256sum -c /tmp/nst-funding-expected-sha256.txt
test "$(sha256sum "$web/index.html" | cut -d' ' -f1)" = 7a7cc3892410d5e095502afdf8757aeffa15da9d9a377611df878c732344a855
test "$(sha256sum "$backup/dist/controllers/nst.controller.js" | cut -d' ' -f1)" = f034569c9c421d7f88a58d57ca733df3829fe7c7dcca4b09c4d55c04b3f4d6f7
test "$(sha256sum "$backup/src/controllers/nst.controller.ts" | cut -d' ' -f1)" = aa28c419a4712a06ea1814157a29dce5916cfb8104553ecb0d29dab9497547c5
test -f "$webbackup/assets/index-BCnjrEzC.js"
if test "${1:---verify}" = --verify; then
    printf 'REMOTE_ROLLBACK_PREFLIGHT_OK: current release and original backend/web backups verified; no live files changed\n'
    exit 0
fi
test "${1:-}" = --restore
while IFS= read -r file; do
    case "$file" in src/controllers/nst.controller.ts|src/services/nst-funding*|dist/controllers/nst.controller.js|dist/services/nst-funding*) ;; *) exit 31;; esac
    if test -f "$backup/$file"; then cp -p "$backup/$file" "$app/$file"; else rm -f -- "$app/$file"; fi
done < "$backup/files.txt"
test "$(sha256sum dist/controllers/nst.controller.js | cut -d' ' -f1)" = f034569c9c421d7f88a58d57ca733df3829fe7c7dcca4b09c4d55c04b3f4d6f7
candidate=/opt/nst/app/frontend.funding-rolled-back-20261003
test ! -e "$candidate"
mv "$web" "$candidate"
mv "$webbackup" "$web"
pm2 restart feedengine-backend
nginx -t
systemctl reload nginx
printf 'REMOTE_ROLLBACK_OK: previous funds UI and API restored; persisted read-only ledger retained; keepers untouched\n'
