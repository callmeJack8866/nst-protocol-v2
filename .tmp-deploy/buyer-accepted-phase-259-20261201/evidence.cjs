const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {JsonRpcProvider,FetchRequest,Contract,Interface,zeroPadValue,toBeHex}=require('ethers');
const abi=require('../../services/trade-alerts/src/generated/abi.json');
const address=require('../../deployed-addresses.bscTestnet.uups.json').OptionsCore;
const f=new FetchRequest('https://bsc-testnet-rpc.publicnode.com');f.timeout=6000;f.setThrottleParams({maxAttempts:1});
const p=new JsonRpcProvider(f,97,{staticNetwork:true,batchMaxCount:1});
(async()=>{
 assert.equal(BigInt(await p.send('eth_chainId',[])),97n);const core=new Contract(address,abi.core,p),head=await p.getBlock('latest'),id=259;
 const order=await core.getOrder(id,{blockTag:head.number});assert.equal(order.orderId,259n);
 const time=Number(order.matchedAt);assert.ok(time>0&&time<head.timestamp);
 // Binary search the acceptance timestamp, then search only the few same-second blocks for this order.
 let low=head.number-800000,high=head.number;assert.ok((await p.getBlock(low)).timestamp<time);
 while(low<high){const mid=Math.floor((low+high)/2),b=await p.getBlock(mid);if(b.timestamp<time)low=mid+1;else high=mid;}
 const event=core.interface.getEvent('InitialFeedRequired');
 const logs=await p.getLogs({address,topics:[event.topicHash,zeroPadValue(toBeHex(id),32)],fromBlock:low,toBlock:low+7});
 const log=logs.find(x=>Number(core.interface.parseLog(x).args.timestamp)===time);assert.ok(log,'confirmed acceptance event');
 const [tx,receipt]=await Promise.all([p.getTransaction(log.transactionHash),p.getTransactionReceipt(log.transactionHash)]);
 const call=new Interface(['function acceptQuote(uint256)']).parseTransaction({data:tx.data,value:tx.value});
 assert.equal(call?.name,'acceptQuote');assert.equal(tx.to.toLowerCase(),address.toLowerCase());assert.equal(tx.from.toLowerCase(),order.buyer.toLowerCase());assert.equal(receipt.status,1);assert.equal(receipt.blockHash,log.blockHash);
 const evt=core.interface.parseLog(log).args;assert.equal(Number(evt.orderId),id);assert.equal(String(evt.buyer).toLowerCase(),tx.from.toLowerCase());
 let historical=null;
 for(const url of ['https://bsc-testnet-rpc.publicnode.com','https://data-seed-prebsc-1-s1.bnbchain.org:8545/']){
  const request=new FetchRequest(url);request.timeout=4500;request.setThrottleParams({maxAttempts:1});const reader=new JsonRpcProvider(request,97,{staticNetwork:true,batchMaxCount:1});
  try{const c=new Contract(address,abi.core,reader);const [before,after]=await Promise.all([c.getOrder(id,{blockTag:log.blockNumber-1}),c.getOrder(id,{blockTag:log.blockNumber})]);historical={before:Number(before.status),after:Number(after.status)};break;}
  catch(e){console.log('archival state skipped: '+(e.shortMessage??e.message));}finally{reader.destroy();}
 }
 const out={chainId:97,orderId:id,quoteId:Number(call.args[0]),acceptanceTransaction:tx.hash,confirmedEvent:'InitialFeedRequired',blockNumber:log.blockNumber,acceptedAt:time,
   historical,phaseFromAcceptance:'WAITING_INITIAL_FEED',statusNow:Number(order.status),readHead:head.number,chainWrites:0};
 if(historical){assert.ok([0,1].includes(historical.before));assert.equal(historical.after,3);}assert.equal(out.statusNow,10);
 fs.writeFileSync(path.join(__dirname,'chain-evidence.json'),JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out));
})().catch(e=>{console.error(e.shortMessage??e.message);process.exitCode=1;}).finally(()=>p.destroy());
