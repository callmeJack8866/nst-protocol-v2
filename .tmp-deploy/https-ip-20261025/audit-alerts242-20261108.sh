#!/bin/bash
set -euo pipefail
readlink -f /opt/nst-alerts/current
systemctl show nst-alerts-api.service nst-alerts-worker.service -p ActiveState -p MainPID
python3 <<'PY'
import json,sqlite3,datetime,pathlib
db=sqlite3.connect('file:/var/lib/nst-alerts/alerts.db?mode=ro',uri=True);db.row_factory=sqlite3.Row
q=lambda sql,args=():[dict(r) for r in db.execute(sql,args).fetchall()]
o={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'cursors':q('select * from ChainCursor'),'heartbeats':q("select * from RateLimit where key like 'worker-%'")}
env={k:v.strip().strip('\"\'') for line in pathlib.Path('/etc/nst-alerts/alerts.env').read_text().splitlines() if '=' in line and not line.lstrip().startswith('#') for k,v in [line.split('=',1)]}
o['config']={k:env.get(k) for k in ['ALERTS_ENABLED','ALERTS_BINDING_REQUIRED','ALERTS_MARGIN_READER_ADDRESS','ALERTS_CONFIRMATIONS','ALERTS_BLOCK_BATCH']}
o['snapshot']=q('select orderId,blockNumber,data from OrderSnapshot where orderId=242')
for r in o['snapshot']:r['data']=json.loads(r['data'])
o['events']=q("select id,blockNumber,canonical,data from ChainEvent where snapshotId like '%:242' order by blockNumber desc limit 24")
for r in o['events']:
 s=json.loads(r.pop('data'));r['state']={k:s.get(k) for k in ['orderId','status','price','feedCycle','feedVerified','marginDeadline','marginSide','observedAt','outcomes']}
o['tasks']=q("select id,wallet,kind,cycle,state,startedAt,deadline,initialAt,createdAt,sourceEventId,payload from Task where snapshotId like '%:242' order by createdAt desc")
for r in o['tasks']:r['payload']=json.loads(r['payload'])
o['deliveries']=q("select o.id,o.taskId,t.wallet,t.kind taskKind,t.cycle,c.kind channel,o.phase,o.state,o.attempts,o.errorCode,o.providerId,o.dispatchedAt,o.availableAt,o.createdAt from Outbox o join Task t on t.id=o.taskId join Channel c on c.id=o.channelId where t.snapshotId like '%:242' order by o.createdAt desc")
o['attempts']=q("select a.* from Attempt a join Outbox o on o.id=a.outboxId join Task t on t.id=o.taskId where t.snapshotId like '%:242' order by a.createdAt desc")
o['channels']=q("select wallet,kind,masked,state,version,verifiedAt from Channel where wallet in (select buyer from OrderSnapshot where orderId=242 union select seller from OrderSnapshot where orderId=242)")
print(json.dumps({'audit242':o}))
PY
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\n'
journalctl -u nst-alerts-worker.service --since '15 minutes ago' -n 25 -o cat --no-pager | sed -n '/^{"service"/p'
