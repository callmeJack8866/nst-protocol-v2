#!/bin/bash
set -euo pipefail
tag=exercise-deadline-255-20261122
audit=/var/backups/nst-$tag
target=/opt/nst/app/frontend
backup=/opt/nst/app/frontend.before-$tag
old=/opt/nst-alerts/releases/20261111-alert-status245-v1
release=/opt/nst-alerts/releases/20261122-exercise-deadline255-v1
test "$(readlink -f /opt/nst-alerts/current)" = "$release"
python3 - "$audit" "$old" "$release" "$backup" "$target" <<'PY'
import sys,pathlib,json,hashlib,sqlite3
a,old,new,before,after=map(pathlib.Path,sys.argv[1:]);m=json.loads((a/'release.json').read_text())
for f in m['alerts']:
 if f['before']:assert hashlib.sha256((old/f['file']).read_bytes()).hexdigest()==f['before']
 assert hashlib.sha256((new/f['file']).read_bytes()).hexdigest()==f['after']
for role,root in [('frontBefore',before),('frontAfter',after)]:
 for f in m[role]:assert hashlib.sha256((root/f['file']).read_bytes()).hexdigest()==f['sha256']
db=sqlite3.connect('file:'+str(a/'alerts.before.db')+'?mode=ro',uri=True);assert db.execute('pragma integrity_check').fetchone()[0]=='ok';db.close();print('ROLLBACK_ARTIFACTS_AND_DB_BACKUP_VERIFIED')
PY
sha256sum -c "$audit/protected.sha256"
if [ "${1:---check}" = --check ];then echo EXERCISE_DEADLINE_255_ROLLBACK_READY no-mutation;exit 0;fi
test "$1" = --apply
test ! -e "$target.rolled-back-$tag";test ! -e "$target.restore-$tag"
cp -a "$backup" "$target.restore-$tag"
systemctl stop nst-alerts-worker.service nst-alerts-api.service
ln -sfn "$old" /opt/nst-alerts/current
mv "$target" "$target.rolled-back-$tag"
mv "$target.restore-$tag" "$target"
systemctl start nst-alerts-api.service nst-alerts-worker.service
echo EXERCISE_DEADLINE_255_ROLLED_BACK database-bindings-audit-retained keeper-untouched
