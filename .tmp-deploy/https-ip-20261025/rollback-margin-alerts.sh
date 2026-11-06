#!/bin/bash
set -euo pipefail
old=/opt/nst-alerts/releases/20261031-reliability-v2
release=/opt/nst-alerts/releases/20261104-margin-alerts-v1
audit=/var/backups/nst-margin-alerts-20261104
test "$(readlink -f /opt/nst-alerts/current)" = "$release"
cd "$old"; sha256sum -c "$audit/original.sha256"
cd "$release"; sha256sum -c "$audit/published.sha256"
sha256sum -c "$audit/protected.before.sha256"
if [ "${1:---check}" != --apply ]; then printf 'MARGIN_ALERTS_ROLLBACK_READY no mutation\n'; exit 0; fi
runuser -u nstalerts -- node scripts/backup.cjs
systemctl stop nst-alerts-worker.service nst-alerts-api.service
ln -sfn "$old" /opt/nst-alerts/current
systemctl start nst-alerts-api.service nst-alerts-worker.service
for i in $(seq 1 20); do if curl --noproxy '*' -fsS http://127.0.0.1:3012/health; then break; fi; sleep 1; done
printf '\nMARGIN_ALERTS_ROLLED_BACK DB and audit retained\n'
