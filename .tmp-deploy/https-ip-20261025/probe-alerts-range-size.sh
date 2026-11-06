#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
runuser -u nstalerts -- node <<'JS'
const fs=require('fs'),{PrismaClient}=require('@prisma/client'),{loadConfig}=require('./dist/config');
(async()=>{const dir='/var/lib/nst-alerts/backups',name=fs.readdirSync(dir).filter(x=>/^reliability-preflight-\d+\.db$/.test(x)).sort().at(-1),db=new PrismaClient({datasources:{db:{url:'file:'+dir+'/'+name}}}),c=loadConfig(),row=await db.chainCursor.findFirst({where:{id:{startsWith:'nst:'}}});await db.$disconnect();for(const size of[1000,10000,50000]){const start=Date.now(),r=await fetch('https://bsc-testnet-rpc.publicnode.com',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_getLogs',params:[{address:[c.chain.core,c.chain.feed,c.chain.settlement,c.chain.volume].filter(Boolean),fromBlock:'0x'+(row.blockNumber+1).toString(16),toBlock:'0x'+(row.blockNumber+size).toString(16)}]}),signal:AbortSignal.timeout(10000)}),j=await r.json();console.log(JSON.stringify({size,from:row.blockNumber+1,http:r.status,elapsedMs:Date.now()-start,count:Array.isArray(j.result)?j.result.length:null,error:j.error?.message?.slice(0,130)}));await new Promise(r=>setTimeout(r,1500));}})().catch(()=>{process.exitCode=1;});
JS
