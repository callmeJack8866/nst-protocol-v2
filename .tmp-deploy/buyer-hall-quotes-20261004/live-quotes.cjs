const fs=require('fs'),{JsonRpcProvider,Contract,FetchRequest}=require('ethers');
const request=new FetchRequest('https://bsc-testnet-rpc.publicnode.com');request.timeout=15000;
const provider=new JsonRpcProvider(request,97,{staticNetwork:true});
(async()=>{
 const core=new Contract('0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB',JSON.parse(fs.readFileSync('artifacts/contracts/core/OptionsCore.sol/OptionsCore.json')).abi,provider);
 const block=await provider.getBlock('latest'),order=await core.getOrder(219,{blockTag:block.number});
 const quotes=Array.from(await core.getQuotes(219,{blockTag:block.number}),q=>({quoteId:Number(q.quoteId),seller:q.seller,status:Number(q.status),premiumRate:Number(q.premiumRate),expiresAt:Number(q.expiresAt),createdAt:Number(q.createdAt)}));
 const result={chainId:97,blockNumber:block.number,timestamp:block.timestamp,orderId:219,buyer:order.buyer,status:Number(order.status),quotes,broadcast:false};
 fs.writeFileSync('.tmp-deploy/buyer-hall-quotes-20261004/live-quotes.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>provider.destroy());
