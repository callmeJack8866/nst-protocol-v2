const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const root=process.env.SIDEBAR_TEST_ROOT||'.',req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),esbuild=req('esbuild'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server');
function load(f){const m={exports:{}};new Function('require','module','exports',esbuild.buildSync({entryPoints:[path.join(root,f)],bundle:true,write:false,jsx:'automatic',platform:'node',format:'cjs',external:['react','react/jsx-runtime']}).outputFiles[0].text)(req,m,m.exports);return m.exports;}
const utils=load('frontend/src/utils/holdingRiskSnapshot.ts'),{getHoldingRiskSummary}=load('frontend/src/utils/holdingPortfolioRisk.ts'),{HoldingRiskBadge}=load('frontend/src/components/HoldingRiskBadge.tsx');
const source=fs.readFileSync(path.join(root,'frontend/src/pages/MyOrders.tsx'),'utf8'),ast=ts.createSourceFile('MyOrders.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function evaluate(name,vars){const n=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(n,name);const js=ts.transpileModule('exports.result='+n.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText,m={};new Function('exports',...Object.keys(vars),js)(m,...Object.values(vars));return m.result;}
const getHoldingState=evaluate('getHoldingState',{getHoldingRiskSummary}),getHoldingRiskStatus=evaluate('getHoldingRiskStatus',{...utils}),proof=JSON.parse(fs.readFileSync(path.join(root,'test/fixtures/holding-risk-216.json'),'utf8'),(_k,v)=>typeof v==='string'&&/^\d+$/.test(v)?BigInt(v):v),order=proof.order;
assert.equal(proof.read.orderKey,utils.getHoldingRiskReadKey({...order,sellerAdditionalMarginRate:undefined}));
const read={...proof.read,orderKey:utils.getHoldingRiskReadKey(order)};
const withRisk=(status='normal',rate=1000n)=>({...read,seller:{...read.seller,riskStatus:status,currentMarginRateBp:rate}});
const render=(o,r)=>renderToStaticMarkup(React.createElement(HoldingRiskBadge,{state:getHoldingState(o,r)}));

test('#216 captured current Reader response agrees with both detail roles, never actual liquidation',()=>{
 assert.equal(Number(order.status),4);assert.equal(order.currentMargin,10000000000000000000n);assert.equal(read.seller.currentMarginRateBp,0n);
 for(const viewer of['buyer','seller']){
  const own=getHoldingRiskStatus(order,4,viewer,read),other=getHoldingRiskStatus(order,4,viewer==='buyer'?'seller':'buyer',read);
  assert.equal([own,other].includes('liquidation'),true);assert.equal(getHoldingState(order,read).status,'liquidation');
 }
 const html=render(order,read);assert.match(html,/已触发强平线/);assert.match(html,/风险保证金率 0.00% · 强平线 1.00%/);assert.match(html,/role="alert"/);assert.match(html,/border-rose-400\/50/);assert.ok(!html.includes('已强平'));assert.ok(!html.includes('正常'));assert.ok(!html.includes('10.00%'));
});
test('verified normal is green, missing/error/stale/malformed snapshots stay unverified',()=>{
 const normal=withRisk();assert.equal(getHoldingState(order,normal).label,'正常');assert.match(render(order,normal),/emerald/);
 for(const r of[undefined,{}, {...normal,error:'RPC429'}, {...normal,orderKey:'old'}, {...normal,seller:undefined}, {...normal,seller:{riskStatus:99}}, {...normal,seller:{riskStatus:'bad'}}]){
  const s=getHoldingState(order,r);assert.equal(s.label,'风险待核实');assert.equal(s.category,'attention');assert.equal(getHoldingRiskStatus(order,4,'seller',r),'unknown');assert.ok(!render(order,r).includes('emerald'));
 }
});
test('feed, deposit and status changes invalidate old normal data for sidebar and detail together',()=>{
 const normal=withRisk();for(const changes of[{lastFeedPrice:9000000000000000000n},{currentMargin:12000000000000000000n},{status:5}]){
  const current={...order,...changes};assert.equal(getHoldingState(current,normal).status,'unknown');assert.equal(getHoldingRiskStatus(current,Number(current.status),'seller',normal),'unknown');
 }
});
test('option buyer has no margin, seller risk controls aggregate for both wallets',()=>{
 const buyerMalformed={...read,buyer:{riskStatus:'liquidation'},seller:withRisk().seller};assert.equal(getHoldingState(order,buyerMalformed).status,'normal');assert.equal(getHoldingRiskStatus(order,4,'buyer',buyerMalformed),'normal');
 for(const buyer of[undefined,read.buyer])assert.equal(getHoldingState(order,{...read,buyer}).status,'liquidation');
});
test('spread buyer risk is required, known danger wins over partially missing other side',()=>{
 const o={...order,contractStructure:1},r={...withRisk(),orderKey:utils.getHoldingRiskReadKey(o),buyer:undefined};assert.equal(getHoldingState(o,r).label,'风险待核实');
 r.buyer={...read.buyer,riskStatus:'liquidation',currentMarginRateBp:50n,liquidationRateBp:100n};r.seller=undefined;const s=getHoldingState(o,r);assert.equal(s.label,'已触发强平线');assert.match(s.detail,/0.50%/);
});
test('actual risk flag takes precedence, no inference from deposit or margin-call deadline',()=>{
 const o={...order,marginCallDeadline:1800000000},r={...withRisk(),orderKey:utils.getHoldingRiskReadKey(o)};assert.equal(getHoldingState(o,r).status,'normal');
 for(const status of['margin_call','margin_call_timeout','pending_feed_confirm']){const state=getHoldingState(order,withRisk(status,397n));assert.equal(state.status,status);assert.equal(state.category,'attention');assert.ok(!state.label.includes('已强平'));}
 assert.equal(getHoldingState(order,{...read,seller:{...read.seller,currentMarginRateBp:undefined}}).detail,'风险比率待核实');
});
test('per-order map is isolated, unknown and danger never enter normal filter',()=>{
 const normalOrder={...order,orderId:224},normal={...withRisk(),orderKey:utils.getHoldingRiskReadKey(normalOrder)},map={216:read,224:normal},rows=[order,normalOrder];
 assert.deepEqual(rows.filter(o=>getHoldingState(o,map[Number(o.orderId)]).category==='normal').map(o=>Number(o.orderId)),[224]);
 assert.equal(getHoldingState(order,map[224]).label,'风险待核实');delete map[216];assert.equal(getHoldingState(order,map[216]).label,'风险待核实');map[216]=read;assert.equal(getHoldingState(order,map[216]).label,'已触发强平线');
});
test('actual sidebar component renders red and green cards, preserves PnL, selection and callbacks',()=>{
 const selected=[],Portfolio=evaluate('HoldingPortfolioSummary',{React,getHoldingState,HoldingRiskBadge,getOrderSide:(o,a)=>o.buyer.toLowerCase()===a.toLowerCase()?'buyer':'seller',calculatePnL:o=>({floating:Number(o.orderId)===216?-17.65:5.71,net:0,verified:false}),getDirectionLabel:()=> '看涨 Call',getContractStructureLabel:()=> '期权结构',getSettlementCurrencyLabel:()=> 'USDT',SectionCard:({children})=>React.createElement('section',null,children),NstSelect:()=>null,ActionButton:({children})=>React.createElement('button',null,children),Link:({children,to})=>React.createElement('a',{href:to},children)}),normalOrder={...order,orderId:224},normal={...withRisk(),orderKey:utils.getHoldingRiskReadKey(normalOrder)};
 for(const account of[order.seller,order.buyer]){
  const element=Portfolio({orders:[normalOrder,order],account,feeRecordsByOrder:{},riskSnapshotsByOrder:{216:read,224:normal},selectedOrderId:216,holdingFilter:'all',compact:false,onSelectOrder:id=>selected.push(id),onFilterChange:()=>{},onToggleCompact:()=>{}}),html=renderToStaticMarkup(element);
  assert.match(html,/已触发强平线/);assert.match(html,/正常/);assert.match(html,/-17.65/);assert.match(html,/待资金流水核验/);
  const buttons=[];function walk(n){if(!React.isValidElement(n))return;if(n.type==='button'&&n.key!==null)buttons.push(n);React.Children.forEach(n.props.children,walk);}walk(element);assert.equal(buttons.find(b=>b.props['aria-pressed']).key,'216');buttons[0].props.onClick();
 }assert.deepEqual(selected,[224,224]);
});
test('all/live filtering, memo refresh and both detail statuses use the shared current read',()=>{
 assert.match(source,/riskSnapshotsByOrder=\{riskSnapshotsByOrder\}/);assert.match(source,/getHoldingState\(order,riskSnapshotsByOrder\[Number\(order.orderId\)\]\)/);
 assert.match(source,/\[holdingFilter, orders, statusFilter,riskSnapshotsByOrder\]/);assert.match(source,/getHoldingRiskStatus\(order, status, viewerSide, riskSnapshots\)/);assert.match(source,/getHoldingRiskStatus\(order, status, counterSide, riskSnapshots\)/);
 assert.ok(!source.includes("if (status === ORDER_STATUS.MATCHED) return { label:"));
});
