#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
runuser -u nstalerts -- node <<'JS'
const {loadConfig}=require('./dist/config'),{PrismaClient}=require('@prisma/client'),{ChainReader,Indexer}=require('./dist/chain'),{Jobs}=require('./dist/jobs');
const c=loadConfig(),live=new PrismaClient();
(async()=>{
 const copy='/var/lib/nst-alerts/backups/diag-reliability-'+Date.now()+'.db';await live.$executeRawUnsafe(`VACUUM INTO '${copy}'`);await live.$disconnect();
 const db=new PrismaClient({datasources:{db:{url:'file:'+copy}}}),r=new ChainReader(db,c),last=[];
 for(const [name,p] of [['logs',r.provider],['state',r.stateProvider]])p.on('debug',e=>{if(e.action==='sendRpcPayload'){const x=e.payload;last.push({provider:name,method:x.method,blockTag:x.method==='eth_call'?x.params?.[1]:x.method==='eth_getLogs'?{from:x.params?.[0]?.fromBlock,to:x.params?.[0]?.toBlock}:undefined});if(last.length>8)last.shift();}});
 const cursor=await db.chainCursor.findFirst({where:{id:{startsWith:'nst:'}}});const height=await r.finalizedBlock();console.log(JSON.stringify({snapshot:copy,cursor,height,lag:height-(cursor?.blockNumber||height)}));
 const jobs=new Jobs(db,c,{send:async()=>{throw Error('DIAG_NO_EXTERNAL_SEND')}},id=>r.read(id));const start=Date.now();
 try{await new Indexer(db,r,jobs).tick();console.log(JSON.stringify({tick:'ok',elapsedMs:Date.now()-start}));}
 catch(e){console.log(JSON.stringify({tick:'failed',elapsedMs:Date.now()-start,code:e.code,short:e.shortMessage,detail:String(e.info?.error?.message||e.error?.message||e.message||'').replace(/https?:\/\/\S+/g,'RPC').slice(0,240),last}));}
 finally{r.destroy();await db.$disconnect();}
})().catch(async e=>{console.log(JSON.stringify({probeFailed:true,code:e.code}));await live.$disconnect();process.exitCode=1;});
JS
