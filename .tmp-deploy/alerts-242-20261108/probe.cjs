const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{JsonRpcProvider,FetchRequest,Contract,Interface,formatUnits}=require('ethers');
const root=path.resolve(__dirname,'../..'),a=require(path.join(root,'deployed-addresses.bscTestnet.uups.json')),abi=require(path.join(root,'services/trade-alerts/src/generated/abi.json'));
const req=new FetchRequest('https://bsc-testnet-rpc.publicnode.com');req.timeout=10000;const p=new JsonRpcProvider(req,97,{staticNetwork:true,batchMaxCount:1}),out={orderId:242};
const clean=x=>JSON.parse(JSON.stringify(x,(_k,v)=>typeof v==='bigint'?v.toString():v));
(async()=>{
 assert.equal(Number(await p.send('eth_chainId',[])),97);const height=await p.getBlockNumber(),core=new Contract(a.OptionsCore,abi.core,p),feed=new Contract(a.FeedProtocol,abi.feed,p),order=await core.getOrder(242,{blockTag:height});
 out.head={number:height,hash:(await p.getBlock(height)).hash};out.order=clean(order.toObject());out.requests=[];
 for(const id of Array.from(await feed.getOrderFeedRequests(242,{blockTag:height})).slice(-20)){
  const r=await feed.getFeedRequest(id,{blockTag:height});out.requests.push({requestId:String(id),...clean(r.toObject())});
 }
 const i=new Interface(abi.feed),logs=[];for(let from=141364561;from<=height;from+=50000)logs.push(...await p.getLogs({address:a.FeedProtocol,fromBlock:from,toBlock:Math.min(height,from+49999),topics:[i.getEvent('FeedFinalized').topicHash]}));out.finalizations=[];
 const ids=new Set(out.requests.map(r=>r.requestId));
 for(const log of logs){const e=i.parseLog(log);if(!ids.has(String(e.args.requestId)))continue;const receipt=await p.getTransactionReceipt(log.transactionHash),block=await p.getBlock(log.blockNumber);const errors=[];
  for(const l of receipt.logs){try{const d=i.parseLog(l);if(d&&['CallbackFailed','FeedRequestStatusSyncFailed'].includes(d.name))errors.push(d.name);}catch{}}
  out.finalizations.push({requestId:String(e.args.requestId),price:formatUnits(e.args.finalPrice,18)+' CNY',tx:log.transactionHash,block:log.blockNumber,timestamp:block.timestamp,receiptStatus:receipt.status,callbackErrors:errors});
 }
 fs.writeFileSync(path.join(__dirname,'chain-evidence.json'),JSON.stringify(out,null,2));console.log(JSON.stringify({head:out.head,status:String(order.status),price:formatUnits(order.lastFeedPrice,18)+' CNY',requests:out.requests.map(r=>({id:r.requestId,finalized:r.finalized,price:r.finalPrice,feedType:r.feedType,deadline:r.deadline})),finalizations:out.finalizations},null,2));
})().catch(e=>{console.error({code:e.code,message:e.shortMessage||e.message,rpcCode:e.error?.code});process.exitCode=1;}).finally(()=>p.destroy());
