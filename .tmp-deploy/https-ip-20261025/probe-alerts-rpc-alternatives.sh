#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
runuser -u nstalerts -- node <<'JS'
const{loadConfig}=require('./dist/config'),{db}=require('./dist/store'),{Interface}=require('ethers'),abi=require('./dist/generated/abi.json');
(async()=>{const c=loadConfig(),row=await db.chainCursor.findFirst({where:{id:{startsWith:'nst:'}}}),from=row.blockNumber+1,data=new Interface(abi.core).encodeFunctionData('getOrder',[232]);
const urls=[['bnb-alt','https://bsc-testnet.bnbchain.org'],['bnb-pre','https://bsc-prebsc-dataseed.bnbchain.org'],['blast','https://bsc-testnet.public.blastapi.io'],['onfinality','https://bnb-testnet.api.onfinality.io/public'],['blockpi','https://bsc-testnet.blockpi.network/v1/rpc/public'],['publicnode','https://bsc-testnet-rpc.publicnode.com']];
await Promise.all(urls.map(async([label,url])=>{const out={label};for(const[method,params]of[['eth_chainId',[]],['eth_getLogs',[{address:[c.chain.core,c.chain.settlement,c.chain.feed,c.chain.volume].filter(Boolean),fromBlock:'0x'+from.toString(16),toBlock:'0x'+(from+999).toString(16)}]],['eth_call',[{to:c.chain.core,data},'0x'+row.blockNumber.toString(16)]]]){try{const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(8000)}),j=await r.json();out[method]={http:r.status,success:j.result!==undefined,value:method==='eth_chainId'?j.result:Array.isArray(j.result)?j.result.length:typeof j.result==='string'?j.result.length:null,error:j.error?.message?.slice(0,90)};}catch{out[method]={failed:true};}}console.log(JSON.stringify(out));}));await db.$disconnect();})().catch(async()=>{await db.$disconnect();process.exitCode=1;});
JS
