#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/releases/20261031-reliability-v1
runuser -u nstalerts -- node <<'JS'
const fs=require('fs'),{loadConfig}=require('./dist/config'),{PrismaClient}=require('@prisma/client'),{ChainReader,Indexer}=require('./dist/chain'),{Jobs}=require('./dist/jobs');
(async()=>{
 const dir='/var/lib/nst-alerts/backups',name=fs.readdirSync(dir).filter(x=>/^reliability-preflight-\d+\.db$/.test(x)).sort().at(-1),db=new PrismaClient({datasources:{db:{url:'file:'+dir+'/'+name}}}),base=loadConfig(),c={...base,chain:{...base.chain,rpc:'https://bsc-testnet-rpc.publicnode.com',stateRpc:'https://bsc-testnet-rpc.publicnode.com',batch:50000,intervalMs:1000}},r=new ChainReader(db,c),last=[];
 r.provider.on('debug',e=>{if(e.action==='sendRpcPayload'){last.push({method:e.payload.method,block:e.payload.method==='eth_call'?e.payload.params?.[1]:e.payload.method==='eth_getLogs'?{from:e.payload.params?.[0]?.fromBlock,to:e.payload.params?.[0]?.toBlock}:undefined});if(last.length>5)last.shift();}});
 const j=new Jobs(db,c,{send:async()=>{throw Error('NO_SEND')}},id=>r.read(id)),ix=new Indexer(db,r,j);
 try{const start=Date.now();let failures=0;for(let i=0;i<60;i++){try{const p=await ix.tick();failures=0;console.log(JSON.stringify({copy:name,iteration:i,...p}));if(!p.behind){console.log('PREFLIGHT_CAUGHT_UP_NO_SEND');return;}}catch(e){failures++;console.log(JSON.stringify({preflightRetry:true,code:e.code,retryMs:Math.min(30000,2000*2**failures)}));await new Promise(r=>setTimeout(r,Math.min(30000,2000*2**failures)));}if(Date.now()-start>180000)throw Error('PREFLIGHT_TIME_BUDGET');}}
 catch(e){let detail='';try{const body=e.response?.bodyText||e.info?.responseBody||'';const parsed=JSON.parse(body);detail=String(parsed.error?.message||parsed.message||'').replace(/https?:\/\/\S+/g,'RPC').slice(0,160);}catch{}console.log(JSON.stringify({failed:true,code:e.code,short:e.shortMessage,detail,last}));process.exitCode=1;}
 finally{r.destroy();await db.$disconnect();}
})().catch(()=>{console.error('PREFLIGHT_RESUME_FAILED');process.exitCode=1;});
JS
