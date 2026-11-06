#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
printf 'RELEASE '; readlink -f /opt/nst-alerts/current
sha256sum src/domain.ts src/chain.ts src/jobs.ts dist/domain.js dist/chain.js dist/jobs.js
runuser -u nstalerts -- node <<'JS'
const{loadConfig}=require('./dist/config'),{db}=require('./dist/store'),{ChainReader}=require('./dist/chain');
(async()=>{const c=loadConfig(),r=new ChainReader(db,c);try{
 const saved=await db.orderSnapshot.findFirst({where:{orderId:239}});
 if(saved){const s=JSON.parse(saved.data);console.log(JSON.stringify({stored239:{status:s.status,marginSide:s.marginSide,marginDeadline:s.marginDeadline,startedAt:s.startedAt,price:s.price,marginRate:s.marginRate,requiredMargin:s.requiredMargin,blockNumber:s.blockNumber}}));}
 const tasks=await db.task.findMany({where:{snapshotId:{endsWith:':239'}},orderBy:{createdAt:'desc'},take:8});
 console.log(JSON.stringify({recent239:tasks.map(t=>{const p=JSON.parse(t.payload);return{kind:t.kind,state:t.state,title:p.title,action:p.action,deadline:t.deadline,createdAt:t.createdAt};})}));
 const height=await r.finalizedBlock(),o=await r.core.getOrder(239,{blockTag:height}),risk=r.risk?await r.risk.getMarginRiskSnapshot(239,false,{blockTag:height}):null;
 const fields=['status','marginCallSide','marginCallDeadline','sellerMarginCallDeadline','sellerMaintenanceMarginRate','sellerLiquidationMarginRate','currentMargin','lastFeedPrice'];
 const values=Object.fromEntries(fields.map(k=>[k,String(o[k])]));
 console.log(JSON.stringify({chain239:{block:height,...values,risk:risk?{riskStatus:Number(risk.riskStatus),rate:String(risk.currentMarginRateBp),marginLine:String(risk.marginCallRateBp),liquidationLine:String(risk.liquidationRateBp),deadline:String(risk.marginCallDeadline),required:String(risk.requiredToMarginCallLine)}:null},bindingRequired:c.required}));
}finally{r.destroy();await db.$disconnect();}})().catch(e=>{console.error(JSON.stringify({stage:'margin-alert-inspect',code:e.code||'READ_FAILED'}));process.exitCode=1;});
JS
