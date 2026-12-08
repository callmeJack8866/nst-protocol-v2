#!/bin/bash
set -euo pipefail
python3 - <<'PY'
import sqlite3,json,hashlib,pathlib
root=pathlib.Path('/opt/nst-alerts/current').resolve()
files=['src/'+n+'.ts' for n in ['api','domain','jobs','chain']]+['dist/'+n+'.js' for n in ['api','domain','jobs','chain']]
db=sqlite3.connect('file:/var/lib/nst-alerts/alerts.db?mode=ro',uri=True);db.row_factory=sqlite3.Row
rows=lambda q,args=():[dict(r) for r in db.execute(q,args)]
s=rows('SELECT id,blockNumber,data FROM OrderSnapshot WHERE chainId=97 AND orderId=255');assert len(s)==1
def snapshot(r):
 d=json.loads(r['data']);return {k:d.get(k) for k in ('orderId','blockNumber','status','exerciseRequested','exerciseRequestAt','exerciseDeadline','finalDeadline','observedAt','startedAt')}
tasks=rows("SELECT id, sourceEventId, state, deadline, remindAt, payload FROM Task WHERE snapshotId=? AND kind='exercise'",(s[0]['id'],))
for t in tasks:
 t['payload']=json.loads(t['payload']);t['source']=[snapshot(r) for r in rows('SELECT data FROM ChainEvent WHERE id=? AND canonical=1',(t['sourceEventId'],))]
 t['deliveries']=rows('SELECT c.kind AS channel,o.phase,o.state,o.attempts,o.dispatchedAt FROM Outbox o LEFT JOIN Channel c ON c.id=o.channelId WHERE o.taskId=?',(t['id'],))
print(json.dumps({'release':str(root),'sourceHashes':{f:hashlib.sha256((root/f).read_bytes()).hexdigest() for f in files},'snapshot':snapshot(s[0]),'tasks':tasks},ensure_ascii=False));db.close()
PY
