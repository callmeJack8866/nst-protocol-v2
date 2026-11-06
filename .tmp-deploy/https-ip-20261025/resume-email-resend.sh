#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
saved=/opt/nst/app/frontend.email-resend-rolled-back-20261031
preserved=/opt/nst/app/frontend.email-resend-rehearsal-original-20261031
audit=/var/backups/nst-email-resend-20261031
test "$(readlink -f "$target")" = /opt/nst/app/frontend
test ! -e "$preserved"
cd "$target"; sha256sum -c "$audit/original-index.sha256"
cd "$saved"; sha256sum -c "$audit/published-index.sha256"
mv "$target" "$preserved"; mv "$saved" "$target"
curl --noproxy '*' -fsS -o "$audit/resumed-index.html" https://165.154.40.91/nst/profile
cmp "$target/index.html" "$audit/resumed-index.html"
printf 'EMAIL_RESEND_RESUMED frontend only\n'
