const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),root=process.env.ORDER_LIST_TEST_ROOT||'.',source=f=>fs.readFileSync(path.join(root,'frontend/src',f),'utf8');
const code=ts.transpileModule(source('services/orderListRpc.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};
new Function('require','module','exports',code)(req,m,m.exports);
const {createOrderListRunner}=m.exports, tx={to:'0x0000000000000000000000000000000000000001',data:'0x1234'};
const node=(call,chainId=async()=>97)=>({chainId,call});
function entryHarness() {
 const hook=source('hooks/useContracts.ts'), readCalls=[], runners=[];
 const section=hook.slice(hook.indexOf('const listReadChain ='),hook.indexOf('const ORDER_READ_BATCH_SIZE'));
 const quoteFn=hook.slice(hook.indexOf('const getQuotesForOrder ='),hook.indexOf('const getSellerQuotedOrders ='));
 let fail;
 class Contract {
   constructor(_address,_abi,runner){this.runner=runner;}
   async getQuotes(){await this.runner.call({...tx,data:'0x02'});return [{quoteId:169,status:0}];}
 }
 const createRpcOrderListRunner=(chainId,urls)=>{
   assert.equal(chainId,97);
   assert.deepEqual(urls,['primary','backup']);
   const position=runners.length;
   const runner=createOrderListRunner(chainId,urls.map(url=>node(async input=>{
     readCalls.push({position,url,data:input.data});
     if(input.data===fail)throw Error('429 Too Many Requests');
     return '0x01';
   })));
   runners.push(runner);
   return runner;
 };
 const scope={
   Contract,createRpcOrderListRunner,OptionsCoreABI:[],targetOptionsCoreAddress:tx.to,TARGET_CHAIN_ID:97,
   getTargetChainConfig:()=>({rpcUrl:'primary',rpcFallbackUrls:['backup']}),
   useCallback:fn=>fn,readQuotesSafely:(core,id)=>core.getQuotes(id),readQuoteMeta:async()=>({}),
   readResultNumber:(q,k)=>Number(q[k]||0),readResultAddress:()=>tx.to,readResultBigInt:()=>0n,
   readCore:{getQuotes:async()=>{readCalls.push({position:'direct'});return [{quoteId:169,status:0}];}},
   console:{error(){}},
 };
 const js=ts.transpileModule(section+'\n'+quoteFn+'\nreturn {orderListCore,getQuotesForOrder};',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const bound=new Function(...Object.keys(scope),js)(...Object.values(scope));
 return {bound,readCalls,runners,fail:value=>{fail=value;}};
}
if(process.argv.includes('--baseline-shared-cooldown')){
 (async()=>{
   const h=entryHarness();h.fail('0x01');
   await assert.rejects(h.bound.orderListCore.runner.call({...tx,data:'0x01'}),/ORDER_LIST_RPC_UNAVAILABLE/);
   await assert.rejects(h.bound.getQuotesForOrder(268,true),/ORDER_LIST_RPC_UNAVAILABLE/);
   assert.equal(h.runners.length,1);
   assert.equal(h.readCalls.filter(call=>call.data==='0x02').length,0);
   assert.doesNotMatch(source('pages/MyOrders.tsx'),/单独刷新报价/);
   console.log('BASELINE_CONFIRMED: two list 429s enter shared cooldown; fresh #268 quote cannot reach either node; no per-card refresh.');
 })().catch(error=>{console.error(error);process.exitCode=1;});
}else{
test('stalled primary times out, same read reaches fallback, and cooldown prevents another stalled primary',async()=>{
 let primary=0,backup=0;const r=createOrderListRunner(97,[node(()=>{primary++;return new Promise(()=>{});}),node(async x=>{assert.equal(x,tx);backup++;return '0x01';})],15,60_000);
 assert.equal(await r.call(tx),'0x01');assert.equal(await r.call(tx),'0x01');assert.deepEqual([primary,backup],[1,2]);assert.equal(r.sendTransaction,undefined);
});
test('wrong-chain node never receives a call; correct node handles reads',async()=>{let called=0;const r=createOrderListRunner(97,[node(async()=>{called++;return '0x99';},async()=>56),node(async()=> '0x01')]);assert.equal(await r.call(tx),'0x01');assert.equal(called,0);});
test('healthy primary validates once for concurrent reads; explicit revert is not retried on backup',async()=>{let checks=0,backup=0;const e=Object.assign(Error('revert'),{code:'CALL_EXCEPTION',data:'0x01'}),r=createOrderListRunner(97,[node(async x=>{if(x.data==='0x99')throw e;return '0x01';},async()=>{checks++;return 97;}),node(async()=>{backup++;return '0x02';})]);assert.deepEqual(await Promise.all([r.call(tx),r.call(tx)]),['0x01','0x01']);await assert.rejects(r.call({...tx,data:'0x99'}),x=>x===e);assert.deepEqual([checks,backup],[1,0]);});
test('rate-limited sources fail explicitly, never returning encoded empty',async()=>{const r=createOrderListRunner(97,[node(async()=>{throw Error('429');}),node(async()=>{throw Error('limit exceeded');})]);await assert.rejects(r.call(tx),/^Error: ORDER_LIST_RPC_UNAVAILABLE$/);});
test('failure UI takes precedence over genuine empty and successful selector does not depend on wallet signer',()=>{
 const page=source('pages/MyOrders.tsx'),hook=source('hooks/useContracts.ts');
 assert.match(page,/orders\.length === 0 && orderListIncomplete \? null/);
 assert.match(page,/这不代表当前钱包没有订单/);
 assert.match(page,/getOrder\(Number\(id\), undefined, true, 'base'\)/);
 for(const key of['getOrder','getBuyerOrders','getSellerOrders']) {
   const start=hook.indexOf('const '+key+' ='),section=hook.slice(start,hook.indexOf('\n    }, [',start)+35);
   assert.match(section,/listRead \? orderListCore : readCore/);assert.match(section,/\}, \[readCore/);
 }
 const seller=hook.slice(hook.indexOf('const getSellerQuotedOrders ='),hook.indexOf('const getUserOrdersByScan ='));
 assert.doesNotMatch(seller,/nextOrderId\(/); assert.match(seller,/return complete && failed.size === 0/);
});
test('the deployed hook uses a separate quote circuit; list cooldown leaves the buyer quote and default preflight reads available',async()=>{
 const h=entryHarness();h.fail('0x01');
 await assert.rejects(h.bound.orderListCore.runner.call({...tx,data:'0x01'}),/ORDER_LIST_RPC_UNAVAILABLE/);
 assert.equal((await h.bound.getQuotesForOrder(268,true))[0].quoteId,169);
 assert.equal((await h.bound.getQuotesForOrder(268))[0].quoteId,169);
 assert.equal(h.runners.length,2);
 assert.notEqual(h.runners[0],h.runners[1]);
 assert.deepEqual(h.readCalls,[{position:0,url:'primary',data:'0x01'},{position:0,url:'backup',data:'0x01'},{position:1,url:'primary',data:'0x02'},{position:'direct'}]);
});
test('quote-pool failure does not cool the order list or transaction preflight',async()=>{
 const h=entryHarness();h.fail('0x02');
 await assert.rejects(h.bound.getQuotesForOrder(268,true),/ORDER_LIST_RPC_UNAVAILABLE/);
 assert.equal(await h.bound.orderListCore.runner.call({...tx,data:'0x01'}),'0x01');
 assert.equal((await h.bound.getQuotesForOrder(268))[0].quoteId,169);
 assert.deepEqual(h.readCalls,[{position:1,url:'primary',data:'0x02'},{position:1,url:'backup',data:'0x02'},{position:0,url:'primary',data:'0x01'},{position:'direct'}]);
});
}
