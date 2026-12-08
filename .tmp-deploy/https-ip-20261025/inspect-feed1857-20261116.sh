#!/bin/bash
set -euo pipefail
sudo -u ubuntu pm2 jlist | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>console.log(JSON.stringify(JSON.parse(s).map(p=>({name:p.name,pid:p.pid,status:p.pm2_env.status,restarts:p.pm2_env.restart_time,cwd:p.pm2_env.pm_cwd})))));'
cd /opt/feedengine/app/feed-engine-backend
node <<'NODE'
const fs=require('fs');require('dotenv').config();const{PrismaClient}=require('@prisma/client'),db=new PrismaClient();
const id='ebcbb105-c510-4ebd-ad8d-563049eff58a';
const safe=s=>s.replace(/0x[a-fA-F0-9]{130}/g,'[SIGNATURE]').replace(/https?:\/\/[^\s"'<>]+/g,u=>{try{return new URL(u).origin+'/[path]'}catch{return'[URL]'}});
(async()=>{
 const rows=await db.$transaction(async tx=>{await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');return tx.order.findMany({where:{OR:[{id},{externalOrderId:'251'},{externalRequestId:'1857'}]},orderBy:{createdAt:'desc'},select:{id:true,status:true,symbol:true,feedType:true,sourceProtocol:true,externalOrderId:true,externalRequestId:true,requiredFeeders:true,consensusThreshold:true,specialConditions:true,finalPrice:true,createdAt:true,expiresAt:true,updatedAt:true,settledAt:true,txHash:true,submissions:{select:{id:true,priceHash:true,commitTxHash:true,committedAt:true,revealedPrice:true,revealTxHash:true,revealedAt:true,salt:true,feeder:{select:{address:true}}}},webhookDeliveries:{select:{id:true,status:true,attempts:true,lastError:true}}}});});
 for(const o of rows){for(const s of o.submissions){s.saltPresent=Boolean(s.salt);delete s.salt;}console.log('ORDER '+JSON.stringify(o));}
 for(const file of['/home/ubuntu/.pm2/logs/feedengine-backend-error.log','/home/ubuntu/.pm2/logs/feedengine-backend-out.log']){
  const st=fs.statSync(file),n=Math.min(st.size,5*1024*1024),buf=Buffer.alloc(n),fd=fs.openSync(file,'r');try{fs.readSync(fd,buf,0,n,st.size-n);}finally{fs.closeSync(fd);}const lines=buf.toString().split('\n');let hits=[];for(let i=0;i<lines.length;i++)if(/Reveal price error|ebcbb105|1857\b/.test(lines[i]))hits.push(i);const keep=new Set();for(const i of hits.slice(-18))for(let j=Math.max(0,i-2);j<Math.min(lines.length,i+32);j++)keep.add(j);console.log('LOG '+file+' '+safe([...keep].sort((a,b)=>a-b).map(i=>lines[i]).join('\n')));
 }
 console.log('CONFIG '+JSON.stringify({relayerConfigured:!!process.env.BACKEND_PRIVATE_KEY,chainId:process.env.TARGET_CHAIN_ID||process.env.CHAIN_ID,rpcOrigin:new URL(process.env.CHAIN_RPC_URL||process.env.BSC_RPC_URL||'https://bsc-testnet-rpc.publicnode.com').origin,feedConsensus:process.env.FEED_CONSENSUS_CONTRACT,nstCore:process.env.NST_OPTIONS_CORE_CONTRACT,nstProtocol:process.env.NST_FEED_PROTOCOL_CONTRACT}));
})().catch(e=>{console.error(safe(e.message));process.exitCode=1}).finally(()=>db.$disconnect());
NODE
curl --noproxy '*' -fsS --max-time 10 http://127.0.0.1:3001/health
