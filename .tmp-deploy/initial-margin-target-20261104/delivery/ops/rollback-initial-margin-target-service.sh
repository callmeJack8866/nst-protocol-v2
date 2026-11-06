#!/bin/bash
set -euo pipefail
old=/opt/nst-alerts/releases/20261104-margin-alerts-v1
release=/opt/nst-alerts/releases/20261104-initial-margin-target-v1
audit=/var/backups/nst-initial-margin-target-service-20261104
test "$(readlink -f /opt/nst-alerts/current)" = "$release"
cd "$old"; sha256sum -c "$audit/before.sha256"
cd "$release"; sha256sum -c "$audit/after.sha256"
sha256sum -c "$audit/protected.sha256"
if [ "${1:---check}" != --apply ]; then printf 'INITIAL_MARGIN_SERVICE_ROLLBACK_READY no mutation\n'; exit 0; fi
runuser -u nstalerts -- node scripts/backup.cjs
systemctl stop nst-alerts-worker.service nst-alerts-api.service
ln -sfn "$old" /opt/nst-alerts/current
systemctl start nst-alerts-api.service nst-alerts-worker.service
printf 'INITIAL_MARGIN_SERVICE_ROLLED_BACK data retained\n'
