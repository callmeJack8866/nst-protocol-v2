#!/bin/bash
set -euo pipefail
test "${1:-}" = 0xFd6D2ee40c52880BA6f23423e39cea5011a46A5A
systemctl stop nst-alerts-worker.service
trap 'systemctl start nst-alerts-worker.service' EXIT
cd /opt/nst-alerts/current
runuser -u nstalerts -- node scripts/backup.cjs
runuser -u nstalerts -- node --dns-result-order=ipv4first -e 'const expected=process.argv[1].toLowerCase(),c=require("./dist/config").loadConfig(),{db}=require("./dist/store"),{ChainReader}=require("./dist/chain");const r=new ChainReader(db,c);(async()=>{try{const wallets=await db.wallet.findMany();if(wallets.length!==1||wallets[0].address!==expected||await db.task.count()!==0||await db.outbox.count()!==0)throw Error("CHECKPOINT_REQUIRES_UNUSED_ACCEPTANCE_DB");const id=`nst:${c.chain.id}:${c.chain.core.toLowerCase()}`,previous=await db.chainCursor.findUnique({where:{id}}),height=await r.finalizedBlock(),block=await r.provider.getBlock(height),state=await r.stateProvider.getBlock(height);if(block.hash!==state.hash)throw Error("RPC_BLOCK_MISMATCH");await db.chainCursor.upsert({where:{id},create:{id,blockNumber:height,blockHash:block.hash},update:{blockNumber:height,blockHash:block.hash}});console.log(JSON.stringify({acceptanceInitialization:true,previousCursor:previous?.blockNumber,newCursor:height,chainId:c.chain.id,confirmedBlocks:c.chain.confirmations,tasks:0,outbox:0,channelsUntouched:true}));}finally{await db.$disconnect();r.destroy();}})().catch(()=>{console.error("CHECKPOINT_NOT_APPLIED");process.exitCode=1;})' "$1"
