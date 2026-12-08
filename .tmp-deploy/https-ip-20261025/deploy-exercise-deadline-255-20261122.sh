#!/bin/bash
set -euo pipefail
tag=exercise-deadline-255-20261122
incoming=/tmp/nst-https-ip-20261025-$tag
old=/opt/nst-alerts/releases/20261111-alert-status245-v1
release=/opt/nst-alerts/releases/20261122-exercise-deadline255-v1
target=/opt/nst/app/frontend
stage=/opt/nst/app/frontend.stage-$tag
backup=/opt/nst/app/frontend.before-$tag
audit=/var/backups/nst-$tag
test "$(readlink -f /opt/nst-alerts/current)" = "$old"
test ! -e "$release"; test ! -e "$stage"; test ! -e "$backup"; test ! -e "$audit"
install -d -m 700 "$audit"
cp "$incoming-release.json" "$audit/release.json"
python3 - "$audit" "$old" "$target" <<'PY'
import sys,pathlib,hashlib,json,sqlite3
a,old,target=map(pathlib.Path,sys.argv[1:]);m=json.loads((a/'release.json').read_text())
for f in m['alerts']:
 if f['before']:assert hashlib.sha256((old/f['file']).read_bytes()).hexdigest()==f['before'],f['file']
for f in m['frontBefore']:assert hashlib.sha256((target/f['file']).read_bytes()).hexdigest()==f['sha256'],f['file']
src=sqlite3.connect('file:/var/lib/nst-alerts/alerts.db?mode=ro',uri=True);dst=sqlite3.connect(a/'alerts.before.db');src.backup(dst);assert dst.execute('pragma integrity_check').fetchone()[0]=='ok';dst.close();src.close()
print('BASELINES_MATCH_AND_DATABASE_BACKUP_VERIFIED')
PY
sha256sum /etc/nst-alerts/alerts.env /etc/nginx/sites-enabled/feedengine /home/ubuntu/nst-margin-keeper/.env /opt/feedengine/app/feed-engine/dist/index.html /opt/feedengine/app/feed-engine-backend/.env > "$audit/protected.sha256"
sudo -u ubuntu pm2 jlist | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>console.log(JSON.stringify(JSON.parse(s).map(p=>({name:p.name,pid:p.pid,status:p.pm2_env.status})).sort((a,b)=>a.name.localeCompare(b.name)))));' > "$audit/pm2.before"
cp -a "$old" "$release"
cp -a "$target" "$stage"
install -d -m 700 "$audit/package"
tar -xzf "$incoming.tgz" -C "$audit/package"
cp -a "$audit/package/alerts/." "$release/"
cp -a "$audit/package/frontend/." "$stage/"
python3 - "$audit" "$release" "$stage" <<'PY'
import sys,pathlib,json,hashlib
a,r,f=map(pathlib.Path,sys.argv[1:]);m=json.loads((a/'release.json').read_text())
for x in m['alerts']:assert hashlib.sha256((r/x['file']).read_bytes()).hexdigest()==x['after']
for x in m['frontAfter']:assert hashlib.sha256((f/x['file']).read_bytes()).hexdigest()==x['sha256']
print('STAGED_ARTIFACTS_VERIFIED')
PY
cd "$release"
node --test test/exercise-deadline-255.test.cjs
cp "$audit/alerts.before.db" "$audit/api-smoke.db"
chmod 600 "$audit/api-smoke.db"
python3 tools/repair-255.py "$audit/api-smoke.db" tools/chain-evidence.json
node tools/smoke-255.cjs "$audit/api-smoke.db"
chown -R www-data:www-data "$stage"
chown -R nst-alerts:nst-alerts "$release" 2>/dev/null || chown -R --reference="$old" "$release"
nginx -t
restore() {
 code=$?;trap - ERR;set +e
 systemctl stop nst-alerts-worker.service nst-alerts-api.service
 ln -sfn "$old" /opt/nst-alerts/current
 if [ -d "$backup" ]; then if [ -e "$target" ]; then mv "$target" "$target.failed-$tag";fi;mv "$backup" "$target";fi
 systemctl start nst-alerts-api.service nst-alerts-worker.service
 echo ALERT_STATUS_RESTORED_AFTER_ERROR
 exit "$code"
}
trap restore ERR
systemctl stop nst-alerts-worker.service nst-alerts-api.service
python3 "$release/tools/repair-255.py" /var/lib/nst-alerts/alerts.db "$release/tools/chain-evidence.json"
ln -sfn "$release" /opt/nst-alerts/current
mv "$target" "$backup"
mv "$stage" "$target"
date --iso-8601=seconds > "$audit/deployed-at"
systemctl start nst-alerts-api.service nst-alerts-worker.service
for i in $(seq 1 20); do if curl --noproxy '*' -fsS --max-time 3 http://127.0.0.1:3012/health > "$audit/health.json";then break;fi;sleep 1;done
python3 - "$audit/health.json" <<'PY'
import sys,json
p=json.load(open(sys.argv[1]));assert p['status']=='ok' and p['ready'] and p['enabled'] and not p['required'];print('ALERT_API_HEALTH_VERIFIED bindingRequired=false')
PY
curl --noproxy '*' -fsS --max-time 15 https://165.154.40.91/nst/orders > "$audit/live-index.html"
cmp "$target/index.html" "$audit/live-index.html"
sha256sum -c "$audit/protected.sha256"
sudo -u ubuntu pm2 jlist | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>console.log(JSON.stringify(JSON.parse(s).map(p=>({name:p.name,pid:p.pid,status:p.pm2_env.status})).sort((a,b)=>a.name.localeCompare(b.name)))));' > "$audit/pm2.after"
cmp "$audit/pm2.before" "$audit/pm2.after"
systemctl is-active nst-alerts-api.service nst-alerts-worker.service
trap - ERR
echo EXERCISE_DEADLINE_255_DEPLOYED no-contract-funds-config-changes no-historical-resend
