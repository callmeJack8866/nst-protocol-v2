#!/bin/bash
set -euo pipefail
target=/etc/systemd/system/nst-ip-cert-renew.service
cmp -s "$target" /tmp/nst-https-ip-20261025-nst-ip-cert-renew.before-delay-fix.service || cmp -s "$target" /tmp/nst-https-ip-20261025-nst-ip-cert-renew.service
install -m 644 /tmp/nst-https-ip-20261025-nst-ip-cert-renew.service "$target"
systemd-analyze verify "$target"
systemctl daemon-reload
printf 'OWN_RENEWAL_UNIT_DELAY_CORRECTED\n'
