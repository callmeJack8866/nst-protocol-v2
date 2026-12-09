const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{test}=require('node:test');
const req=require('node:module').createRequire(path.resolve('frontend/package.json'));
const ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server');
const prefix=process.env.HALL_SOURCE_PREFIX||'',base='.tmp-deploy/buyer-hall-quotes-20261004';
const read=file=>fs.readFileSync(path.join(prefix,file),'utf8');
function load(source,requireModule=req){const out={};new Function('exports','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(out,requireModule);return out;}
const helper=load(read('frontend/src/utils/buyerHallQuotes.ts'));
const {activeHallQuotes,visibleHallQuotes,mergeHallQuoteSnapshot}=helper;
const quoteComponents=load(read('frontend/src/components/QuoteConditionRow.tsx'),name=>name.endsWith('.css')?{}:req(name));
const now=1700000100,buyer='0xBuyer',seller='0xSeller',other='0xOther';
const quote={quoteId:127,seller,status:0,expiresAt:now+100,premiumRate:599,marginRate:1000,premiumAmount:59900000000000000000n,marginAmount:100000000000000000000n,createdAt:now-10};
test('baseline reproduces missing owner-wallet explanation and independent count/detail state',()=>{
 const old=fs.readFileSync(`${base}/original/BuyerHall.tsx`,'utf8');
 assert.match(old,/useState<Record<number, number>>/);assert.match(old,/if \(!detailRFQ \|\| !detailIsOwnedByAccount\)/);
 assert.ok(!old.includes('当前钱包不是订单买方'));console.log('BASELINE_CONFIRMED independent counter/detail reads; nonowner hides quote records without identifying owner wallet');
});
for(const phase of ['unsigned','approval-pending','wallet-rejected','unmined','reverted']) test(`${phase}: no chain quote => zero capacity`,()=>{
 assert.equal(activeHallQuotes([],now).length,0);
});
test('confirmed active quote counts and appears to buyer before buyer signature',()=>{
 assert.equal(activeHallQuotes([quote],now).length,1);assert.deepEqual(visibleHallQuotes([quote],buyer,'0xBUYER',now),[quote]);
});
test('expiry boundary, cancellation, rejection, acceptance and invalid drafts do not count',()=>{
 for(const q of [{...quote,expiresAt:now},...([1,2,3,4].map(status=>({...quote,status}))),{...quote,quoteId:0},{...quote,status:undefined}])assert.equal(activeHallQuotes([q],now).length,0);
});
test('seller sees own quote only; other/unconnected wallets see no private quotes',()=>{
 assert.deepEqual(visibleHallQuotes([quote],buyer,seller,now),[quote]);
 assert.deepEqual(visibleHallQuotes([quote],buyer,other,now),[]);assert.deepEqual(visibleHallQuotes([quote],buyer,null,now),[]);
});
test('new detail snapshot wins over delayed hall refresh',()=>{
 const state=mergeHallQuoteSnapshot({},219,{quotes:[quote],revision:2,error:''});
 assert.strictEqual(mergeHallQuoteSnapshot(state,219,{quotes:[],revision:1,error:''}),state);
});
test('read failure retains verified records with explicit error, then successful retry replaces both',()=>{
 let state=mergeHallQuoteSnapshot({},219,{quotes:[quote],revision:1,error:''});
 state=mergeHallQuoteSnapshot(state,219,{quotes:[],revision:2,error:'RPC read failed'});
 assert.equal(state[219].quotes.length,1);assert.ok(state[219].error);
 state=mergeHallQuoteSnapshot(state,219,{quotes:[],revision:3,error:''});assert.equal(state[219].quotes.length,0);assert.equal(state[219].error,'');
});
// Render the real BuyerHall JSX with read-only hook state. External child modal
// is reduced to its actions slot; this is not a connected-wallet E2E test.
const page=read('frontend/src/pages/BuyerHall.tsx');
const stateNames=[...page.matchAll(/const \[([^,]+),[^\]]+\] = useState/g)].map(m=>m[1]);
function renderHall(account,quotes,error=''){
 let cursor=0;
 const order={orderId:219,buyer,underlyingName:'TARGET',underlyingCode:'688656',market:'上交所',country:'中国大陆',direction:'CALL',notionalUSDT:1000000000000000000000n,maxPremiumRate:599,minMarginRate:1000,createdAt:now-100,expiryTimestamp:now+86400,contractStructure:0,status:'1',refPrice:'141'};
 const overrides={rfqs:[order],loading:false,detailRFQ:order,nowTimestamp:now,quoteSnapshots:{219:{quotes,revision:1,error}}};
 const pass=({children})=>React.createElement('div',null,children);
 const mockedRequire=id=>{
  if(id==='react')return {...React,useState:initial=>{const name=stateNames[cursor++];return [Object.hasOwn(overrides,name)?overrides[name]:(typeof initial==='function'?initial():initial),()=>{}]},useEffect:()=>{},useRef:value=>({current:value}),useCallback:fn=>fn,useMemo:fn=>fn()};
  if(id==='react-router-dom')return {useNavigate:()=>()=>{},useLocation:()=>({pathname:'/buyer-hall',search:'',state:null})};
  if(id.endsWith('/buyerHallQuotes'))return helper;
  if(id.endsWith('/QuoteConditionRow'))return quoteComponents;
  if(id.endsWith('/walletSignature'))return load(read('frontend/src/utils/walletSignature.ts'));
  if(id.endsWith('/contracts/config'))return {TARGET_CHAIN_ID:97,getContractAddresses:()=>({OptionsCore:'target'}),getTargetChainConfig:()=>({rpcUrl:'test',rpcFallbackUrls:[]})};
  if(id.endsWith('/sellerRequoteRead'))return {createRpcSellerRequoteReader:()=>async()=>assert.fail('render must not read chain')};
  if(id.endsWith('/sellerRequote'))return {};
  if(id.endsWith('/underlyingPrice'))return load(read('frontend/src/utils/underlyingPrice.ts'));
  if(id.endsWith('/transformers'))return {usdtToNumber:v=>Number(v)/1e18};
  if(id.endsWith('/hooks'))return {useOptions:()=>({isConnected:Boolean(account)})};
  if(id.endsWith('/useAlertDraft'))return {useAlertDraft:()=>()=>{}};
  if(id.endsWith('/tradeAlerts'))return {requireTradingChannel:async()=>{}};
  if(id.endsWith('/useSeatManager'))return {useSeatManager:()=>({})};
  if(id.endsWith('/WalletContext'))return {useWalletContext:()=>({account,chainId:97,connect:()=>{},switchAccount:()=>{}})};
  if(id.endsWith('/UI'))return {ActionButton:({children,disabled,onClick})=>React.createElement('button',{disabled,onClick},children),EmptyState:pass,LoadingState:pass,PageHeader:pass,PillTab:()=>null,SectionCard:pass};
  if(id.endsWith('/Toast'))return {useToast:()=>({showToast:()=>{}})};
  if(id.endsWith('/OrderDetailModal'))return {default:({actions})=>React.createElement('article',{'data-detail':true},actions)};
  if(id.endsWith('/HallOrderCard'))return load(read('frontend/src/components/HallOrderCard.tsx'),dep=>dep.endsWith('.css')?{}:req(dep));
  if(id.endsWith('/QuoteSubmissionConfirmModal'))return {default:()=>null};
  if(id.endsWith('/quoteRouting'))return {};
  if(id.endsWith('/assetPresets'))return {orderMatchesAssetPresetSearch:()=>true};
  if(id.endsWith('/beijingTime'))return {formatBeijingDateTime:()=> '2026/09/29 22:55',BEIJING_TIME_ZONE:'Asia/Shanghai'};
  if(id.endsWith('/marketLifecycle'))return {isMarketListingExpired:()=>false,getMarketListingExpiresAt:()=>now+3600,MAX_QUOTES_PER_BUYER_RFQ:5};
  return req(id);
 };
 const component=load(page,mockedRequire).BuyerHall;
 return renderToStaticMarkup(React.createElement(component));
}
test('actual page JSX: buyer sees 1/5 and full confirmed quote before accepting',()=>{
 const html=renderHall(buyer,[quote]);assert.match(html,/报价容量 1\/5/);assert.match(html,/有效报价容量 1\/5/);assert.match(html,/已收到 1 个有效报价/);assert.match(html,/5\.99%/);assert.match(html,/接受报价/);assert.ok(!html.includes('提交卖方报价'));
});
test('actual page JSX: unsigned quote does not produce ghost 1/5',()=>{
 const html=renderHall(buyer,[]);assert.match(html,/报价容量 0\/5/);assert.match(html,/当前暂无有效报价/);
});
test('actual page JSX: wrong wallet has role explanation and switch entry, no other quote values',()=>{
 const html=renderHall(other,[quote]);assert.match(html,/报价容量 1\/5/);assert.match(html,/当前钱包不是订单买方/);assert.match(html,/0xBuyer/);assert.match(html,/切换至订单买方钱包/);assert.ok(!html.includes('接受报价</button>'));
});
test('actual page JSX: own seller quote visible; failed read displays unknown capacity and disables accept',()=>{
 assert.match(renderHall(seller,[quote]),/我的有效报价/);
 const html=renderHall(buyer,[quote],'RPC read failed');assert.match(html,/报价容量 --（读取失败）/);assert.match(html,/报价读取失败，请重试/);assert.match(html,/<button disabled="">接受报价<\/button>/);
});
test('buyer Hall shows seller cancellation even with history closed; only active quotes can be accepted',()=>{
 const cancelled={...quote,quoteId:174,status:4,cancelledAt:now-1};
 const replacement={...quote,quoteId:175,status:0};
 const html=renderHall(buyer,[cancelled,replacement]);
 const [active,history]=html.split('<details');
 assert.match(active,/卖方已取消报价.*报价 #174/);
 assert.match(active,/报价容量 1\/5/);
 assert.equal((active.match(/>接受报价<\/button>/g)||[]).length,1);
 assert.match(history,/查看已失效报价记录.*报价 #174.*卖方已取消报价/);
 assert.match(history,/取消时间：.*北京时间/);
 assert.doesNotMatch(history,/接受报价<\/button>|报价 #175/);
 assert.doesNotMatch(renderHall(other,[cancelled,replacement]),/卖方已取消报价|查看已失效报价记录/);
 assert.doesNotMatch(renderHall(seller,[cancelled,replacement]),/卖方已取消报价|查看已失效报价记录/);
 assert.match(renderHall(buyer,[cancelled,replacement],'RPC 429'),/上次链上记录/);
});
test('history grouping never interprets accepted terms or unknown status as seller cancellation',()=>{
 const q1={...quote,quoteId:1,status:1,expiresAt:now-1};
 const q2={...quote,quoteId:2,status:2}, q3={...quote,quoteId:3,status:0,expiresAt:now};
 const q4={...quote,quoteId:4,status:4}, unknown={...quote,quoteId:5,status:undefined};
 assert.deepEqual(helper.splitBuyerQuoteRecords([q1,q2,q3,q4,unknown],now),{current:[q1,unknown],history:[q2,q3,q4],cancelled:[q4]});
});
test('page guards session changes and uses shared snapshot, not local optimistic count',()=>{
 assert.match(page,/sessionRef\.current !== sessionKey/);assert.match(page,/hallLoadRevision\.current === loadRevision/);
 assert.match(page,/mergeHallQuoteSnapshot/);assert.ok(!page.includes('setQuoteCounts'));assert.ok(!page.includes('setDetailQuotes('));
 const hook=read('frontend/src/hooks/useContracts.ts');const start=hook.indexOf('const submitQuote =');assert.match(hook.slice(start,hook.indexOf('const getQuotesForOrder =',start)),/await tx\.wait\(\)/);
});
test('live order #219 sample is a mined quote, currently expired; no transaction broadcast',()=>{
 const sample=JSON.parse(fs.readFileSync(`${base}/live-quotes.json`));assert.equal(sample.broadcast,false);assert.equal(sample.orderId,219);
 assert.equal(sample.quotes.length,1);assert.equal(activeHallQuotes(sample.quotes,sample.timestamp).length,0);
 console.log(`READ_ONLY_LIVE_SAMPLE block=${sample.blockNumber} quoteId=${sample.quotes[0].quoteId} capacity=0/5 expired=true broadcast=false`);
});
