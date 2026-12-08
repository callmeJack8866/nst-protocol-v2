const fs = require('node:fs'), path = require('node:path'), {createRequire} = require('node:module');
const req = createRequire(path.resolve('frontend/package.json')), esbuild=req('esbuild'), ethers=req('ethers');
function load(file){ const js=esbuild.buildSync({entryPoints:[file],bundle:true,write:false,platform:'node',format:'cjs'}).outputFiles[0].text,m={exports:{}};new Function('require','module','exports',js)(req,m,m.exports);return m.exports; }
const abi=load('frontend/src/contracts/abis.ts');
const coreAddress='0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB',riskAddress='0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36';
const results=[];
async function one(url){
 const request=new ethers.FetchRequest(url);request.timeout=6000;
 const provider=new ethers.JsonRpcProvider(request,97,{batchMaxCount:1,staticNetwork:true});
 const core=new ethers.Contract(coreAddress,abi.OptionsCoreABI,provider),risk=new ethers.Contract(riskAddress,abi.MarginRiskReaderABI,provider);
 const result={url,coreAddress,riskAddress}; const start=Date.now();
 const capture=async(name,fn)=>{try{result[name]={ok:true,value:await fn()};}catch(e){result[name]={ok:false,code:e.code,message:e.shortMessage||e.message,data:e.data,info:e.info?.error};}};
 try{
  const block=Number(BigInt(await provider.send('eth_blockNumber',[]))); result.block=block;
  await capture('order',async()=>{const o=await core.getOrder(242,{blockTag:block});return{orderId:o.orderId,status:o.status,notional:o.notionalUSDT,margin:o.currentMargin,initialMargin:o.initialMargin,strike:o.strikePrice,price:o.lastFeedPrice,feedRule:o.feedRule,buyer:o.buyer,seller:o.seller};});
  for(const side of [true,false])await capture(side?'buyer':'seller',async()=>{const s=await risk.getMarginRiskSnapshot(242,side,{blockTag:block});return s.toObject();});
  await capture('readerRefs',async()=>{const r=new ethers.Contract(riskAddress,['function optionsCore() view returns(address)','function feedProtocol() view returns(address)','function volumeBasedFeed() view returns(address)'],provider);return Promise.all([r.optionsCore(),r.feedProtocol(),r.volumeBasedFeed()]);});
  if(result.readerRefs?.ok){
   const feed=new ethers.Contract(result.readerRefs.value[1],abi.FeedProtocolABI,provider);
   await capture('lastFeed',async()=>{const ids=await feed.getOrderFeedRequests(242,{blockTag:block});if(!ids.length)return{};const r=await feed.getFeedRequest(ids[ids.length-1],{blockTag:block});return r.toObject();});
  }
 }catch(e){result.error={code:e.code,message:e.shortMessage||e.message};}finally{result.ms=Date.now()-start;provider.destroy();}
 results.push(result); console.log(JSON.stringify(result,(_k,v)=>typeof v==='bigint'?v.toString():v));
}
Promise.all(['https://data-seed-prebsc-1-s1.bnbchain.org:8545/','https://bsc-testnet-rpc.publicnode.com','https://data-seed-prebsc-2-s1.bnbchain.org:8545/'].map(one)).then(()=>fs.writeFileSync(path.join(__dirname,'live-before.json'),JSON.stringify({broadcast:false,results},(_k,v)=>typeof v==='bigint'?v.toString():v,2)));
