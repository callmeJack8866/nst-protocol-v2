#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
runuser -u nstalerts -- node <<'JS'
const{loadConfig}=require('./dist/config'),{db}=require('./dist/store'),{ChainReader}=require('./dist/chain'),{Interface}=require('ethers'),abi=require('./dist/generated/abi.json');
(async()=>{
 const c=loadConfig(),cursor=await db.chainCursor.findFirst({where:{id:{startsWith:'nst:'}}}),url='https://bsc-testnet-rpc.publicnode.com',addresses=[c.chain.core,c.chain.settlement,c.chain.feed,...(c.chain.volume?[c.chain.volume]:[])];
 const rpc=async(method,params)=>{const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(15000)}),j=await r.json();if(j.error)throw Error(j.error.message);return j.result;};
 for(const count of [10000,50000]){const start=Date.now();try{const logs=await rpc('eth_getLogs',[{address:addresses,fromBlock:'0x'+(cursor.blockNumber+1).toString(16),toBlock:'0x'+(cursor.blockNumber+count).toString(16)}]);console.log(JSON.stringify({range:count,count:logs.length,elapsedMs:Date.now()-start,firstBlock:logs[0]?.blockNumber}));}catch(e){console.log(JSON.stringify({range:count,error:String(e.message).slice(0,120)}));}}
 const iface=new Interface(abi.core),data=iface.encodeFunctionData('getOrder',[232]);
 for(const height of [cursor.blockNumber,parseInt(await rpc('eth_blockNumber',[]),16)-3]){try{const result=await rpc('eth_call',[{to:c.chain.core,data},'0x'+height.toString(16)]);console.log(JSON.stringify({historyGetOrder:true,height,bytes:result.length}));}catch(e){console.log(JSON.stringify({historyGetOrder:false,height,error:String(e.message).slice(0,120)}));}}
 const state={...c,chain:{...c.chain,rpc:url,stateRpc:url}},reader=new ChainReader(db,state);try{const s=await reader.read(232);console.log(JSON.stringify({fullOrderRead:true,status:s.status,block:s.blockNumber}));}catch(e){console.log(JSON.stringify({fullOrderRead:false,code:e.code,short:e.shortMessage||String(e.message).slice(0,120)}));}finally{reader.destroy();await db.$disconnect();}
})().catch(async()=>{await db.$disconnect();process.exitCode=1;});
JS
