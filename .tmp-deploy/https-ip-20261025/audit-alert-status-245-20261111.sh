#!/bin/bash
set -euo pipefail
readlink -f /opt/nst-alerts/current
systemctl show nst-alerts-api.service nst-alerts-worker.service -p ActiveState -p MainPID -p ExecMainStartTimestamp
curl --noproxy '*' -fsS --max-time 15 http://127.0.0.1:3012/v1/policy
python3 - <<'PY'
import sqlite3,json,hashlib,pathlib
root=pathlib.Path('/opt/nst-alerts/current').resolve()
print(json.dumps({'sourceHashes':{f:hashlib.sha256((root/f).read_bytes()).hexdigest() for f in ['src/api.ts','src/domain.ts','src/jobs.ts','dist/api.js','dist/domain.js','dist/jobs.js']}}))
db=sqlite3.connect('file:/var/lib/nst-alerts/alerts.db?mode=ro',uri=True);db.row_factory=sqlite3.Row
rows=lambda s,args=():[dict(r) for r in db.execute(s,args)]
data={'snapshots':rows('SELECT id,chainId,contract,orderId,buyer,seller,data,blockNumber,updatedAt FROM OrderSnapshot WHERE orderId=245'),
 'tasks':rows('SELECT id,wallet,kind,state,actionable,deadline,payload,createdAt FROM Task WHERE snapshotId LIKE ? ORDER BY createdAt',('%:245',)),
 'deliveries':rows('SELECT o.id,t.wallet,t.kind AS taskKind,c.kind AS channel,o.state,o.phase,o.errorCode,o.providerId,o.attempts,o.dispatchedAt FROM Outbox o JOIN Task t ON t.id=o.taskId LEFT JOIN Channel c ON c.id=o.channelId WHERE t.snapshotId LIKE ? ORDER BY o.createdAt',('%:245',)),
 'channels':rows("SELECT wallet,kind,state,version FROM Channel WHERE lower(wallet) LIKE '%b036' OR lower(wallet) LIKE '%10f4'"),
 'cursors':rows('SELECT * FROM ChainCursor')}
for r in data['snapshots']:r['data']=json.loads(r['data'])
for r in data['tasks']:r['payload']=json.loads(r['payload'])
print(json.dumps({'audit245':data},ensure_ascii=False));db.close()
PY
