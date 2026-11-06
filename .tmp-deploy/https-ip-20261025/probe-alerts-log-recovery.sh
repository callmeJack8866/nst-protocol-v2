#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
runuser -u nstalerts -- node <<'JS'
const{loadConfig}=require('./dist/config'),{db}=require('./dist/store'),{Interface}=require('ethers'),abi=require('./dist/generated/abi.json');
(async()=>{
 const c=loadConfig(),cursor=await db.chainCursor.findFirst({where:{id:{startsWith:'nst:'}}}),from=cursor.blockNumber+1;
 const addresses=[c.chain.core,c.chain.settlement,c.chain.feed,...(c.chain.volume?[c.chain.volume]:[])];
 const topics=[...new Set([abi.core,abi.settlement,abi.feed,...(c.chain.volume?[abi.volume]:[])].flatMap(a=>new Interface(a).fragments.filter(f=>f.type==='event').map(f=>f.topicHash)))];
 const trials=[['logs-all',c.chain.rpc,{address:addresses,fromBlock:'0x'+from.toString(16),toBlock:'0x'+(from+99).toString(16)}],['logs-single',c.chain.rpc,{address:addresses[0],fromBlock:'0x'+from.toString(16),toBlock:'0x'+(from+99).toString(16)}],['logs-topics',c.chain.rpc,{address:addresses,topics:[topics],fromBlock:'0x'+from.toString(16),toBlock:'0x'+(from+999).toString(16)}],['state-logs',c.chain.stateRpc,{address:addresses,topics:[topics],fromBlock:'0x'+from.toString(16),toBlock:'0x'+(from+99).toString(16)}],['publicnode-logs','https://bsc-testnet-rpc.publicnode.com',{address:addresses,topics:[topics],fromBlock:'0x'+from.toString(16),toBlock:'0x'+(from+999).toString(16)}]];
 await Promise.all(trials.map(async([label,url,filter])=>{const start=Date.now();try{const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_getLogs',params:[filter]}),signal:AbortSignal.timeout(10000)}),v=await r.json();console.log(JSON.stringify({label,http:r.status,elapsedMs:Date.now()-start,count:Array.isArray(v.result)?v.result.length:null,error:v.error?{code:v.error.code,message:String(v.error.message).slice(0,120)}:null}));}catch{console.log(JSON.stringify({label,failed:true,elapsedMs:Date.now()-start}));}}));
 await db.$disconnect();
})().catch(async()=>{await db.$disconnect();process.exitCode=1;});
JS
