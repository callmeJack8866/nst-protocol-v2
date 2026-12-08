#!/bin/bash
set -euo pipefail
mode=${1:---check}
old=/opt/nst-alerts/releases/20261104-initial-margin-target-v1
release=/opt/nst-alerts/releases/20261108-alerts243-v1
audit=/var/backups/nst-alerts243-20261108-v2
manifest=/tmp/nst-https-ip-20261025-alerts243-20261108-release.json
test "$(readlink -f /opt/nst-alerts/current)" = "$old"
python3 - "$old" "$manifest" <<'PY'
import json,sys,hashlib,pathlib
root=pathlib.Path(sys.argv[1]); m=json.load(open(sys.argv[2]))
for f in m['files']:
 assert hashlib.sha256((root/f['path']).read_bytes()).hexdigest()==f['before'], 'BASELINE_MISMATCH '+f['path']
print('LIVE_BASELINE_HASHES_MATCH',len(m['files']))
PY
if [ ! -d "$release" ]; then
 cp -a "$old" "$release"
 tar -xzf /tmp/nst-https-ip-20261025-alerts243-20261108.tgz -C "$release"
fi
python3 - "$release" "$manifest" <<'PY'
import json,sys,hashlib,pathlib
root=pathlib.Path(sys.argv[1]);m=json.load(open(sys.argv[2]))
for f in m['files']:
 assert hashlib.sha256((root/f['path']).read_bytes()).hexdigest()==f['after'], 'CANDIDATE_MISMATCH '+f['path']
print('CANDIDATE_HASHES_MATCH',len(m['files']))
PY
cd "$release"
node --test test/initial-alerts-243.test.cjs test/margin-reminders.test.cjs
node <<'JS'
require('dotenv').config({path:'/etc/nst-alerts/alerts.env',override:true});
process.env.ALERTS_MARGIN_READER_ADDRESS='0x983C506D7b09959D32748d8b15bbF6Aeded5Da6f';
const{loadConfig}=require('./dist/config'),{ChainReader}=require('./dist/chain'),{db}=require('./dist/store');
const c=loadConfig(),r=new ChainReader(db,c);
(async()=>{if(!c.enabled||c.required||c.chain.id!==97||!c.ready)throw Error('ALERT_CONFIG_MISMATCH');for(const id of[242,243]){const s=await r.read(id);console.log(JSON.stringify({preflight:'chain-read',orderId:id,block:s.blockNumber,status:s.status,marginRate:s.marginRate,initialDeadline:s.initialDeadline,reader:c.chain.marginReader,required:c.required}));}})().catch(e=>{console.error(e.code||e.message);process.exitCode=1;}).finally(async()=>{r.destroy();await db.$disconnect();});
JS
if [ "$mode" != --apply ]; then printf 'ALERTS243_DEPLOY_READY no live mutation\n'; exit 0; fi
test ! -e "$audit"
python3 <<'PY'
from pathlib import Path
s=Path('/etc/nst-alerts/alerts.env').read_text()
values={k:v.strip().strip('\"\'') for line in s.splitlines() if '=' in line and not line.lstrip().startswith('#') for k,v in [line.split('=',1)]}
assert values.get('ALERTS_MARGIN_READER_ADDRESS')=='0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36','READER_CONFIG_DRIFT'
assert values.get('ALERTS_BINDING_REQUIRED')=='false'
PY
install -d -m 700 "$audit"
cp -a /etc/nst-alerts/alerts.env "$audit/alerts.env.before"
cp "$manifest" "$audit/release.json"
printf '%s\n' "$old" > "$audit/release-before.path"
sha256sum /opt/nst/app/frontend/index.html /opt/feedengine/app/feed-engine/dist/index.html /etc/nginx/sites-enabled/feedengine > "$audit/protected.before.sha256"
python3 - "$audit" <<'PY'
import pathlib,sqlite3,sys,json,hashlib
a=pathlib.Path(sys.argv[1]);src=sqlite3.connect('file:/var/lib/nst-alerts/alerts.db?mode=ro',uri=True);dst=sqlite3.connect(a/'alerts.before.db');src.backup(dst);assert dst.execute('pragma integrity_check').fetchone()[0]=='ok';dst.close();src.close()
processes=[]
for p in pathlib.Path('/proc').iterdir():
 if not p.name.isdigit(): continue
 try:
  cmd=(p/'cmdline').read_bytes();cwd=str((p/'cwd').resolve())
  if b'node' not in cmd or '/opt/nst-alerts/' in cwd or b'/opt/nst-alerts/' in cmd:continue
  if cwd.startswith(('/opt/nst/','/opt/feedengine/')):processes.append({'pid':int(p.name),'start':(p/'stat').read_text().split()[21],'cmdHash':hashlib.sha256(cmd).hexdigest()})
 except (OSError,IndexError):pass
(a/'protected-processes.json').write_text(json.dumps(processes))
print('SQLITE_BACKUP_REOPENED integrity=ok protectedProcesses='+str(len(processes)))
PY
systemctl stop nst-alerts-worker.service nst-alerts-api.service
trap 'code=$?; if [ "$code" != 0 ]; then set +e; systemctl stop nst-alerts-worker.service nst-alerts-api.service; cp -a "$audit/alerts.env.before" /etc/nst-alerts/alerts.env; ln -sfn "$old" /opt/nst-alerts/current; systemctl start nst-alerts-api.service; printf "ALERTS243_FAILED_RESTORED_API worker stopped\n"; fi; exit "$code"' EXIT
python3 <<'PY'
from pathlib import Path
p=Path('/etc/nst-alerts/alerts.env');old=p.read_text();lines=old.splitlines(keepends=True)
selected=[i for i,line in enumerate(lines) if line.startswith('ALERTS_MARGIN_READER_ADDRESS=')]
assert len(selected)==1,'READER_CONFIG_DRIFT'
i=selected[0];assert lines[i].split('=',1)[1].strip().strip('\"\'')=='0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36'
lines[i]=lines[i].replace('0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36','0x983C506D7b09959D32748d8b15bbF6Aeded5Da6f');new=''.join(lines)
assert old!=new
p.write_text(new)
print('ONE_ENV_FIELD_UPDATED bindingRequired=false')
PY
ln -sfn "$release" /opt/nst-alerts/current
date --iso-8601=seconds > "$audit/deployed-at"
systemctl start nst-alerts-api.service nst-alerts-worker.service
for i in $(seq 1 20); do if curl --noproxy '*' -fsS http://127.0.0.1:3012/health > "$audit/health.json"; then break; fi; sleep 1; done
cat "$audit/health.json"
sha256sum -c "$audit/protected.before.sha256"
python3 - "$audit" <<'PY'
import pathlib,sys,json,hashlib
a=pathlib.Path(sys.argv[1]);before=(a/'alerts.env.before').read_text();after=pathlib.Path('/etc/nst-alerts/alerts.env').read_text();assert after.replace('0x983C506D7b09959D32748d8b15bbF6Aeded5Da6f','0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36')==before
for p in json.loads((a/'protected-processes.json').read_text()):
 root=pathlib.Path('/proc')/str(p['pid']);assert root.exists(), 'UNRELATED_PROCESS_CHANGED';assert (root/'stat').read_text().split()[21]==p['start'];assert hashlib.sha256((root/'cmdline').read_bytes()).hexdigest()==p['cmdHash']
print('PROTECTED_CONFIG_AND_PROCESSES_UNCHANGED')
PY
systemctl is-active nst-alerts-api.service nst-alerts-worker.service
printf 'ALERTS243_DEPLOYED contracts/web/keepers unchanged; bindingRequired=false\n'
