const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server'),{Interface}=req('ethers');
const prefix=process.env.ACCEPTANCE_ROOT||'',page=fs.readFileSync(prefix+'frontend/src/pages/MyOrders.tsx','utf8');
const statuses={RFQ_CREATED:0,QUOTING:1,MATCHED:2,WAITING_INITIAL_FEED:3,LIVE:4,CANCELLED:10};
const addr=n=>'0x'+String(n).padStart(40,'0'),buyer=addr(1),seller=addr(2),core=addr(3),id=259,quote={quoteId:162,seller,status:0};
const expected={orderId:id,buyer,seller,core},raw={orderId:id,buyer,status:1,quotes:[quote]},acceptedAt=1795982474;
const iface=new Interface(['event InitialFeedRequired(uint256 indexed orderId,address indexed buyer,address indexed seller,uint256 timestamp)']);
const event=(orderId=id,eventBuyer=buyer,eventSeller=seller)=>({address:core,...iface.encodeEventLog('InitialFeedRequired',[orderId,eventBuyer,eventSeller,acceptedAt])});
const receipt={status:1,blockNumber:1234,from:buyer,to:core,logs:[event()]};
const transpile=(s,jsx)=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx}}).outputText;
function label(open, expired, phaseLabel){
 const section=page.slice(page.indexOf(') : isBuyerInquiryOrder ? ('),page.indexOf(') : isBuyerInquiryOrder ? (')+2500);
 const source=section.match(/<QuoteOrderTag tone="status"[^>]*>[\s\S]*?<\/QuoteOrderTag>/)[0];
 const result=new Function('React','QuoteOrderTag','buyerInquiryOpen','openOrderExpired','phaseLabel','buyerInquiryStatusLabel',transpile('return ('+source+');',ts.JsxEmit.React))(React,({children})=>React.createElement('span',null,children),open,expired,phaseLabel,'报价读取失败');
 return renderToStaticMarkup(result);
}
if(process.argv.includes('--baseline')){
 assert.equal(label(false,false,'报价已接受，待初始喂价'),'<span>询价中</span>');
 assert.match(page,/await acceptQuote\(Number\(latestQuote\.quoteId\)/);
 console.log('BASELINE_CONFIRMED: status-3 buyer card renders 询价中 despite verified 待初始喂价');
}else{
 const m={exports:{}},file=prefix+'frontend/src/utils/buyerQuoteAcceptance.ts';
 new Function('require','module','exports',transpile(fs.readFileSync(file,'utf8')))(name=>name.endsWith('orderStatus')?{ORDER_STATUS:statuses}:req(name),m,m.exports);
 const {readBuyerQuoteAcceptance,applyBuyerQuoteAcceptance,mergeBuyerOrderRead}=m.exports;
 test('actual buyer card badge uses the confirmed phase even when quotes fail; open RFQs retain their badge',()=>{
  assert.equal(label(false,false,'报价已接受，待初始喂价'),'<span>报价已接受，待初始喂价</span>');
  assert.equal(label(false,false,'待卖方确认标的价格'),'<span>待卖方确认标的价格</span>');
  assert.equal(label(true,false,'插值'),'<span>询价中</span>');assert.equal(label(true,true,'插值'),'<span>已过期</span>');
  assert.match(page,/buyerInquiryOpen && <><button[\s\S]*?取消询价/);
 });
 test('only the successful core receipt for the matching order, buyer and selected seller promotes RFQ',()=>{
  for(const m of [{status:0},{to:addr(4)},{from:addr(4)},{logs:[event(258)]},{logs:[event(id,seller,buyer)]},{logs:[{...event(),address:addr(7)}]}])assert.equal(readBuyerQuoteAcceptance({...receipt,...m},expected),null);
  const proof=readBuyerQuoteAcceptance(receipt,expected),snapshot=applyBuyerQuoteAcceptance(raw,quote,proof);
  assert.equal(snapshot.status,3);assert.equal(snapshot.matchedAt,acceptedAt);assert.equal(snapshot.quotes[0].status,1);
  assert.equal(applyBuyerQuoteAcceptance({...raw,status:10,__buyerOrderReadBlock:1239},quote,proof).status,10);
 });
 test('late RFQ snapshots cannot regress a receipt; newer confirmed final status or real reopen still apply',()=>{
  const snapshot=applyBuyerQuoteAcceptance(raw,quote,readBuyerQuoteAcceptance(receipt,expected));
  assert.equal(mergeBuyerOrderRead(snapshot,raw),snapshot);assert.equal(mergeBuyerOrderRead(snapshot,{...raw,__buyerOrderReadBlock:1233}),snapshot);
  assert.equal(mergeBuyerOrderRead(snapshot,{...raw,status:2,__buyerOrderReadBlock:1235}).status,2);
  assert.equal(mergeBuyerOrderRead(snapshot,{...raw,status:10,__buyerOrderReadBlock:1236}).status,10);
  assert.equal(mergeBuyerOrderRead(snapshot,{...raw,status:1,__buyerOrderReadBlock:1236}).status,1);
 });
 test('the actual buyer handler applies receipt on the selected wallet before refresh, without waiting for quotes to reload',async()=>{
  const source=page.slice(page.indexOf('  const handleAcceptQuote ='),page.indexOf('  const handleConfirmTradeAfterInitialFeed ='));
  for(const switchDuring of [false,true]){
   const session={current:'97:'+buyer},trace=[];let state=[raw];
   const deps={account:buyer,chainId:97,targetChain:{chainId:97},activeOrdersAccountRef:session,acceptInFlight:{current:false},getStatusValue:o=>o.status,currentTime:0,
    isOpenBuyerQuotePhase:m.exports.isOpenBuyerQuotePhase,isOpenOrderExpired:()=>false,lockQuoteOperation:()=>true,unlockQuoteOperation:()=>{},setAcceptProgress:()=>{},setAcceptRetry:()=>{},setWorkingOrderId:()=>{},showToast:()=>{},
    prepareQuoteStep:p=>p,getOrder:async()=>raw,getQuotesForOrder:async()=>[quote],setBuyerOrders:f=>{state=f(state);trace.push(state[0].status);},ORDER_STATUS:statuses,isActiveQuote:()=>true,
    acceptQuote:async()=>{if(switchDuring)session.current='97:'+seller;return receipt;},readBuyerQuoteAcceptance,applyBuyerQuoteAcceptance,isSameAddress:(a,b)=>a===b,getContractAddresses:()=>({OptionsCore:core}),acceptedBuyerBlocks:{current:new Map()},refreshOrders:()=>trace.push('refresh')};
   await new Function(...Object.keys(deps),transpile(source)+'\nreturn handleAcceptQuote;')(...Object.values(deps))(raw,quote);
   assert.deepEqual(trace,switchDuring?[1]:[1,3,'refresh']);
  }
 });
}
