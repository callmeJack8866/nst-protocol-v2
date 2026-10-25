const fs=require('fs'),{JsonRpcProvider,Contract,FetchRequest}=require('ethers');
const base='.tmp-deploy/order-history-routing-20261004',request=new FetchRequest('https://bsc-testnet-rpc.publicnode.com');request.timeout=15000;
const provider=new JsonRpcProvider(request,97,{staticNetwork:true});
(async()=>{
 const core=new Contract('0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB',JSON.parse(fs.readFileSync('artifacts/contracts/core/OptionsCore.sol/OptionsCore.json')).abi,provider);
 const block=await provider.getBlock('latest'),quotes=[];
 for(const orderId of [206,217]){
  const order=await core.getOrder(orderId,{blockTag:block.number});
  for(const q of await core.getQuotes(orderId,{blockTag:block.number})){
   const meta=await core.getQuoteMeta(q.quoteId,{blockTag:block.number});
   quotes.push({orderId,quoteId:Number(q.quoteId),buyer:order.buyer,seller:q.seller,status:Number(order.status),createdAt:Number(order.createdAt),expiryTimestamp:Number(order.expiryTimestamp),quoteStatus:Number(q.status),quoteExpiresAt:Number(q.expiresAt),archivedBySeller:meta.archivedBySeller,sellerQuotePending:true});
  }
 }
 fs.writeFileSync(`${base}/live-orders.json`,JSON.stringify({chainId:97,blockNumber:block.number,timestamp:block.timestamp,broadcast:false,quotes},null,2));
 console.log(`LIVE_ORDERS_CAPTURED block=${block.number} quoteRecords=${quotes.length} ids=206,217 broadcast=false`);
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>provider.destroy());
