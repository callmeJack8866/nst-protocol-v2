#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/releases/20261031-reliability-v1
runuser -u nstalerts -- node <<'JS'
const{loadConfig}=require('./dist/config'),{db}=require('./dist/store'),{ChainReader}=require('./dist/chain');
(async()=>{const base=loadConfig(),c={...base,chain:{...base.chain,rpc:'https://bsc-testnet-rpc.publicnode.com',stateRpc:'https://bsc-testnet-rpc.publicnode.com',batch:50000,intervalMs:1000}},r=new ChainReader(db,c);try{console.log(JSON.stringify({configured:new URL(c.chain.rpc).hostname,actual:new URL(r.provider._getConnection().url).hostname,interval:r.provider.intervalMs}));const row=await db.chainCursor.findFirst({where:{id:{startsWith:'nst:'}}}),start=Date.now();const logs=await r.provider.getLogs({address:[c.chain.core,c.chain.settlement,c.chain.feed,c.chain.volume].filter(Boolean),fromBlock:row.blockNumber+1,toBlock:row.blockNumber+50000});console.log(JSON.stringify({ethersLogs:true,count:logs.length,elapsedMs:Date.now()-start}));}catch(e){console.log(JSON.stringify({ethersLogs:false,code:e.code,short:e.shortMessage,urlHost:e.info?.requestUrl?new URL(e.info.requestUrl).hostname:undefined}));}finally{r.destroy();await db.$disconnect();}})();
JS
