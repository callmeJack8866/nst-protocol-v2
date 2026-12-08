#!/bin/bash
set -euo pipefail
audit=/var/backups/nst-alerts243-20261108-v2
test "$(readlink -f /opt/nst-alerts/current)" = /opt/nst-alerts/releases/20261108-alerts243-v1
systemctl show nst-alerts-api.service nst-alerts-worker.service -p ActiveState -p SubState -p MainPID
sha256sum -c "$audit/protected.before.sha256"
python3 - "$audit" <<'PY'
import json,sys,pathlib,sqlite3,datetime,hashlib
a=pathlib.Path(sys.argv[1]);m=json.loads((a/'release.json').read_text())
for f in m['files']:assert hashlib.sha256((pathlib.Path(m['release'])/f['path']).read_bytes()).hexdigest()==f['after']
env=pathlib.Path('/etc/nst-alerts/alerts.env').read_text();before=(a/'alerts.env.before').read_text();assert env.replace(m['reader']['after'],m['reader']['before'])==before
values={k:v.strip().strip('\"\'') for line in env.splitlines() if '=' in line and not line.lstrip().startswith('#') for k,v in [line.split('=',1)]};assert values.get('ALERTS_BINDING_REQUIRED')=='false'
db=sqlite3.connect('file:/var/lib/nst-alerts/alerts.db?mode=ro',uri=True);db.row_factory=sqlite3.Row
q=lambda sql,args=():[dict(r) for r in db.execute(sql,args).fetchall()]
o={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'reader':m['reader']['after'],'required':False,'cursors':q('select * from ChainCursor'),'heartbeats':q("select * from RateLimit where key like 'worker-%'")}
o['replayProgress']=q('select count(*) eventCount,max(blockNumber) lastEventBlock from ChainEvent where blockNumber>141364560 and canonical=1')
o['snapshot']=q('select orderId,blockNumber,data from OrderSnapshot where orderId=243')
for r in o['snapshot']:r['data']=json.loads(r['data'])
o['events']=q("select id,blockNumber,canonical,data from ChainEvent where snapshotId like '%:243' order by blockNumber")
for r in o['events']:
 s=json.loads(r.pop('data'));r['state']={k:s.get(k) for k in ['orderId','status','strike','initialDeadline','cancellationReason','cancellationTransaction','outcomes']}
o['tasks']=q("select id,wallet,kind,state,deadline,sourceEventId,payload from Task where snapshotId like '%:243' order by createdAt")
for r in o['tasks']:r['payload']=json.loads(r['payload'])
o['deliveries']=q("select o.id,t.wallet,t.kind taskKind,c.kind channel,o.phase,o.state,o.attempts,o.errorCode,o.providerId,o.dispatchedAt,o.availableAt from Outbox o join Task t on t.id=o.taskId join Channel c on c.id=o.channelId where t.snapshotId like '%:243' order by o.createdAt")
o['attempts']=q("select a.* from Attempt a join Outbox o on o.id=a.outboxId join Task t on t.id=o.taskId where t.snapshotId like '%:243' order by a.createdAt")
o['channels']=q("select wallet,kind,masked,state,version from Channel where wallet like '%b036'")
o['protectedProcesses']=[]
for p in json.loads((a/'protected-processes.json').read_text()):
 root=pathlib.Path('/proc')/str(p['pid']);ok=root.exists() and (root/'stat').read_text().split()[21]==p['start'] and hashlib.sha256((root/'cmdline').read_bytes()).hexdigest()==p['cmdHash'];o['protectedProcesses'].append({'pid':p['pid'],'unchanged':ok});assert ok
print(json.dumps({'verify243':o},ensure_ascii=False))
PY
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\n'
journalctl -u nst-alerts-worker.service --since "$(cat "$audit/deployed-at")" -n 12 -o cat --no-pager | sed -n '/^{"service"/p'
