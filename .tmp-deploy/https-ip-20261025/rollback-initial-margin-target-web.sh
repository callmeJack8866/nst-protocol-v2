#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
backup=/opt/nst/app/frontend.before-initial-margin-target-20261104
saved=/opt/nst/app/frontend.initial-margin-target-rolled-back-20261104
stage=/opt/nst/app/frontend.initial-margin-target-restore-20261104
audit=/var/backups/nst-initial-margin-target-20261104
test "$(readlink -f "$target")" = /opt/nst/app/frontend
cd "$backup"; sha256sum -c "$audit/original-index.sha256"
cd "$target"; sha256sum -c "$audit/published-index.sha256"
if [ "${1:---check}" != --apply ]; then printf 'INITIAL_MARGIN_TARGET_ROLLBACK_READY no mutation\n'; exit 0; fi
test ! -e "$saved"; test ! -e "$stage"
cp -a "$backup" "$stage"
mv "$target" "$saved"; mv "$stage" "$target"
curl --noproxy '*' -fsS -o "$audit/rollback-index.html" https://165.154.40.91/nst/orders
cmp "$target/index.html" "$audit/rollback-index.html"
printf 'INITIAL_MARGIN_TARGET_ROLLED_BACK frontend only\n'
