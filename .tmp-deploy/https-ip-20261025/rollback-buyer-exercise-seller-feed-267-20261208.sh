#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
tag=buyer-exercise-seller-feed-267-20261208
backup="/opt/nst/app/frontend.before-$tag"
audit="/var/backups/nst-$tag"
saved="/opt/nst/app/frontend.rolled-back-$tag"
stage="/opt/nst/app/frontend.restore-$tag"
test "$(readlink -f "$target")" = "$target"
cd "$backup"; sha256sum -c "$audit/before.sha256"
cd "$target"; sha256sum -c "$audit/after.sha256"
if [[ "${1:---check}" == --check ]]; then printf 'BUYER_EXERCISE_SELLER_FEED_267_ROLLBACK_READY no mutation\n'; exit 0; fi
test "$1" = --apply
test ! -e "$saved"; test ! -e "$stage"
cp -a "$backup" "$stage"
cd /opt/nst/app
trap 'if [[ -d "$saved" ]]; then if [[ -e "$target" ]]; then mv "$target" "$stage"; fi; mv "$saved" "$target"; fi' ERR
mv "$target" "$saved"
mv "$stage" "$target"
curl --noproxy '*' -fsS --max-time 15 -o "$audit/rollback-index.html" https://165.154.40.91/nst/orders
cmp "$target/index.html" "$audit/rollback-index.html"
trap - ERR
printf 'BUYER_EXERCISE_SELLER_FEED_267_ROLLED_BACK frontend only\n'
