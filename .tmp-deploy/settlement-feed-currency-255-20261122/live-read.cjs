const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {FetchRequest,JsonRpcProvider,Contract,formatEther}=require('ethers');
const {getUnderlyingCurrency}=(()=>{const ts=require('typescript'),m={exports:{}};new Function('module','exports',ts.transpileModule(fs.readFileSync('frontend/src/utils/underlyingPrice.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m,m.exports);return m.exports;})();
const fetch=new FetchRequest('https://bsc-testnet-rpc.publicnode.com');fetch.timeout=7000;fetch.setThrottleParams({maxAttempts:1});
const p=new JsonRpcProvider(fetch,97,{staticNetwork:true,batchMaxCount:1});
(async()=>{
 assert.equal(BigInt(await p.send('eth_chainId',[])),97n);const b=await p.getBlock('latest'),at={blockTag:b.number};
 const orderC=new Contract('0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB',require('../../artifacts/contracts/core/OptionsCore.sol/OptionsCore.json').abi,p);
 const fp=new Contract('0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498',require('../../artifacts/contracts/feed/FeedProtocol.sol/FeedProtocol.json').abi,p);
 const [o,ids,r]=await Promise.all([orderC.getOrder(255,at),fp.getOrderFeedRequests(255,at),fp.getFeedRequest(1870,at)]);
 assert.ok(ids.includes(1870n));assert.equal(r.orderId,255n);assert.equal(Number(r.feedType),2);assert.equal(r.finalized,true);
 assert.equal(formatEther(r.finalPrice),'7.73');assert.equal(getUnderlyingCurrency(o),'CNY');
 const result={verified:true,chainId:97,blockNumber:b.number,orderId:255,orderStatus:Number(o.status),market:o.market,underlyingCode:o.underlyingCode,requestId:1870,feedPrice:formatEther(r.finalPrice),currency:getUnderlyingCurrency(o),chainWrites:0};
 fs.writeFileSync(path.join(__dirname,'live-read.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
})().catch(e=>{console.error(e.shortMessage??e.message);process.exitCode=1;}).finally(()=>p.destroy());
