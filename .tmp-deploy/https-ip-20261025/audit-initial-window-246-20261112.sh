#!/bin/bash
set -euo pipefail
python3 - <<'PY'
import sqlite3,json
db=sqlite3.connect('file:/var/lib/nst-alerts/alerts.db?mode=ro',uri=True);db.row_factory=sqlite3.Row
q=lambda sql,args=():[dict(r) for r in db.execute(sql,args)]
s=q('select id,chainId,contract,orderId,buyer,seller,data,blockNumber,updatedAt from OrderSnapshot where orderId=246')
events=q("select id,blockNumber,blockHash,canonical,data from ChainEvent where snapshotId like '%:246' order by blockNumber")
for r in s+events:r['data']=json.loads(r['data'])
print(json.dumps({'snapshots':s,'events':events},ensure_ascii=True));db.close()
PY
systemctl show nst-alerts-api.service nst-alerts-worker.service -p ActiveState -p MainPID
