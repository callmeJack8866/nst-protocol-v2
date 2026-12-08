const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const { test } = require('node:test'), { createRequire } = require('module');
const req = createRequire(path.resolve('frontend/package.json'));
const React = req('react'), ts = req('typescript'), { renderToStaticMarkup } = req('react-dom/server');
const prefix = process.env.QUOTE_SOURCE_PREFIX || '';
const read = file => fs.readFileSync(path.join(prefix, file), 'utf8');
const page = read('frontend/src/pages/MyOrders.tsx');
const ast = ts.createSourceFile('MyOrders.tsx', page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const transpile = source => ts.transpileModule(source, {compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function components(file) {
  const exports = {};
  new Function('exports','React','createElement','useEffect','useState',transpile(read(file).replace(/^import .*;$/gm,'')))(exports,React,React.createElement,()=>{},React.useState);
  return exports;
}
const rows = components('frontend/src/components/QuoteConditionRow.tsx');
const headings = components('frontend/src/components/QuoteOrderHeading.tsx');
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));
function find(predicate) { let result; function walk(node){if(predicate(node))result=node; ts.forEachChild(node,walk);} walk(ast); return result; }
function extracted(name, deps = {}) {
  const node = find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);
  assert.ok(node, name);
  return new Function(...Object.keys(deps), transpile(node.getText(ast))+`;return ${name};`)(...Object.values(deps));
}
test('one shared three-line heading: actions at right, number only once, metadata together',()=>{
 const html=render(headings.QuoteOrderHeading,{title:'标的名（CODE）',number:'买单 212 · #B-00212',tags:'期权结构',created:'创建时间 TIME',market:'CODE · MARKET',actions:React.createElement('button',null,'查看订单详情')});
 assert.equal((html.match(/#B-00212/g)||[]).length,1);
 assert.match(html,/quote-template-meta[^>]*><span>创建时间 TIME<\/span><span>CODE · MARKET<\/span>/);
 for(const cls of ['quote-template-title','quote-template-tags','quote-template-meta','quote-template-actions'])assert.ok(html.includes(cls));
 assert.equal((page.match(/<QuoteOrderHeading/g)||[]).length,3);
});
test('seller terms: four real metrics, one details control, no duplicate title/status',()=>{
 const html=render(rows.QuoteSellerTerms,{items:[{label:'卖方报价开仓费率',value:'4.00%'},{label:'卖方初始保证金率',value:'12.00%'},{label:'结算币种',value:'USDT'},{label:'已更改',value:'2项'}],action:React.createElement('button',null,'更改参数详情')});
 for(const value of ['我方开仓费率','我方初始保证金率','4.00%','12.00%','USDT','2项'])assert.ok(html.includes(value));
 assert.equal((html.match(/<button/g)||[]).length,1);assert.ok(!html.includes('报价处理结果')&&!html.includes('报价时间'));
});
for(const [price,formatted] of [['6.8 CNY','6.80'],['0.0001 CNY','0.0001'],['65000 CNY','65,000.00']])test(`price ${price}: numerical precision and separate currency`,()=>{
 const html=render(rows.QuoteTradeInfo,{seller:'买方已选择成交',status:'已接受并锁定',feedStatus:'待我方确认',price,currency:'CNY',currencyLabel:'标的币种',priceSource:'Feed 协议',priceTimestamp:'2026/09/23 17:02:18'});
 assert.ok(html.includes(formatted)&&!html.includes(price));assert.ok(html.includes('标的币种')&&html.includes('来源：Feed 协议')&&html.includes('17:02:18'));
 assert.ok(html.includes('quote-feed-waiting')&&html.includes('ph-circle'));
});
test('missing initial price has placeholder, no invented provenance',()=>{
 const html=render(rows.QuoteTradeInfo,{seller:'卖方A',status:'已接受并锁定',feedStatus:'等待喂价',price:'',currency:''});
 assert.ok(html.includes('--')&&!html.includes('来源：')&&!html.includes('0.00'));
});
test('parameter comparison really sits inside the explicit details gate',()=>{
 const label=find(n=>ts.isJsxText(n)&&n.getText(ast).trim()==='参数对比');assert.ok(label);
 let node=label,condition;
 while(node){if(ts.isConditionalExpression(node)&&node.condition.getText(ast)==='sellerQuoteDetailsOpen'){condition=node;break;}node=node.parent;}
 assert.ok(condition,'default card must not render parameter table');assert.equal(condition.whenFalse.getText(ast),'null');
});
test('no extra progress panels inside inquiry and quoting templates; retry banner remains while active',()=>{
 assert.ok(page.includes('!quotingCard && !isBuyerInquiryOrder ? <OrderProgressPanel'));
 for(const node of [find(n=>ts.isJsxElement(n)&&n.openingElement.tagName.getText(ast)==='QuoteCardDetails')])assert.ok(!node.getText(ast).includes('OrderProgressPanel'));
 assert.ok(page.includes('workingOrderId !== null || acceptRetry'));
});
test('default-expanded modules collapse on their very first click',()=>{
 assert.ok(page.includes('expandedBuyerInquiryIds[orderId] !== false'));
 for(const state of ['setExpandedBuyerInquiryIds','setExpandedSellerQuoteIds','setExpandedPublicSellerQuoteIds'])assert.ok(page.includes(`${state}((prev) => ({ ...prev, [orderId]: prev[orderId] === false }))`));
});
test('quote decision controls preserve permissions and rejection is left of acceptance',()=>{
 assert.ok(page.includes('busy || openOrderExpired || !quoteLifecycle.canBuyerAct'));
 assert.match(page,/canSellerDecideInitial = selectedSellerInitial && initialAnchorPriceReady && initialWindow\.canDecide/);
 const start=page.indexOf('{selectedSellerInitial || Number(order.quoteStatus ?? 0) === 1 ? <QuoteTradeInfo');
 assert.ok(start >= 0);
 const seller=page.slice(start,page.indexOf('</QuoteTradeInfo>',start));
 assert.equal((seller.match(/disabled=\{busy \|\| !canSellerDecideInitial\}/g)||[]).length,2);
 assert.ok(seller.includes('handleRejectTradeAfterInitialFeed(order)')&&seller.includes('handleConfirmTradeAfterInitialFeed(order)'));
 assert.ok(seller.indexOf('handleRejectTradeAfterInitialFeed(order)')<seller.indexOf('handleConfirmTradeAfterInitialFeed(order)'));
});
test('visible count = valid pending plus selected, rejected/cancelled/expired excluded',()=>{
 const declaration=find(n=>ts.isVariableDeclaration(n)&&n.name.getText(ast)==='visibleQuoteCapacity');assert.ok(declaration);
 const calculate=new Function('isBuyerInquiryOrder','activeQuotes','displayQuotes','quoteCapacity','return '+transpile('const value='+declaration.initializer.getText(ast)).replace(/^const value = /,'').replace(/;\s*$/,''));
 const valid=(quotes)=>quotes.filter(q=>q.status===0&&(!q.expiresAt||q.expiresAt>100));
 for(const [quotes,expected]of [[[{status:2},{status:1}],1],[[{status:0},{status:1},{status:2},{status:3},{status:4}],2],[[{status:0,expiresAt:99},{status:2}],0],[[{status:0},{status:0}],2]])assert.equal(calculate(true,valid(quotes),quotes,0),expected);
 assert.equal(calculate(true,Array(6).fill({}),[{status:1}],0),5);
 assert.equal(calculate(false,[],[],3),3);
});
test('quote ordinal remains chronological after selection, does not reorder accepted quote first',()=>{
 const sort=extracted('getDisplayQuotes');const quotes=[{quoteId:2,createdAt:200,status:1},{quoteId:1,createdAt:100,status:2}];
 assert.deepEqual(sort({quotes}).map(q=>q.quoteId),[1,2]);assert.equal(quotes[0].quoteId,2);
});
test('Feed source/time come from verified returned event, not request initiation time',()=>{
 assert.ok(page.includes("event.name === 'InitialFeedPriceReady'")&&page.includes("event.source === 'core'"));
 assert.ok(page.includes('Number(event.args.timestamp) >= Number(order.matchedAt || 0)'));
 assert.ok(page.includes('formatFullDateTime(Number(initialPriceProof.args.timestamp))'));
 assert.ok(!page.includes('priceTimestamp={formatFullDateTime(feedEngineProfile'));
});
test('geometry uses same row frames, spacing and responsive wrap without redesigning colors',()=>{
 const css=read('frontend/src/components/quoteConditions.css');
 assert.ok(css.includes('.quote-order-card .space-y-2 { display: grid; gap: 6px; }'));
 assert.ok(css.includes('@media (max-width: 560px)')&&css.includes('.quote-template-actions { grid-area: auto / 1'));
 assert.ok(css.includes('grid-template-columns: repeat(4, minmax(0, 1fr))'));
});
