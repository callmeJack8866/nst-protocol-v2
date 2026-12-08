#!/bin/bash
set -euo pipefail
audit=/var/backups/nst-risk-read-242-20261108
target=/opt/nst/app/frontend
backup=/opt/nst/app/frontend.before-risk-read-242-20261108
saved=/opt/nst/app/frontend.rolled-back-risk-read-242-20261108
stage=/opt/nst/app/frontend.restore-risk-read-242-20261108
keeper=/home/ubuntu/nst-margin-keeper/.env
cd "$target"; sha256sum -c "$audit/after.sha256"
cd "$backup"; sha256sum -c "$audit/before.sha256"
test -s "$audit/keeper.env.before"
grep -Fqx MARGIN_RISK_READER_ADDRESS=0x983C506D7b09959D32748d8b15bbF6Aeded5Da6f "$keeper"
mode=--check
if [[ "$#" -gt 0 ]]; then mode="$1"; fi
if [[ "$mode" == --check ]]; then printf 'RISK_READ_242_ROLLBACK_READY no mutation\n'; exit 0; fi
test "$mode" = --apply
test ! -e "$saved"; test ! -e "$stage"
cp -a "$backup" "$stage"
cp -a "$audit/keeper.env.before" "$keeper"
sudo -u ubuntu env MARGIN_RISK_READER_ADDRESS=0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36 pm2 restart nst-margin-keeper --update-env >/dev/null
sudo -u ubuntu pm2 save >/dev/null
mv "$target" "$saved"; mv "$stage" "$target"
curl --noproxy '*' -fsS --max-time 15 -o "$audit/rollback-index.html" https://165.154.40.91/nst/orders
cmp "$target/index.html" "$audit/rollback-index.html"
printf 'RISK_READ_242_ROLLED_BACK read addresses and web; new readonly deployment remains unused; no chain transaction\n'
