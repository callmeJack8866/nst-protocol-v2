const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),esbuild=req('esbuild'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server'),{Interface}=req('ethers');
const root=process.env.EXERCISE_ENTRY_ROOT||'.';
function load(file){const entry=path.join(root,file);if(!fs.existsSync(entry))return{};const js=esbuild.buildSync({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'cjs'}).outputFiles[0].text,m={exports:{}};new Function('require','module','exports',js)(req,m,m.exports);return m.exports;}
function source(file){return fs.readFileSync(path.join(root,file),'utf8');}
function ast(file){return ts.createSourceFile(file,source(file),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);}
function evaluate(expression,vars){const js=ts.transpileModule('exports.value='+expression,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText,m={exports:{}};new Function('exports',...Object.keys(vars),js)(m.exports,...Object.values(vars));return m.exports.value;}
const workspace=load('frontend/src/utils/orderWorkspace.ts'),exercise=load('frontend/src/utils/exerciseRequest.ts');
const flush=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r));};
test('one canonical exercise entry implementation exists',()=>{assert.equal(typeof workspace.orderWorkspacePath,'function');assert.equal(typeof exercise.submitBuyerExercise,'function');});
test('workspace links preserve exact order and network, reject malformed IDs, and never execute an action',()=>{
 assert.equal(workspace.orderWorkspacePath(242,97),'/orders?chainId=97&orderId=242');assert.equal(workspace.orderWorkspacePath('242',56),'/orders?chainId=56&orderId=242');
 for(const id of[0,-1,NaN,'242x',1.5])assert.equal(workspace.orderWorkspacePath(id,97),'/orders');assert.equal(workspace.orderWorkspacePath(242,1),'/orders');
});
test('oldest-first contract indices are sorted before limiting; newest #242 is retained and duplicates are removed',()=>{
 const ids=[...Array.from({length:20},(_,i)=>130+i),242,241,242];
 assert.deepEqual(workspace.latestOrderIds(ids),[242,241,149,148,147,146]);
 assert.deepEqual(workspace.recentOrders([{orderId:2},{orderId:242},{orderId:241},{orderId:242},{orderId:0}]).map(o=>o.orderId),[242,241,2]);
});
test('legacy detail renders navigation, not a separate time-only exercise action',()=>{
 const file='frontend/src/pages/OrderDetail.tsx',tree=ast(file);let button;
 function walk(n){if(ts.isJsxElement(n)&&n.openingElement.tagName.getText(tree)==='ActionButton'&&n.getText(tree).includes('前往持仓处理'))button=n;ts.forEachChild(n,walk);}walk(tree);assert.ok(button,'canonical navigation replaces the legacy exercise button');
 const paths=[],el=evaluate(button.getText(tree),{React,ActionButton:({children,...p})=>React.createElement('button',p,children),navigate:p=>paths.push(p),orderId:'242',chainId:56,TARGET_CHAIN_ID:97,...workspace});
 assert.match(renderToStaticMarkup(el),/前往持仓处理/);el.props.onClick();assert.deepEqual(paths,['/orders?chainId=97&orderId=242']);
 assert.doesNotMatch(source(file),/handleEarlyExercise|exerciseReady|await earlyExercise\(/);
 assert.match(source(file),/此按钮只打开订单，不发起钱包交易/);
});
function profileHarness(overrides={}){
 const state={buyer:[],seller:[],count:0,error:'',loading:true,claimable:'0',calls:[]},allBuyer=[...Array.from({length:20},(_,i)=>130+i),242],allSeller=[241,140];
 const vars={isConnected:true,account:'WALLET',chainId:97,...workspace,
  setBuyerOrders:v=>state.buyer=v,setSellerOrders:v=>state.seller=v,setTotalOrders:v=>state.count=v,setOrdersError:v=>state.error=v,setLoading:v=>state.loading=v,setClaimableNST:v=>state.claimable=v,
  getBuyerOrders:async()=>allBuyer,getSellerOrders:async()=>allSeller,getOrder:async id=>{state.calls.push(id);return{orderId:id,status:4};},
  fetchUserPoints:async()=>{},calculateClaimableNST:async()=>'1',console:{warn:()=>{},error:()=>{}},...overrides,
 };
 const file='frontend/src/pages/UserProfile.tsx',tree=ast(file);let effect;
 function walk(n){if(ts.isCallExpression(n)&&n.expression.getText(tree)==='useEffect')effect=n.arguments[0].getText(tree);ts.forEachChild(n,walk);}walk(tree);
 const cleanup=evaluate(effect,vars)();return{state,cleanup};
}
test('profile loads latest six globally across both sides and reports full unique count',async()=>{
 const h=profileHarness();await flush();assert.deepEqual(h.state.calls,[242,241,149,148,147,146]);assert.equal(h.state.count,22);assert.equal(h.state.buyer[0].orderId,242);assert.equal(h.state.seller[0].orderId,241);assert.equal(h.state.loading,false);h.cleanup();
 const text=source('frontend/src/pages/UserProfile.tsx');assert.match(text,/to=\{orderWorkspacePath\(order.orderId, TARGET_CHAIN_ID\)\}/);assert.match(text,/最新六笔/);assert.match(text,/查看全部订单/);
});
test('points service failure does not hide recent orders',async()=>{
 const h=profileHarness({fetchUserPoints:async()=>{throw Error('POINTS_FAILED');}});await flush();assert.equal(h.state.buyer[0].orderId,242);assert.equal(h.state.error,'');assert.equal(h.state.loading,false);h.cleanup();
});
test('one order read failure keeps the other recent orders visible and reports partial failure',async()=>{
 const h=profileHarness({getOrder:async id=>{if(id===242)throw Error('RPC_FAILED');return{orderId:id,status:4};}});await flush();assert.equal(h.state.seller[0].orderId,241);assert.match(h.state.error,/部分最近订单/);assert.equal(h.state.count,22);h.cleanup();
});
test('wallet/network cleanup ignores late profile data from the previous session',async()=>{
 let resolve;const h=profileHarness({getBuyerOrders:()=>new Promise(r=>resolve=r)});h.cleanup();resolve([242]);await flush();assert.deepEqual(h.state.buyer,[]);assert.equal(h.state.count,0);
 assert.match(source('frontend/src/pages/UserProfile.tsx'),/\[account, chainId,/);
});
test('current-chain simulation precedes signature and a receipt is awaited only after success',async()=>{
 const calls=[],early=async id=>{calls.push(['send',id]);return{wait:async()=>{calls.push(['receipt']);return{status:1};}}};early.staticCall=async id=>calls.push(['simulate',id]);
 assert.deepEqual(await exercise.submitBuyerExercise({earlyExercise:early},242),{status:1});assert.deepEqual(calls,[['simulate',242],['send',242],['receipt']]);
});
test('reverting simulation opens no transaction and returns specific chain-rule reasons',async()=>{
 const iface=new Interface(['error ExerciseDelayNotMet()','error MarginCallMustBeResolvedFirst()','error OrderNotLive()','error NotBuyer()','error InvalidOrder()']);
 for(const[name,pattern]of[['ExerciseDelayNotMet',/尚未满足链上行权条件/],['MarginCallMustBeResolvedFirst',/链上追保期限/],['OrderNotLive',/已不处于持仓/],['NotBuyer',/买方钱包/],['InvalidOrder',/核对订单号/]]){
  let sends=0;const early=async()=>{sends++;};early.staticCall=async()=>{throw{code:'CALL_EXCEPTION',data:iface.encodeErrorResult(name)};};
  await assert.rejects(exercise.submitBuyerExercise({earlyExercise:early},242),pattern);assert.equal(sends,0);
 }
 const error=Error('WALLET_REJECTED');assert.equal(exercise.exerciseRequestError(error),error);
});
test('shared transaction Hook uses the guarded helper and updates when settlement connection changes',()=>{
 const tree=ast('frontend/src/hooks/useContracts.ts');let declaration;
 function walk(n){if(ts.isVariableDeclaration(n)&&n.name.getText(tree)==='earlyExercise')declaration=n;ts.forEachChild(n,walk);}walk(tree);assert.ok(declaration);
 assert.match(declaration.initializer.arguments[0].getText(tree),/submitBuyerExercise\(optionsSettlement, orderId\)/);
 assert.match(declaration.initializer.arguments[1].getText(tree),/optionsSettlement/);
});
test('canonical workspace explains unknown risk, pending feed and margin restrictions instead of implying T+N is unmet',()=>{
 const file='frontend/src/pages/MyOrders.tsx',tree=ast(file),node=tree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ExerciseStatusPerspectives');assert.ok(node);
 for(const[risk,reason]of[['unknown',/风险状态待核验/],['pending_feed_confirm',/待动态喂价确认/],['margin_call',/追保处理阶段/],['normal',undefined]]){
  const cards=[],fn=evaluate(node.getText(tree),{React,getStatusValue:o=>o.status,ORDER_STATUS:{LIVE:4,WAITING_FINAL_FEED:5,PENDING_SETTLEMENT:6},findExerciseReason:list=>list[0],buyerExerciseReasons:[],ExercisePerspectiveCard:props=>{cards.push(props);return React.createElement('button',{disabled:!!props.unavailableReason||!props.canRequest},props.unavailableReason||'申请行权');}});
  const el=fn({order:{status:4},snapshot:{mySide:{riskStatus:'normal'},counterSide:{riskStatus:risk}},viewerSide:'buyer',selectedBuyerReason:{label:'T+0'},selectedSellerReason:{value:''},busy:false,exerciseLockedByMargin:risk!=='normal',buyerExerciseReady:true,counterpartyDefaultExercise:false,currentTime:100});
  renderToStaticMarkup(el);const buyer=cards.find(card=>card.initiator==='buyer');assert.equal(buyer.canRequest,risk==='normal');
  if(reason)assert.match(buyer.unavailableReason,reason);else assert.equal(buyer.unavailableReason,undefined);
 }
});
