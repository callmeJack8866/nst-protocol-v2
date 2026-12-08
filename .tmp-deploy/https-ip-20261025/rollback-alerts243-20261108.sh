#!/bin/bash
set -euo pipefail
audit=/var/backups/nst-alerts243-20261108-v2
test "$(readlink -f /opt/nst-alerts/current)" = /opt/nst-alerts/releases/20261108-alerts243-v1
python3 - "$audit" <<'PY'
import pathlib,json,sys,hashlib,sqlite3
a=pathlib.Path(sys.argv[1]);m=json.loads((a/'release.json').read_text())
for role,key in [('oldRelease','before'),('release','after')]:
 for f in m['files']:assert hashlib.sha256((pathlib.Path(m[role])/f['path']).read_bytes()).hexdigest()==f[key]
db=sqlite3.connect('file:'+str(a/'alerts.before.db')+'?mode=ro',uri=True);assert db.execute('pragma integrity_check').fetchone()[0]=='ok';db.close()
values={k:v.strip().strip('\"\'') for line in (a/'alerts.env.before').read_text().splitlines() if '=' in line and not line.lstrip().startswith('#') for k,v in [line.split('=',1)]};assert values.get('ALERTS_BINDING_REQUIRED')=='false'
print('ROLLBACK_FILES_AND_BACKUP_VERIFIED')
PY
sha256sum -c "$audit/protected.before.sha256"
if [ "${1:---check}" != --apply ]; then printf 'ALERTS243_ROLLBACK_READY no live mutation\n';exit 0;fi
# Reverting to the incompatible reader deliberately leaves only notifications stopped.
# Existing order operations and all bound contacts/audit records are preserved.
systemctl stop nst-alerts-worker.service nst-alerts-api.service
cp -a "$audit/alerts.env.before" /etc/nst-alerts/alerts.env
ln -sfn /opt/nst-alerts/releases/20261104-initial-margin-target-v1 /opt/nst-alerts/current
systemctl start nst-alerts-api.service
printf 'ALERTS243_ROLLED_BACK worker stopped; bindingRequired=false; DB retained\n'
