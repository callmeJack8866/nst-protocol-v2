const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {Contract,JsonRpcProvider,FetchRequest,formatEther,Interface}=require('ethers');
const dotenv=require('dotenv'), addresses=require('../../deployed-addresses.bscTestnet.uups.json'), abi=require('../../services/trade-alerts/src/generated/abi.json');
const env={...dotenv.parse(fs.readFileSync('frontend/.env')),...dotenv.parse(fs.readFileSync('frontend/.env.production'))};
const origin=String(env.VITE_FEED_ENGINE_API_URL).replace(/^http:\/\/165\.154\.40\.91(?=\/|$)/,'https://165.154.40.91').replace(/\/$/,'');
assert.equal(origin,'https://165.154.40.91');
const fetchRpc=new FetchRequest('https://bsc-testnet-rpc.publicnode.com');fetchRpc.timeout=7000;fetchRpc.setThrottleParams({maxAttempts:1});
const rpc=new JsonRpcProvider(fetchRpc,97,{staticNetwork:true,batchMaxCount:1});
const get=async suffix=>{
 const response=await fetch(origin+suffix,{headers:{'x-api-key':env.VITE_FEED_ENGINE_API_KEY},signal:AbortSignal.timeout(12000),redirect:'error'});
 if(!response.ok)throw Error(`GET ${suffix} returned ${response.status}`);return response.json();
};
(async()=>{
 assert.equal(Number(await rpc.send('eth_chainId',[])),97);
 const block=await rpc.getBlockNumber(),at={blockTag:block}, feed=new Contract(addresses.FeedProtocol,abi.feed,rpc), core=new Contract(addresses.OptionsCore,abi.core,rpc);
 const records=await Promise.all([255,257].map(async id=>{
  const [order,ids]=await Promise.all([core.getOrder(id,at),feed.getOrderFeedRequests(id,at)]);
  assert.equal(Number(order.orderId),id);
  const requests=await Promise.all(ids.slice(-10).map(n=>feed.getFeedRequest(n,at)));
  const final=requests.filter(x=>Number(x.feedType)===2&&x.finalized&&x.finalPrice>0n).at(-1);assert.ok(final,`finalized request ${id}`);
  return {orderId:id,status:Number(order.status),requestId:Number(final.requestId),createdAt:Number(final.createdAt),feedDeadline:Number(final.deadline),settledAt:Number(order.settledAt),lastFeedPrice:formatEther(order.lastFeedPrice),price:formatEther(final.finalPrice),priceRaw:final.finalPrice.toString(),submittedCount:Number(final.submittedCount),totalFeeders:Number(final.totalFeeders)};
 }));
 let profiles=[];
 for(let offset=0;offset<600&&profiles.length<records.length;offset+=200){
  const page=await get('/api/nst/orders?limit=200&offset='+offset);
  profiles.push(...(page.orders||[]).filter(p=>records.some(r=>String(r.orderId)===String(p.externalOrderId)&&String(r.requestId)===String(p.externalRequestId))));
  if(!page.pagination?.hasMore)break;
 }
 const iface=new Interface(['event FeedFinalized(uint256 indexed requestId,uint256 finalPrice,uint256 timestamp)']);
 for(const r of records){
  const profile=profiles.find(p=>Number(p.externalOrderId)===r.orderId&&Number(p.externalRequestId)===r.requestId);
  if(profile){
   const result=await get('/api/nst/order/'+encodeURIComponent(profile.id)+'/result');
   const x=result.result||{};r.profile={id:profile.id,status:profile.status,feedType:profile.feedType,requiredFeeders:profile.requiredFeeders,consensusThreshold:profile.consensusThreshold,finalPrice:profile.finalPrice,settledAt:x.settledAt,validNodes:[...new Set((x.submissions||[]).filter(s=>s.isValid&&Number(s.price)>0).map(s=>s.feederId))].length};
  }
  try{
   const {ledger}=await get('/api/nst/order/'+r.orderId+'/funding?chainId=97');
   assert.equal(ledger.chainId,97);assert.equal(ledger.orderId,r.orderId);
   r.ledger={complete:ledger.complete,synchronizing:ledger.synchronizing};
   r.ledgerEvents=ledger.events.filter(e=>['FeedFinalized','OrderStatusChanged','Settled','SettlementConfirmed','TradeSettled'].includes(e.name));
   const candidates=[...new Set(r.ledgerEvents.filter(e=>e.name==='FeedFinalized'||(e.source==='core'&&String(e.args?.newStatus)==='6')).map(e=>e.transactionHash))].slice(-3);
   for(const tx of candidates){
    const receipt=await rpc.getTransactionReceipt(tx);
    const matched=receipt?.status===1&&receipt.logs.some(l=>{
     if(l.address.toLowerCase()!==addresses.FeedProtocol.toLowerCase())return false;
     try{const e=iface.parseLog(l);return e?.name==='FeedFinalized'&&Number(e.args.requestId)===r.requestId&&String(e.args.finalPrice)===r.priceRaw;}catch{return false;}
    });
    if(matched){r.txHash=tx;break;}
   }
  }catch(e){r.ledgerError=e.shortMessage||e.message;}
 }
 const output={chainId:97,block,records,chainWrites:0};fs.writeFileSync(path.join(__dirname,'chain-evidence.json'),JSON.stringify(output,null,2)+'\n');
 console.log(JSON.stringify(output));
})().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;}).finally(()=>rpc.destroy());
