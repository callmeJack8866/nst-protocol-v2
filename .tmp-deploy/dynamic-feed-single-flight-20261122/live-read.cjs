const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'../..'),req=createRequire(path.join(root,'frontend/package.json')),ts=req('typescript'),{FetchRequest,JsonRpcProvider,id}=req('ethers');
const mod={exports:{}},file=path.join(root,'frontend/src/utils/dynamicFeedPayment.ts');
new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(req,mod,mod.exports);
const request=new FetchRequest('https://data-seed-prebsc-1-s1.bnbchain.org:8545/');request.timeout=6000;request.setThrottleParams({maxAttempts:1});const provider=new JsonRpcProvider(request,97,{staticNetwork:true,batchMaxCount:1});
(async()=>{const gate=await mod.exports.readDynamicFeedGate(provider,{orderId:254,chainId:97,volume:false,spender:'0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498'});assert.ok(['expired-unsealed','sync','ready','pending'].includes(gate.state));if(gate.state==='expired-unsealed')assert.ok(gate.requestId>=1862);
 const result={verified:true,chainId:97,orderId:254,duplicateSelector:id('ActiveFeedRequestExists()').slice(0,10),gate,chainWrites:0};
 fs.writeFileSync(path.join(__dirname,'live-read.json'),JSON.stringify(result,(_k,v)=>typeof v==='bigint'?v.toString():v,2));console.log(JSON.stringify(result,(_k,v)=>typeof v==='bigint'?v.toString():v));})().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;}).finally(()=>provider.destroy());
