#!/bin/bash
set -euo pipefail
tag=exercise-deadline-255-20261122
audit=/var/backups/nst-$tag
test "$(readlink -f /opt/nst-alerts/current)" = /opt/nst-alerts/releases/20261122-exercise-deadline255-v1
systemctl show nst-alerts-api.service nst-alerts-worker.service -p ActiveState -p MainPID -p ExecMainStartTimestamp
sha256sum -c "$audit/protected.sha256"
python3 - "$audit" <<'PY'
import json,sqlite3,pathlib,sys,hashlib,datetime,time,urllib.request
a=pathlib.Path(sys.argv[1]);m=json.loads((a/'release.json').read_text())
for f in m['alerts']:assert hashlib.sha256((pathlib.Path(m['release'])/f['file']).read_bytes()).hexdigest()==f['after']
for f in m['frontAfter']:assert hashlib.sha256((pathlib.Path('/opt/nst/app/frontend')/f['file']).read_bytes()).hexdigest()==f['sha256']
live=sqlite3.connect('file:/var/lib/nst-alerts/alerts.db?mode=ro',uri=True);old=sqlite3.connect('file:'+str(a/'alerts.before.db')+'?mode=ro',uri=True)
sql="SELECT o.id,o.state,o.attempts,o.providerId,o.dispatchedAt FROM Outbox o JOIN Task t ON t.id=o.taskId WHERE t.snapshotId LIKE '%:255' ORDER BY o.id"
assert live.execute(sql).fetchall()==old.execute(sql).fetchall(),'UNEXPECTED_255_RESEND_OR_MUTATION'
row=live.execute("SELECT state,deadline,payload FROM Task WHERE snapshotId LIKE '%:255' AND kind='exercise'").fetchone()
assert row and row[0]=='completed' and row[1]==1795122092000 and json.loads(row[2])['deadlineType']=='seller_exercise_feed'
assert live.execute('select name,sql from sqlite_master where type=\'table\' order by name').fetchall()==old.execute('select name,sql from sqlite_master where type=\'table\' order by name').fetchall()
deployed=int(datetime.datetime.fromisoformat((a/'deployed-at').read_text().strip()).timestamp()*1000)
keys=['worker-process-heartbeat','worker-sync-heartbeat','worker-delivery-heartbeat','worker-telegram-heartbeat']
beats=[]
for _ in range(45):
 beats=live.execute('select key,count,expiresAt from RateLimit where key in (?,?,?,?)',keys).fetchall()
 # TTLs can exceed the restart instant; require all stage expirations to have
 # advanced beyond their backed-up values, not merely systemd liveness.
 previous=dict((k,t) for k,c,t in old.execute('select key,count,expiresAt from RateLimit where key in (?,?,?,?)',keys))
 if len(beats)==4 and all(t>previous.get(k,0) for k,c,t in beats):break
 time.sleep(1)
assert len(beats)==4 and all(t>previous.get(k,0) for k,c,t in beats),'WORKER_STAGE_NOT_ADVANCING'
with urllib.request.urlopen('http://127.0.0.1:3012/v1/policy',timeout=10) as r:p=json.load(r)
assert p['ready'] and p['workerHealthy'] and p['enabled'] and not p['required'],p
print(json.dumps({'verification':'live-exercise-deadline255','required':p['required'],'workerHealthy':p['workerHealthy'],'syncLagBlocks':p['syncLagBlocks'],'allFourStageHeartbeatsAdvanced':True,'historical255DeliveriesUnchanged':True,'databaseSchemaUnchanged':True,'realMessagesResent':0},ensure_ascii=True))
live.close();old.close()
PY
code=$(curl --noproxy '*' -sS --max-time 10 -o "$audit/unauth.json" -w '%{http_code}' https://165.154.40.91/nst-api/v1/orders/97/255)
test "$code" = 401
python3 - "$audit/unauth.json" <<'PY'
import json,sys
assert json.load(open(sys.argv[1]))['code']=='AUTH_REQUIRED';print('PUBLIC_ORDER_RECORDS_STILL_REQUIRE_WALLET_AUTH')
PY
sudo -u ubuntu pm2 jlist | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>console.log(JSON.stringify(JSON.parse(s).map(p=>({name:p.name,pid:p.pid,status:p.pm2_env.status})).sort((a,b)=>a.name.localeCompare(b.name)))));' > "$audit/pm2.verified"
cmp "$audit/pm2.before" "$audit/pm2.verified"
echo EXERCISE_DEADLINE_255_LIVE_VERIFIED
