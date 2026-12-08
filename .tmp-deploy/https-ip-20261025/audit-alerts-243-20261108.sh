#!/bin/bash
set -euo pipefail
systemctl show nst-alerts-api.service nst-alerts-worker.service -p ActiveState -p SubState -p MainPID -p ExecMainStartTimestamp -p ExecStart
readlink -f /opt/nst-alerts/current
python3 - <<'PY'
import sqlite3,json, pathlib,urllib.parse
env={}
for line in pathlib.Path('/etc/nst-alerts/alerts.env').read_text().splitlines():
 if '=' in line and not line.lstrip().startswith('#'):
  key,value=line.split('=',1);env[key.strip()]=value.strip().strip('"').strip("'")
keys=['ALERTS_ENABLED','ALERTS_BINDING_REQUIRED','ALERTS_CHAIN_ID','ALERTS_CORE_ADDRESS','ALERTS_SETTLEMENT_ADDRESS','ALERTS_FEED_ADDRESS','ALERTS_VOLUME_ADDRESS','ALERTS_MARGIN_READER_ADDRESS','ALERTS_START_BLOCK','ALERTS_CONFIRMATIONS','ALERTS_BLOCK_BATCH','ALERTS_RPC_INTERVAL_MS','PUBLIC_WEB_URL']
print(json.dumps({'config':{k:env.get(k) for k in keys},'rpcHosts':{k:urllib.parse.urlsplit(env.get(k,'')).hostname for k in ['ALERTS_RPC_URL','ALERTS_STATE_RPC_URL']}},ensure_ascii=False))
db=sqlite3.connect('file:/var/lib/nst-alerts/alerts.db?mode=ro',uri=True);db.row_factory=sqlite3.Row
def rows(sql,args=()):return [dict(r) for r in db.execute(sql,args)]
data={
 'channels':rows('SELECT id,wallet,kind,masked,state,version,verifiedAt FROM Channel WHERE lower(wallet) LIKE ? ORDER BY kind',('%b036',)),
 'snapshots':rows('SELECT * FROM OrderSnapshot WHERE orderId IN (242,243) ORDER BY orderId'),
 'events':rows('SELECT id,blockNumber,blockHash,canonical,data FROM ChainEvent WHERE snapshotId LIKE ? ORDER BY blockNumber',('%:243',)),
 'tasks':rows('SELECT * FROM Task WHERE snapshotId LIKE ? ORDER BY createdAt',('%:243',)),
 'outbox':rows('SELECT o.id,o.taskId,o.channelId,c.kind,c.masked,o.phase,o.state,o.availableAt,o.dispatchedAt,o.attempts,o.errorCode,o.providerId,o.createdAt FROM Outbox o JOIN Task t ON t.id=o.taskId LEFT JOIN Channel c ON c.id=o.channelId WHERE t.snapshotId LIKE ? ORDER BY o.createdAt',('%:243',)),
 'attempts':rows('SELECT a.* FROM Attempt a JOIN Outbox o ON o.id=a.outboxId JOIN Task t ON t.id=o.taskId WHERE t.snapshotId LIKE ? ORDER BY a.createdAt',('%:243',)),
 'cursors':rows('SELECT id,blockNumber,blockHash FROM ChainCursor'),
 'heartbeats':rows("SELECT * FROM RateLimit WHERE key LIKE 'worker-%'")
}
for name in ['snapshots','events']:
 for row in data[name]:
  try:row['data']=json.loads(row['data'])
  except Exception:pass
print(json.dumps({'audit243':data},ensure_ascii=False));db.close()
PY
journalctl -u nst-alerts-worker.service --since '4 hours ago' -n 100 -o cat --no-pager
