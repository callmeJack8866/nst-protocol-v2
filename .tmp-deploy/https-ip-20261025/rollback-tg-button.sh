#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
backup=/opt/nst/app/frontend.before-tg-button-20261031
saved=/opt/nst/app/frontend.tg-button-rolled-back-20261031
stage=/opt/nst/app/frontend.tg-button-restore-20261031
audit=/var/backups/nst-tg-button-20261031
test "$(readlink -f "$target")" = /opt/nst/app/frontend
cd "$backup"; sha256sum -c "$audit/original-index.sha256"
cd "$target"; sha256sum -c "$audit/published-index.sha256"
if [ "${1:---check}" != --apply ]; then printf 'TG_BUTTON_ROLLBACK_READY no mutation\n'; exit 0; fi
test ! -e "$saved"; test ! -e "$stage"
cp -a "$backup" "$stage"
mv "$target" "$saved"; mv "$stage" "$target"
curl --noproxy '*' -fsS -o "$audit/rollback-index.html" https://165.154.40.91/nst/profile
cmp "$target/index.html" "$audit/rollback-index.html"
printf 'TG_BUTTON_ROLLED_BACK frontend only\n'
