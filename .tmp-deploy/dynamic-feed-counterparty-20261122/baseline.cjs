const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'../..'),req=createRequire(path.join(root,'frontend/package.json')),ts=req('typescript'),ethers=req('ethers');
const previous=path.join(__dirname,'../dynamic-feed-single-flight-20261122'),bundle=fs.readFileSync(path.join(previous,'public-before/assets/index-Bcb3v8yX.js'),'utf8');
assert.ok(bundle.includes('重新读取费用'));assert.ok(!bundle.includes('暂未核实原喂价状态或本次费用'));
const source=fs.readFileSync(path.join(__dirname,'original/frontend/src/utils/dynamicFeedPayment.ts'),'utf8'),mod={exports:{}},failure=Object.assign(Error('missing revert data'),{code:'CALL_EXCEPTION'});
new Function('require','module','exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(()=>({...ethers,Contract:class{getOrderFeedRequests(){throw failure;}}}),mod,mod.exports);
(async()=>{await assert.rejects(mod.exports.readDynamicFeedGate({send:async()=> '0x61',getBlock:async()=>({number:101,timestamp:1000})},{orderId:254,chainId:97,volume:false,spender:ethers.ZeroAddress}),failure);console.log('OLD_BUNDLE_FEE_RETRY_LABEL_FOUND; BASELINE_SINGLE_NODE_MISSING_REVERT_WITH_NO_FALLBACK');})().catch(e=>{console.error(e);process.exitCode=1;});
