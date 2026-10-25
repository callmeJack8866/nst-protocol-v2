const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),test=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),esbuild=req('esbuild');
const prefix=process.env.HISTORY_SOURCE_PREFIX||'';
function load(file){const js=esbuild.buildSync({entryPoints:[prefix+file],bundle:true,write:false,platform:'node',format:'cjs'}).outputFiles[0].text;const m={exports:{}};new Function('require','module','exports',js)(req,m,m.exports);return m.exports;}
const {ORDER_STATUS:S}=load('frontend/src/constants/orderStatus.ts');
const dependencies={...load('shared/myOrderTabs.mts'),...load('frontend/src/utils/expiredMarketWindow.ts'),...load('frontend/src/utils/marketLifecycle.ts'),ORDER_STATUS:S,ZERO_ADDRESS:'0x'+'0'.repeat(40)};
function pageFilter(file){const text=fs.readFileSync(file,'utf8'),ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const names=['getStatusValue','getRfqDeadline','isOpenOrderExpired','isSellerQuoteExpired','isExpiredMarketWindowOrder','isBuyerInquiryRecord','filterOrders'];
  const code=names.map(name=>ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name)?.getText(ast)||'').join('\n');
  const js=ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  return new Function(...Object.keys(dependencies),js+'\nreturn filterOrders;')(...Object.values(dependencies));}
const filter=pageFilter(prefix+'frontend/src/pages/MyOrders.tsx');
const now=10000,buyer='0x'+'1'.repeat(40),seller='0x'+'2'.repeat(40),zero=dependencies.ZERO_ADDRESS;
const active={orderId:217,buyer,seller,status:S.QUOTING,createdAt:now-100,expiryTimestamp:now+100000,sellerQuotePending:true,quoteStatus:0,quoteExpiresAt:now+200};
const inTab=(order,tab,wallet=seller,time=now)=>filter([order],tab,time,wallet).length===1;
const historical=(order,wallet=seller)=>{assert.equal(inTab(order,'history',wallet),true);assert.equal(inTab(order,'quote',wallet),false);assert.equal(inTab(order,'inquiry',wallet),false);assert.equal(inTab(order,'all',wallet),true);};
test('baseline reproduces cancelled seller quote still appearing in quotes, not history',()=>{
 const baseline=pageFilter('.tmp-deploy/order-history-routing-20261004/original/MyOrders.root.tsx'),order={...active,quoteStatus:4};
 assert.equal(baseline([order],'quote',now,seller).length,1);assert.equal(baseline([order],'history',now,seller).length,0);
 console.log('BASELINE_CONFIRMED: cancelled quoteStatus=4 parent=QUOTING quote=true history=false');
});
for(const [label,overrides] of [['cancelled quote',{quoteStatus:4}],['expired quote',{quoteStatus:3}],['rejected quote',{quoteStatus:2}],['pending quote whose deadline passed',{quoteExpiresAt:now-1}],['exact quote deadline',{quoteExpiresAt:now}],['archived quote',{archivedBySeller:true}],['cancelled parent',{status:S.CANCELLED}],['expired parent window',{createdAt:now-3600}],['cancelled quote while parent awaits another seller',{quoteStatus:4,status:S.MATCHED,quoteExpiresAt:now+200}],['rejected quote while another seller holds',{quoteStatus:2,status:S.LIVE}]])test(label+' -> history, not pre-trade, retained in all',()=>historical({...active,...overrides}));
test('active seller quote remains in quote until its exact deadline',()=>{
 const order={...active,quoteExpiresAt:now+1};assert.equal(inTab(order,'quote'),true);assert.equal(inTab(order,'history'),false);
 assert.equal(inTab(order,'quote',seller,now+1),false);assert.equal(inTab(order,'history',seller,now+1),true);
});
test('expired and cancelled public seller orders route to history',()=>{
 historical({...active,buyer:zero,sellerQuotePending:false,status:S.RFQ_CREATED,createdAt:now-3600});
 historical({...active,buyer:zero,sellerQuotePending:false,status:S.CANCELLED});
});
test('expired and cancelled buyer inquiries route to history',()=>{
 historical({...active,seller:zero,sellerQuotePending:false,status:S.RFQ_CREATED,createdAt:now-3600},buyer);
 historical({...active,sellerQuotePending:false,status:S.CANCELLED},buyer);
});
test('rejecting one quote leaves unexpired buyer RFQ in inquiry',()=>{
 const order={...active,sellerQuotePending:false,seller:zero,quotes:[{status:2,expiresAt:now+200}]};
 assert.equal(inTab(order,'inquiry',buyer),true);assert.equal(inTab(order,'history',buyer),false);
});
for(const status of [S.MATCHED,S.WAITING_INITIAL_FEED])test('accepted quote waits for feed/confirmation despite old quote deadline: '+status,()=>{
 const order={...active,status,quoteStatus:1,quoteExpiresAt:now-1,createdAt:now-7200};assert.equal(inTab(order,'quote'),true);assert.equal(inTab(order,'history'),false);
 const buyerOrder={...order,sellerQuotePending:false};assert.equal(inTab(buyerOrder,'inquiry',buyer),true);assert.equal(inTab(buyerOrder,'history',buyer),false);
});
for(const status of [S.LIVE,S.WAITING_FINAL_FEED])test('live position not archived by stale listing/quote deadline: '+status,()=>{
 const order={...active,status,quoteStatus:1,sellerQuotePending:false,quoteExpiresAt:now-1,createdAt:now-7200,expiryTimestamp:now-1};
 assert.equal(inTab(order,'live'),true);assert.equal(inTab(order,'history'),false);assert.equal(inTab(order,'quote'),false);
});
test('settled/arbitration/pending settlement retain their existing tabs',()=>{
 for(const [status,tab] of [[S.SETTLED,'settled'],[S.ARBITRATION,'arbitration'],[S.PENDING_SETTLEMENT,'settlement']]){const order={...active,status,quoteStatus:1,sellerQuotePending:false};assert.equal(inTab(order,tab),true);assert.equal(inTab(order,'history'),false);}
});
test('BigInt status and fresh replacement quote use their own state',()=>{
 historical({...active,status:BigInt(S.QUOTING),quoteStatus:4n});const replacement={...active,quoteId:2,quoteStatus:0n};assert.equal(inTab(replacement,'quote'),true);
});
test('selected in-flight trade cannot be hidden by stale archive metadata',()=>{
 for(const status of [S.MATCHED,S.WAITING_INITIAL_FEED,S.LIVE,S.WAITING_FINAL_FEED,S.PENDING_SETTLEMENT,S.ARBITRATION]){
  const order={...active,quoteStatus:1,status,archivedBySeller:true,quoteExpiresAt:now-1};assert.equal(inTab(order,'history'),false);
 }
});
if(process.env.HISTORY_LIVE_FILE)test('captured #206 and #217 cancelled quote records classify from actual chain states',()=>{
 const live=JSON.parse(fs.readFileSync(process.env.HISTORY_LIVE_FILE));assert.equal(live.broadcast,false);
 for(const order of live.quotes){const flags=Object.fromEntries(['quote','history','all'].map(tab=>[tab,inTab(order,tab,order.seller,live.timestamp)]));
  if([2,3,4].includes(order.quoteStatus)){assert.equal(flags.history,true);assert.equal(flags.quote,false);assert.equal(flags.all,true)}
  console.log(`LIVE_ORDER_CLASSIFIED order=${order.orderId} quoteId=${order.quoteId} quoteStatus=${order.quoteStatus} parent=${order.status} quote=${flags.quote} history=${flags.history} all=${flags.all}`);
 }
});
test('list and unread badges share classification; archived history is not hidden again',()=>{
 const page=fs.readFileSync(prefix+'frontend/src/pages/MyOrders.tsx','utf8');assert.doesNotMatch(page,/\.filter\(\(order\) => !order.sellerQuotePending \|\| !order.archivedBySeller\)/);
 assert.match(page,/filterOrders\(sourceOrders, option.value, currentTime, account\)/);assert.match(page,/filterOrders\(sourceOrders, statusFilter, currentTime, account\)/);
 const data=[active,{...active,orderId:206,quoteStatus:4},{...active,orderId:218,quoteStatus:3},{...active,orderId:219,archivedBySeller:true}];
 assert.equal(filter(data,'quote',now,seller).length,1);assert.equal(filter(data,'history',now,seller).length,3);assert.equal(filter(data,'all',now,seller).length,4);
 console.log('HISTORY_ROUTING_VERIFIED: quote=1 history=3 all=4; cancelled/expired/archived excluded from active quote');
});
