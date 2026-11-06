#!/bin/bash
set -euo pipefail
audit=/var/backups/nst-margin-alerts-20261104
test "$(readlink -f /opt/nst-alerts/current)" = /opt/nst-alerts/releases/20261104-margin-alerts-v1
cd /opt/nst-alerts/current
sha256sum -c "$audit/published.sha256"
sha256sum -c "$audit/protected.before.sha256"
runuser -u nstalerts -- env MARGIN_ALERT_DEPLOYED_AT="$(cat "$audit/deployed-at")" node <<'JS'
const fs=require('fs'),assert=require('assert/strict'),{loadConfig}=require('./dist/config'),{db}=require('./dist/store'),{ChainReader}=require('./dist/chain'),{deriveIntents,renderMessage}=require('./dist/domain');
(async()=>{const c=loadConfig(),r=new ChainReader(db,c);try{
const old=JSON.parse(fs.readFileSync('/tmp/nst-margin-alerts-delivered-before.json','utf8'));
for(const item of old){const row=await db.outbox.findUnique({where:{id:item.id},select:{id:true,state:true,attempts:true,providerId:true}});assert.deepEqual(row,item);}
const s=await r.read(239);assert.equal(s.marginWindowSeconds,43200);assert.equal(s.marginDeadline,1793744180);
const p=deriveIntents({...s,status:4}, {...s,feedVerified:true},c.web,'read-only-preview').find(x=>x.kind==='feed'&&x.wallet===s.buyer).payload;
assert.equal(p.deadline,s.marginDeadline);assert.ok(p.action.includes('12小时'));assert.ok(!renderMessage(p,'initial').includes('链上未设置该步骤截止时间'));
const tasks=await db.task.findMany({where:{snapshotId:{endsWith:':239'}},select:{id:true}});
const auditRows=await db.outbox.findMany({where:{taskId:{in:tasks.map(t=>t.id)},dispatchedAt:{gte:new Date(process.env.MARGIN_ALERT_DEPLOYED_AT)}},select:{state:true,attempts:true}});
assert.equal(auditRows.length,0);
console.log(JSON.stringify({oldDeliveriesPreserved:old.length,order239:{chainRead:true,block:s.blockNumber,window:s.marginWindowSeconds,deadline:s.marginDeadline,buyerWarningHasTwelveHours:true,buyerDeadlineMatches:true,oldOrderResent:false},bindingRequired:c.required,noTransactions:true}));
}finally{r.destroy();await db.$disconnect();}})().catch(e=>{console.error(JSON.stringify({stage:'margin-alert-audit',code:e.code||e.name||'FAILED'}));process.exitCode=1;});
JS
systemctl is-active nst-alerts-api.service nst-alerts-worker.service
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\nMARGIN_ALERTS_AUDIT_VERIFIED\n'
