const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server'),{formatUnits,parseEther}=req('ethers');
const root=process.env.FEED_HISTORY_TEST_ROOT||'.',file=path.join(root,'frontend/src/pages/MyOrders.tsx'),source=fs.readFileSync(file,'utf8'),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const helper={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(path.join(root,'frontend/src/utils/feedHistoryNodes.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(req,helper,helper.exports);
const {getFeedHistoryNodeStats,selectSettledSingleNodeFeeds}=helper.exports;
function compile(){const names=['toNumber','normalizeFeedRecord','normalizeVolumeFeedRecord','getVolumeRejectReasonText','getFeedStatusText','getHoldingFeedTaskStatus','HoldingValuationTable'];
 const code=names.map(name=>{const n=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(n,name);return n.getText(ast);}).join('\n');
 const vars={React,formatUnits,getFeedHistoryNodeStats,mergeTradeInitialFeed:(_order,records)=>records,formatFullDateTime:v=>String(v),getFeedTypeText:r=>r.isTradeInitial?'初始喂价（成交）':'动态喂价',getFeedPurposeText:()=> '风险计算',getFeedRequesterText:()=> '钱包',formatFeedPrice:v=>formatUnits(v,18)+' CNY',ActionButton:({children,onClick})=>React.createElement('button',{onClick},children)};
 const js=ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;return new Function(...Object.keys(vars),js+';return {normalizeFeedRecord,normalizeVolumeFeedRecord,getHoldingFeedTaskStatus,HoldingValuationTable};')(...Object.values(vars));}
let ui;try{ui=compile();}catch(e){if(!process.env.FEED_HISTORY_TEST_ROOT)throw e;}
const now=2000,base={source:'normal',requestId:1843,feedType:1,tier:3,deadline:1900,createdAt:1800,totalFeeders:1,submittedCount:0,finalPrice:0n,finalized:false};
function view(records,showAll=true,time=now){assert.ok(ui,'task status implementation exists');return ui.HoldingValuationTable({order:{orderId:242},feedRecords:records,showAll,currentTime:time,onToggle:()=>{}});}
function row(tree,key){let found;function walk(node){if(!React.isValidElement(node))return;if(node.key===key)found=node;React.Children.forEach(node.props.children,walk);}walk(tree);assert.ok(found,key);return renderToStaticMarkup(found).replace(/<!--.*?-->/g,'');}
const feed1861={...base,requestId:1861,feedType:0,finalized:true,finalPrice:parseEther('31'),isTradeInitial:true};
const profile1861={externalOrderId:'254',externalRequestId:'1861',sourceProtocol:'NST',feedType:'INITIAL',status:'SETTLED',requiredFeeders:1,consensusThreshold:'1/1',finalPrice:31};
test('order #254 verified Feed #1861 shows 1/1 and 100% without changing the protocol count',()=>{
 const profiles=selectSettledSingleNodeFeeds([profile1861]),records=[Object.freeze({...feed1861}),{...base,requestId:1862,deadline:3000}];
 const tree=ui.HoldingValuationTable({order:{orderId:254},feedRecords:records,showAll:true,currentTime:now,onToggle:()=>{},settledSingleNodeFeeds:profiles});
 const initial=row(tree,'normal-1861'),dynamic=row(tree,'normal-1862');
 assert.match(initial,/>1\/1</);assert.match(initial,/>100%</);assert.match(initial,/31(?:\.0)? CNY/);assert.match(initial,/已回传/);assert.match(initial,/不计作 NST 协议原生提交/);
 assert.match(dynamic,/>0\/1</);assert.match(dynamic,/>0%</);assert.match(dynamic,/进行中/);assert.equal(records[0].submittedCount,0);
});
test('wrong order/request/type/price, unsettled and conflicting results cannot upgrade counts',()=>{
 for(const override of [{externalOrderId:'253'},{externalRequestId:'1862'},{feedType:'DYNAMIC'},{status:'CONSENSUS'},{sourceProtocol:'OTHER'},{finalPrice:32},{requiredFeeders:5},{consensusThreshold:'2/3'},{finalPrice:null}]) {
  assert.equal(getFeedHistoryNodeStats(feed1861,true,254,selectSettledSingleNodeFeeds([{...profile1861,...override}])).nodes,'0/1');
 }
 const conflict=selectSettledSingleNodeFeeds([profile1861,{...profile1861,finalPrice:32}]);assert.equal(getFeedHistoryNodeStats(feed1861,true,254,conflict).nodes,'0/1');
});
test('same-price relay check uses the official eight-decimal encoding',()=>{const price=31.123456789,raw=parseEther(price.toFixed(8));assert.equal(getFeedHistoryNodeStats({...feed1861,finalPrice:raw},true,254,selectSettledSingleNodeFeeds([{...profile1861,finalPrice:price}])).nodes,'1/1');});
test('incomplete or failed task, volume feed, core-only history and multi-node rows preserve native stats',()=>{
 const profiles=selectSettledSingleNodeFeeds([profile1861]);assert.equal(getFeedHistoryNodeStats(feed1861,false,254,profiles).nodes,'0/1');
 assert.equal(getFeedHistoryNodeStats({...feed1861,source:'volume'},true,254,profiles).nodes,'0/1');
 assert.equal(getFeedHistoryNodeStats({...feed1861,source:'core',requestId:-1,totalFeeders:0},true,254,profiles).nodes,'--');
 assert.deepEqual(getFeedHistoryNodeStats({...feed1861,totalFeeders:5,submittedCount:3},true,254,profiles),{nodes:'3/5',rate:'60%',detail:undefined});
 assert.deepEqual(getFeedHistoryNodeStats({...feed1861,submittedCount:1},true,254,profiles),{nodes:'1/1',rate:'100%',detail:undefined});
});
test('feed history has task ID and task status columns',()=>{assert.ok(ui);const html=renderToStaticMarkup(view([base]));assert.match(html,/Feed 任务编号/);assert.match(html,/任务状态/);assert.match(html,/Feed #1843/);assert.match(html,/min-w-\[960px\]/);assert.match(html,/overflow-x-auto/);});
test('unreturned request becomes expired only after its real deadline',()=>{assert.ok(ui);assert.equal(ui.getHoldingFeedTaskStatus(base,1900).label,'进行中');assert.equal(ui.getHoldingFeedTaskStatus(base,1901).label,'已超时');assert.equal(ui.getHoldingFeedTaskStatus({...base,deadline:0},99999).label,'进行中');});
test('returned 7.5 CNY stays successful with raw 0 percent and 0/1 nodes, even after the deadline',()=>{const record={...base,requestId:1844,finalized:true,finalPrice:parseEther('7.5')},html=row(view([record]),'normal-1844');assert.match(html,/已回传/);assert.match(html,/7.5 CNY/);assert.match(html,/0%/);assert.match(html,/0\/1/);assert.doesNotMatch(html,/100%|已失败|已超时/);});
test('unfinalized positive price is not reported as returned; finalized zero price is failed',()=>{assert.ok(ui);assert.equal(ui.getHoldingFeedTaskStatus({...base,deadline:3000,finalPrice:parseEther('7.5')},now).label,'进行中');assert.equal(ui.getHoldingFeedTaskStatus({...base,finalized:true},now).label,'已失败');const html=row(view([{...base,deadline:3000,finalPrice:parseEther('7.5')}]),'normal-1843');assert.doesNotMatch(html,/7.5 CNY/);});
test('explicit failure result is not overwritten by expiry or a residual price',()=>{assert.ok(ui);for(const finalPrice of[0n,parseEther('7.5')])assert.equal(ui.getHoldingFeedTaskStatus({...base,finalized:true,finalPrice,failureReason:'invalid_price'},now).label,'已失败');});
test('volume completed, rejected and expired statuses are distinguished and IDs remain namespaced',()=>{assert.ok(ui);for(const status of[1,3,5]){const record=ui.normalizeVolumeFeedRecord({...base,status,submittedAt:1800,finalPrice:parseEther('7.5')});assert.equal(ui.getHoldingFeedTaskStatus(record,now).label,'已回传');assert.match(row(view([record]),'volume-1843'),/VBF #1843/);}assert.equal(ui.getHoldingFeedTaskStatus({...base,source:'volume',status:2},now).label,'已拒绝');assert.equal(ui.getHoldingFeedTaskStatus({...base,source:'volume',status:4},now).label,'已超时');});
test('latest and completed initial records remain visible by default, without fabricating a Feed ID',()=>{const initial={...base,source:'core',requestId:-99,feedType:0,createdAt:1700,finalized:true,finalPrice:parseEther('7.28'),isTradeInitial:true},latest={...base,requestId:1844,createdAt:1900,finalized:true,finalPrice:parseEther('7.5')};const html=renderToStaticMarkup(view([initial,base,latest],false));assert.match(html,/Feed #1844/);assert.doesNotMatch(html,/Feed #1843|Feed #-99/);assert.match(html,/链上成交记录/);assert.match(html,/7.28 CNY/);assert.match(html,/查看更多/);});
test('latest dynamic and trade initial exhaust a two-record history, so neither state offers a toggle',()=>{
 const records=[{...base,requestId:1862,createdAt:1900},{...base,requestId:1861,createdAt:1800,feedType:0,isTradeInitial:true,finalPrice:parseEther('31'),finalized:true}];
 for(const showAll of[false,true]){
  const html=renderToStaticMarkup(view(records,showAll)).replace(/<!--.*?-->/g,'');assert.match(html,/已显示全部 2 条/);assert.match(html,/Feed #1861/);assert.match(html,/Feed #1862/);assert.doesNotMatch(html,/查看更多|收起|aria-expanded/);
 }
});
test('only hidden records make a toggle, and the hidden count matches rows after each collapse',()=>{
 const records=[{...base,requestId:1862,createdAt:1950},{...base,requestId:1861,createdAt:1800,feedType:0,isTradeInitial:true,finalPrice:parseEther('31'),finalized:true},{...base,requestId:1859,createdAt:1880},{...base,requestId:1858,createdAt:1700}];
 for(const showAll of[false,true,false,true]){
  const html=renderToStaticMarkup(view(records,showAll));assert.match(html,/Feed #1861/);assert.match(html,/Feed #1862/);
  if(showAll){assert.match(html,/Feed #1858/);assert.match(html,/Feed #1859/);assert.match(html,/aria-expanded="true"[^>]*>收起/);}
  else{assert.doesNotMatch(html,/Feed #1858|Feed #1859/);assert.match(html,/aria-expanded="false"[^>]*>查看更多（2 条）/);}
 }
 const twoOrdinary=renderToStaticMarkup(view([records[0],records[2]],false));assert.match(twoOrdinary,/查看更多（1 条）/);assert.doesNotMatch(twoOrdinary,/Feed #1859/);
});
test('show-more retains both expired and returned rows and explains raw protocol counters',()=>{const records=Object.freeze([Object.freeze({...base}),Object.freeze({...base,requestId:1844,createdAt:1900,finalized:true,finalPrice:parseEther('7.5')})]);const tree=view(records),expired=row(tree,'normal-1843'),returned=row(tree,'normal-1844');assert.match(expired,/已超时/);assert.doesNotMatch(expired,/已回传/);assert.match(returned,/已回传/);assert.doesNotMatch(returned,/已超时/);assert.match(renderToStaticMarkup(tree),/0% 或 0\/1 不代表任务失败/);assert.deepEqual(records.map(r=>r.requestId),[1843,1844]);});
test('verified #242 chain samples pass through real normalization to the correct task result',()=>{assert.ok(ui);const proof=JSON.parse(fs.readFileSync('.tmp-deploy/feed-history-status-242-20261108/live-feed-history.json','utf8'));assert.equal(proof.chainId,97);assert.equal(proof.broadcast,false);const records=proof.records.map(raw=>ui.normalizeFeedRecord({...raw,finalPrice:BigInt(raw.finalPrice)}));for(const raw of proof.records)assert.equal(Number(raw.orderId),242);assert.equal(ui.getHoldingFeedTaskStatus(records.find(r=>r.requestId===1843),proof.timestamp).label,'已超时');assert.equal(ui.getHoldingFeedTaskStatus(records.find(r=>r.requestId===1844),proof.timestamp).label,'已回传');const html=row(view(records,true,proof.timestamp),'normal-1844');assert.match(html,/7.5 CNY/);});
test('holding panel passes current chain-adjusted clock and empty history has no fabricated row',()=>{assert.ok(ui);assert.match(source,/<HoldingValuationTable[\s\S]*?currentTime=\{currentTime\}/);const html=renderToStaticMarkup(view([]));assert.match(html,/暂无喂价记录/);assert.doesNotMatch(html,/Feed #|已回传|已超时/);});
test('HTTPS page reads already-used profile endpoint over same-host HTTPS without an extra request',async()=>{
 const file=path.join(root,'frontend/src/services/feedEngineOrders.ts'),mod={exports:{}},seen=[];
 const body=fs.readFileSync(file,'utf8').replaceAll('import.meta.env','env');
 const out=ts.transpileModule(body,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 new Function('module','exports','env','window','fetch',out)(mod,mod.exports,{VITE_FEED_ENGINE_API_URL:'http://app.example.test'},
  {location:new URL('https://app.example.test/nst/orders'),setTimeout,clearTimeout},async url=>{seen.push(url);return{ok:true,json:async()=>({orders:[profile1861],pagination:{hasMore:false}})};});
 const profiles=await mod.exports.getFeedEngineOrderProfiles();assert.equal(profiles.length,1);assert.deepEqual(seen,['https://app.example.test/api/nst/orders?limit=200&offset=0']);assert.equal(selectSettledSingleNodeFeeds(profiles)['254:1861'].price,parseEther('31'));
});
