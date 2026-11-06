#!/bin/bash
set -euo pipefail
audit=/var/backups/nst-alerts-reliability-20261031
test "$(readlink -f /opt/nst-alerts/current)" = /opt/nst-alerts/releases/20261031-reliability-v2
cd /opt/nst-alerts/current
sha256sum -c /tmp/nst-https-ip-20261025-alerts-reliability-service.sha256 | tail -3
runuser -u nstalerts -- node <<'JS'
const{loadConfig}=require('./dist/config'),{db}=require('./dist/store'),{ChainReader}=require('./dist/chain');
(async()=>{const c=loadConfig(),r=new ChainReader(db,c);try{const cursor=await db.chainCursor.findFirst({where:{id:{startsWith:'nst:'}}}),head=await r.finalizedBlock(),b=await r.provider.getBlock(cursor.blockNumber);if(cursor.blockHash!==b.hash)throw Error('CANONICAL_CURSOR_MISMATCH');const tasks=await db.task.findMany({where:{snapshotId:{endsWith:':232'}},select:{id:true}}),outbox=await db.outbox.findMany({where:{taskId:{in:tasks.map(x=>x.id)}},select:{state:true,attempts:true,providerId:true}});console.log(JSON.stringify({cursorBlock:cursor.blockNumber,confirmedHead:head,lag:head-cursor.blockNumber,canonicalHashVerified:true,required:c.required,rpcHost:new URL(c.chain.rpc).hostname,rpcIntervalMs:c.chain.intervalMs,channels:await db.channel.count(),order232:{tasks:tasks.length,outbox},heartbeats:await db.rateLimit.findMany({where:{key:{startsWith:'worker-'}},select:{key:true,count:true,expiresAt:true}})}));}finally{r.destroy();await db.$disconnect();}})().catch(()=>{console.error('RELIABILITY_AUDIT_FAILED');process.exitCode=1;});
JS
cd /opt/nst/app/frontend
sha256sum -c /tmp/nst-https-ip-20261025-alerts-reliability-frontend.sha256
sha256sum -c "$audit/nginx.before.sha256"
systemctl is-active nst-alerts-api.service nst-alerts-worker.service
journalctl -u nst-alerts-worker.service --since "$(cat "$audit/deployed-at")" --no-pager -o cat | awk '/"stage":/{print}' | tail -8
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\n'
