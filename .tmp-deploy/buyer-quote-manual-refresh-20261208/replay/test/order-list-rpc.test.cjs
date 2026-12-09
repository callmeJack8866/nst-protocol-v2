const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),root=process.env.ORDER_LIST_TEST_ROOT||'.',source=f=>fs.readFileSync(path.join(root,'frontend/src',f),'utf8');
const code=ts.transpileModule(source('services/orderListRpc.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};
new Function('require','module','exports',code)(req,m,m.exports);
const {createOrderListRunner}=m.exports, tx={to:'0x0000000000000000000000000000000000000001',data:'0x1234'};
const node=(call,chainId=async()=>97)=>({chainId,call});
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
 for(const key of['getOrder','getBuyerOrders','getSellerOrders','getQuotesForOrder']) {
   const start=hook.indexOf('const '+key+' ='),section=hook.slice(start,hook.indexOf('\n    }, [',start)+35);
   assert.match(section,/listRead \? orderListCore : readCore/);assert.match(section,/\}, \[readCore/);
 }
 const seller=hook.slice(hook.indexOf('const getSellerQuotedOrders ='),hook.indexOf('const getUserOrdersByScan ='));
 assert.doesNotMatch(seller,/nextOrderId\(/); assert.match(seller,/return complete && failed.size === 0/);
});
