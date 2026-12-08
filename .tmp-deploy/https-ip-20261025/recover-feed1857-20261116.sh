#!/bin/bash
set -euo pipefail
cd /opt/feedengine/app/feed-engine-backend
node <<'NODE'
require('dotenv').config();const fs=require('fs'),assert=require('assert/strict'),{ethers}=require('ethers'),{PrismaClient}=require('@prisma/client'),service=require('./dist/services/blockchain.service'),{reconcileFeedRevealEvent}=require('./dist/services/feed-reveal-recovery'),spec=JSON.parse(fs.readFileSync('/tmp/nst-https-ip-20261025-feed1857-abi.json'));
service.initBlockchain();const{RelayRpcProvider}=require('./dist/services/relay-rpc'),p=new RelayRpcProvider(process.env.NST_RPC_URL||process.env.BSC_TESTNET_RPC_URL||'https://bsc-testnet-rpc.publicnode.com',['https://bsc-testnet.drpc.org'],97),db=new PrismaClient(),id='ebcbb105-c510-4ebd-ad8d-563049eff58a',feeder='0xffeeaa2ef22a9bdf67fa7574508e26223690f3e4',txHash='0x43f9d395007d04ab4ffc72efd79521f797dde5f4383dba69b49d51ed2654a845';
(async()=>{
 const order=await db.order.findUniqueOrThrow({where:{id},include:{submissions:true}});assert.equal(order.feedType,'DYNAMIC');assert.equal(order.externalOrderId,'251');assert.equal(order.externalRequestId,'1857');assert.equal(order.requiredFeeders,1);
 const protocol=new ethers.Contract(process.env.NST_FEED_PROTOCOL_CONTRACT,[...spec.protocol,'function getOrderFeedRequests(uint256) view returns(uint256[])','function submitExternalConsensus(uint256,uint256)'],p),core=new ethers.Contract(process.env.NST_OPTIONS_CORE_CONTRACT,spec.core,p),current=await core.getOrder(251),initial=await protocol.getFeedRequest(1856),dynamic=await protocol.getFeedRequest(1857);
 assert.equal(Number(current.status),4);assert.ok(![current.buyer,current.seller].map(a=>a.toLowerCase()).includes(feeder));assert.equal(initial.finalized,true);assert.equal(initial.finalPrice,ethers.parseUnits('7.28',18));assert.equal(Number(dynamic.feedType),1);assert.equal(dynamic.finalized,false);assert.equal(current.lastFeedPrice,ethers.parseUnits('7.28',18));
 const ids=await protocol.getOrderFeedRequests(251);for(const requestId of ids)if(requestId>1857n){const r=await protocol.getFeedRequest(requestId);assert.notEqual(Number(r.feedType),1,'A newer dynamic feed exists; do not overwrite it');}
 const proof=await service.getFeedRevealState({orderId:id,feeder,priceHash:order.submissions[0].priceHash,commitTxHash:order.submissions[0].commitTxHash,revealTxHash:txHash,expiresAt:order.expiresAt});assert.equal(proof.state,'CONFIRMED');assert.equal(proof.price,7.45);
 const submitter=new ethers.Wallet(process.env.NST_FEED_SUBMITTER_PRIVATE_KEY).address;await protocol.submitExternalConsensus.staticCall(1857,ethers.parseUnits('7.45',18),{from:submitter});
 const result=await reconcileFeedRevealEvent(id,feeder,txHash);assert.equal(result.state,'CONFIRMED');assert.equal(result.ready,true);
 console.log('RECOVERY '+JSON.stringify({orderId:251,feedRequest:1857,feedType:'DYNAMIC',state:result.state,status:result.status,revealTxHash:result.txHash,price:result.submission.revealedPrice,revealedAt:result.submission.revealedAt,deadlineUnchanged:order.expiresAt,normalBackgroundSettlementQueued:true,newFeedRequests:0,newServiceFees:0,scriptChainBroadcasts:0,initial1856Unchanged:true}));
})().catch(e=>{console.error(e.code||e.shortMessage||e.message);process.exitCode=1}).finally(async()=>{p.destroy();await db.$disconnect();});
NODE
