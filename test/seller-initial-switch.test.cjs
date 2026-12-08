const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server');
const prefix=process.env.SELLER_SWITCH_ROOT||'',pageFile='frontend/src/pages/MyOrders.tsx',hookFile='frontend/src/hooks/useContracts.ts',page=fs.readFileSync(prefix+pageFile,'utf8');
const transpile=s=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
const load=(text,v)=>new Function(...Object.keys(v),transpile(text))(...Object.values(v));
function find(file,predicate){const tree=ts.createSourceFile(file,fs.readFileSync(prefix+file,'utf8'),ts.ScriptTarget.Latest,true);let found;
 function visit(n){if(predicate(n,tree))found=n;ts.forEachChild(n,visit);}visit(tree);assert.ok(found);return found.getText(tree);}
const oldStatus={orderId:259,buyer:'buyer',seller:'seller',status:2,strikePrice:35000000000000000000n,lastFeedPrice:35000000000000000000n};
const readText=find(hookFile,(n,a)=>ts.isVariableDeclaration(n)&&n.name.getText(a)==='readOrderWithAssetCategory');
const deadlineText=find(pageFile,(n,a)=>ts.isCallExpression(n)&&n.expression.getText(a)==='useEffect'&&n.arguments[0]?.getText(a).includes('const refreshWaitingOrders ='));
const readOrder=()=>load('const '+readText+';return readOrderWithAssetCategory;',{withAssetCategory:o=>o,isTransientRpcReadError:()=>false,window:{setTimeout}});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{resolve,promise};};
const flush=()=>new Promise(r=>setImmediate(r));

if(process.argv.includes('--baseline')){
 assert.match(deadlineText,/waitingFeedPollInFlightRef.current/);
 assert.doesNotMatch(deadlineText,/\n\s*void refreshWaitingOrders\(\);/);
 assert.doesNotMatch(page,/lastOrdersWalletRef.current.*setStatusFilter\('all'\)/);
 assert.match(readText,/await readOptionsCore.getInitialWindowDeadlines/);
 console.log('BASELINE_CONFIRMED: prior tab persists, optional deadline gates primary row, and old-wallet polling blocks the new wallet');
}else{
 test('read with zero RPC errors: direct seller row publishes without waiting for the deadline call',async()=>{
  let calls=0;const pending=deferred();const core={getOrderWithAssetCategory:async()=>({order:oldStatus}),getOrder:async()=>oldStatus,getInitialWindowDeadlines:async()=>{++calls;return pending.promise;}};
  const fn=readOrder(),base=await fn(core,259,50,'base');assert.equal(base.status,2);assert.equal(base.initialWindowsRead,false);assert.equal(calls,0);
  const display=fn(core,259,50,'display');await flush();assert.equal(calls,1);pending.resolve([1795983107n,1795983484n]);
  const ready=await display;assert.equal(ready.sellerConfirmationExpiresAt,1795983484n);assert.equal(ready.initialWindowsRead,true);
 });
 test('failed deadline leaves verified seller stage and initial price visible, while strict action preflight fails',async()=>{
  const bad={getOrderWithAssetCategory:async()=>({order:oldStatus}),getOrder:async()=>oldStatus,getInitialWindowDeadlines:async()=>{throw Error('RPC_UNAVAILABLE');}};
  const row=await readOrder()(bad,259,50,'display');assert.equal(row.status,2);assert.equal(row.lastFeedPrice,oldStatus.lastFeedPrice);assert.equal(row.initialWindowsRead,false);assert.equal(row.sellerConfirmationExpiresAt,undefined);
  await assert.rejects(readOrder()(bad,259,50),/RPC_UNAVAILABLE/);
 });
 test('first valid seller poll starts while buyer poll remains pending; late buyer result cannot publish',async()=>{
  const active={current:'97:buyer'},old=deferred(),now=deferred(),calls=[],updates=[];
  const dependencies=account=>({useEffect:fn=>fn(),isConnected:true,account,chainId:97,targetChain:{chainId:97},waitingFeedOrderIdsKey:'259',buyerOpenOrderIdsKey:'',activeOrdersAccountRef:active,acceptedBuyerBlocks:{current:new Map()},
    getBuyerOrderForDisplay:()=>{throw Error('unexpected');},getOrder:(id,block,list,mode)=>{calls.push({account,id,list,mode});return account==='buyer'?old.promise:now.promise;},
    isSameAddress:(a,b)=>a===b,toPlainOrder:o=>o,setBuyerOrders:fn=>fn([]),setSellerOrders:fn=>fn(account==='seller'?[oldStatus]:[]),mergeSilentlyRefreshedOrders:()=>[],mergeSellerOrderSnapshots:(_a,b)=>{updates.push(...b);return b;},
    document:{visibilityState:'visible',addEventListener(){},removeEventListener(){}},window:{setInterval:()=>1,clearInterval(){},addEventListener(){},removeEventListener(){}},console});
  const closeBuyer=load('return '+deadlineText+';',dependencies('buyer'));
  closeBuyer();active.current='97:seller';const closeSeller=load('return '+deadlineText+';',dependencies('seller'));
  assert.deepEqual(calls.map(c=>c.account),['buyer','seller']);assert.ok(calls.every(c=>c.list&&c.mode==='display'));
  now.resolve(oldStatus);await flush();assert.equal(updates.length,1);assert.equal(updates[0].status,2);
  old.resolve({...oldStatus,status:3});await flush();assert.equal(updates.length,1);closeSeller();
 });
 test('the visible seller callout renders price and deadline independently of the collapsible quote section',()=>{
  const markup=page.match(/\{selectedSellerInitial && (<div role="status"[\s\S]+?<\/div>\})\r?\n\s*\{!quotingCard/)[1].slice(0,-1);
  const render=(kind,initialAnchorPriceReady=true)=>renderToStaticMarkup(load('return ('+markup+');',{React,initialWindow:{kind,deadline:kind==='active'?1:0,stage:'confirmation'},initialAnchorPriceReady,initialWindowTimeoutLabel:()=> '确认已超时',formatFeedPriceWithCurrency:()=> '35 CNY',initialAnchorPrice:35,feedQuoteCurrency:'CNY',formatFullDateTime:()=> '2026/11/30 04:18:04'}));
  assert.match(render('loading'),/初始喂价已回传 · 待我方确认/);assert.match(render('loading'),/35 CNY/);assert.match(render('loading'),/正在核验卖方确认期限/);
  assert.match(render('active'),/卖方确认截止/);assert.match(render('loading',false),/买方已接受 · 等待初始喂价回传/);assert.match(render('expired'),/确认已超时/);
  assert.match(page,/disabled=\{busy \|\| !canSellerDecideInitial\}/);assert.match(page,/!initialAnchorPriceReady \|\| !initialWindow.canDecide/);
 });
}
