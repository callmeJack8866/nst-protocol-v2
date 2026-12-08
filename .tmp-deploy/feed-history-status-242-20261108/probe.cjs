const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),esbuild=req('esbuild'),{Contract,JsonRpcProvider,FetchRequest}=req('ethers');
const js=esbuild.buildSync({entryPoints:['frontend/src/contracts/abis.ts'],bundle:true,write:false,platform:'node',format:'cjs'}).outputFiles[0].text,m={exports:{}};new Function('require','module','exports',js)(req,m,m.exports);
const addresses=JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json','utf8'));
(async()=>{
 for(const url of['https://bsc-testnet-rpc.publicnode.com','https://data-seed-prebsc-2-s1.bnbchain.org:8545/']){
  const endpoint=new FetchRequest(url);endpoint.timeout=8000;
  const provider=new JsonRpcProvider(endpoint,97,{staticNetwork:true,batchMaxCount:1});
  try{
   if(Number(BigInt(await provider.send('eth_chainId',[])))!==97)throw Error('WRONG_CHAIN');
   const block=Number(BigInt(await provider.send('eth_blockNumber',[]))),timestamp=Number((await provider.getBlock(block)).timestamp);
   const feed=new Contract(addresses.FeedProtocol||'0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498',m.exports.FeedProtocolABI,provider);
   const records=[];for(const id of[1843,1844]){const raw=await feed.getFeedRequest(id,{blockTag:block}),failureReason=await feed.feedRequestFailureReason(id,{blockTag:block});const request=raw.toObject();if(Number(request.orderId)!==242)throw Error('ORDER_MISMATCH');records.push({...request,failureReason});}
   fs.writeFileSync(path.join(__dirname,'live-feed-history.json'),JSON.stringify({chainId:97,block,timestamp,broadcast:false,records},(_k,v)=>typeof v==='bigint'?v.toString():v,2));
   for(const r of records)console.log(JSON.stringify({id:Number(r.requestId),order:Number(r.orderId),finalized:r.finalized,finalPrice:r.finalPrice.toString(),deadline:Number(r.deadline),now:timestamp,failureReason:r.failureReason,submittedCount:Number(r.submittedCount),totalFeeders:Number(r.totalFeeders)}));return;
  }catch(error){if(url.includes('8545'))throw error;console.log('Read-only feed history source deferred:',error.shortMessage||error.message);}
  finally{provider.destroy();}
 }
})().catch(error=>{console.error(error.shortMessage||error.message);process.exitCode=1;});
