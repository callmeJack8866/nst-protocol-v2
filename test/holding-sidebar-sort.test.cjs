const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server'),esbuild=req('esbuild');
const root=process.env.SIDEBAR_TEST_ROOT||'.',file=path.join(root,'frontend/src/pages/MyOrders.tsx'),source=fs.readFileSync(file,'utf8'),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function evaluate(text,vars){const js=ts.transpileModule('exports.value='+text,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText,m={};new Function('exports',...Object.keys(vars),js)(m,...Object.values(vars));return m.value;}
function declaration(name){let text;function walk(n){if(ts.isVariableDeclaration(n)&&n.name.getText(ast)===name)text=n.initializer.getText(ast);if(ts.isFunctionDeclaration(n)&&n.name?.text===name)text=n.getText(ast);ts.forEachChild(n,walk);}walk(ast);assert.ok(text,name);return text;}
const ORDER_STATUS={RFQ_CREATED:0,QUOTING:1,MATCHED:2,WAITING_INITIAL_FEED:3,LIVE:4,WAITING_FINAL_FEED:5,PENDING_SETTLEMENT:6,ARBITRATION:7,SETTLED:8,LIQUIDATED:9,CANCELLED:10};
const ZERO_ADDRESS='0x'+'0'.repeat(40),account='0x'+'1'.repeat(40),seller='0x'+'2'.repeat(40);
function load(f){const m={exports:{}};new Function('require','module','exports',esbuild.buildSync({entryPoints:[path.join(root,f)],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',external:['react','react/jsx-runtime']}).outputFiles[0].text)(req,m,m.exports);return m.exports;}
const {getHoldingRiskSummary}=load('frontend/src/utils/holdingPortfolioRisk.ts'),{getHoldingRiskReadKey}=load('frontend/src/utils/holdingRiskSnapshot.ts'),{HoldingRiskBadge}=load('frontend/src/components/HoldingRiskBadge.tsx');
const getStatusValue=o=>Number(o.status),getHoldingState=evaluate(declaration('getHoldingState'),{getHoldingRiskSummary});
const filterOrders=evaluate(declaration('filterOrders'),{ORDER_STATUS,ZERO_ADDRESS,getStatusValue,getPreTradeOrderTab:()=>null,isExpiredMarketWindowOrder:()=>false,isSellerQuoteExpired:()=>false});
const risksFor=input=>Object.fromEntries(input.map(o=>[Number(o.orderId),{seller:{riskStatus:Number(o.status)===5?'locked':o.marginCallDeadline?'margin_call':'normal',currentMarginRateBp:1000n,liquidationRateBp:100n},orderKey:getHoldingRiskReadKey(o)}]));
function sidebar(input,statusFilter='all',holdingFilter='all'){
 const riskSnapshotsByOrder=risksFor(input);
 const visibleHoldingOrders=filterOrders(input,'live',0,account).filter(o=>holdingFilter==='all'||getHoldingState(o,riskSnapshotsByOrder[Number(o.orderId)]).category===holdingFilter);
 return evaluate(declaration('sidebarHoldings'),{statusFilter,visibleHoldingOrders,sourceOrders:input,filterOrders,currentTime:0,account,holdingFilter,getHoldingState,riskSnapshotsByOrder});
}
const order=(id,extra={})=>({orderId:id,status:4,buyer:account,seller,underlyingName:'标的 '+id,underlyingCode:'TEST',...extra});
const ids=rows=>rows.map(o=>Number(o.orderId));
test('all sidebar sorts newest numeric order ID first, matching live sidebar',()=>{
 const input=[99,118,135,140,144,242,9,1000].map(order),expected=[1000,242,144,140,135,118,99,9];
 assert.deepEqual(ids(sidebar(input,'all')),expected);assert.deepEqual(ids(sidebar(input,'live')),expected);
});
test('sorting does not mutate frozen shared arrays or order objects',()=>{const input=Object.freeze([order(99),order(242),order(118)].map(Object.freeze));for(const tab of['all','live'])assert.deepEqual(ids(sidebar(input,tab)),[242,118,99]);assert.deepEqual(ids(input),[99,242,118]);});
test('all and live keep identical normal, attention and exercise filters and exclude non-holdings',()=>{
 const input=[order(238),order(242,{marginCallDeadline:100}),order(241,{status:5}),order(243,{status:10}),order(244,{status:3}),order(245,{status:6})];
 for(const[filter,expected]of[['all',[242,241,238]],['normal',[238]],['attention',[242]],['exercise',[241]]])for(const tab of['all','live'])assert.deepEqual(ids(sidebar(input,tab,filter)),expected,tab+':'+filter);
});
test('every holding remains in the list without a newest-N truncation',()=>{const input=Array.from({length:40},(_,i)=>order(i+1));for(const tab of['all','live']){const rows=sidebar(input,tab);assert.equal(rows.length,40);assert.equal(rows[0].orderId,40);assert.equal(rows.at(-1).orderId,1);}});
test('empty, one-order and delayed arrivals remain sorted in both tabs',()=>{for(const tab of['all','live']){assert.deepEqual(sidebar([],tab),[]);assert.deepEqual(ids(sidebar([order('242')],tab)),[242]);assert.deepEqual(ids(sidebar([order(242),order(99),order(243),order(118)],tab)),[243,242,118,99]);}});
test('actual portfolio component renders sorted buttons, preserves selection and opens the clicked order',()=>{
 const selected=[],Portfolio=evaluate(declaration('HoldingPortfolioSummary'),{React,getOrderSide:()=> 'buyer',calculatePnL:()=>({floating:0,net:0,verified:false}),getHoldingState,HoldingRiskBadge,getDirectionLabel:()=> '看涨 Call',getContractStructureLabel:()=> '期权结构',getSettlementCurrencyLabel:()=> 'USDT',SectionCard:({children})=>React.createElement('section',null,children),NstSelect:()=>null,ActionButton:({children,onClick})=>React.createElement('button',{onClick},children),Link:({children,to})=>React.createElement('a',{href:to},children)});
 for(const tab of['all','live']){
  const element=Portfolio({orders:sidebar([order(99),order(242),order(118)],tab),account,feeRecordsByOrder:{},selectedOrderId:118,holdingFilter:'all',compact:false,onSelectOrder:id=>selected.push(id),onFilterChange:()=>{},onToggleCompact:()=>{}});
  const html=renderToStaticMarkup(element).replace(/<!--.*?-->/g,'');assert.ok(html.indexOf('#242')<html.indexOf('#118')&&html.indexOf('#118')<html.indexOf('#99'));assert.match(html,/我的持仓（3）/);
  const buttons=[];function walk(node){if(!React.isValidElement(node))return;if(node.type==='button'&&node.key!==null)buttons.push(node);React.Children.forEach(node.props.children,walk);}walk(element);
  assert.equal(buttons.find(b=>b.props['aria-pressed']).key,'118');buttons[0].props.onClick();
 }assert.deepEqual(selected,[242,242]);
});
