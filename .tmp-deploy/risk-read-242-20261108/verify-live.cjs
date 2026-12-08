const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module'),assert=require('node:assert/strict');
const req=createRequire(path.resolve('frontend/package.json')),esbuild=req('esbuild');
function load(file){const js=esbuild.buildSync({entryPoints:[file],bundle:true,write:false,platform:'node',format:'cjs'}).outputFiles[0].text,m={exports:{}};new Function('require','module','exports',js)(req,m,m.exports);return m.exports;}
const {createRpcHoldingRiskReader}=load('frontend/src/utils/holdingRiskReader.ts');
const release=JSON.parse(fs.readFileSync(path.join(__dirname,'chain-release.json'),'utf8'));
const reader=createRpcHoldingRiskReader(97,['https://bsc-testnet-rpc.publicnode.com','https://data-seed-prebsc-2-s1.bnbchain.org:8545/'],release.refs[0],release.reader);
(async()=>{
 const result=await reader.read(242,release.receipt.blockNumber,true);
 assert.equal(Number(result.freshOrder.orderId),242);
 assert.equal(result.read.buyer.buyerSide,true);assert.equal(result.read.seller.buyerSide,false);
 assert.equal(result.read.seller.latestFeedFeeAmount,1000000000000000000n);
 const record={broadcast:false,reader:release.reader,...result};
 fs.writeFileSync(path.join(__dirname,'live-after.json'),JSON.stringify(record,(_k,v)=>typeof v==='bigint'?v.toString():v,2));
 console.log('FRONTEND_READER_242_OK block='+result.read.blockNumber+' sellerRisk='+result.read.seller.riskStatus+' rateBp='+result.read.seller.currentMarginRateBp);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>reader.destroy());
