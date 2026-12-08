const fs = require('fs'), path = require('path'), assert = require('node:assert/strict'), test = require('node:test');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json')), ts = req('typescript'), esbuild = req('esbuild');
const ethers = require('ethers'), React = req('react'), { renderToStaticMarkup } = req('react-dom/server');
const base = process.env.FEED_SOURCE_PREFIX || '';
const source = fs.readFileSync(base + 'frontend/src/utils/dynamicFeedPayment.ts', 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
function load(fake) { const m = { exports: {} }; new Function('require', 'module', 'exports', js)(name => name === 'ethers' ? { ...ethers, ...fake } : require(name), m, m.exports); return m.exports; }
const utils = load({});
const A = n => '0x' + String(n).padStart(40, '0');
const input = { orderId: 216, chainId: 97, payer: A(1), role: '卖方', token: A(2), spender: A(3), core: A(4), volume: false, tier: 0 };
const quote = { ...input, amount: ethers.parseUnits('3', 18), decimals: 18, blockNumber: 100, codeHash: ethers.keccak256('0x6000') };
const tokenEvents = new ethers.Interface(['event Transfer(address indexed from,address indexed to,uint256 value)']);
const feedEvents = new ethers.Interface(['event FeedRequested(uint256 indexed requestId,uint256 indexed orderId,string underlyingName,string underlyingCode,string market,string country,uint8 feedType,uint8 liquidationRule,uint8 consecutiveDays,uint8 exerciseDelay,uint256 timestamp)']);
function log(iface, name, args, address) { return { address, ...iface.encodeEventLog(iface.getEvent(name), args) }; }
function receipt(amount = quote.amount) { return { status: 1, hash: '0x' + 'a'.repeat(64), blockNumber: 101, gasUsed: 100000n, gasPrice: 1000000000n, logs: [
  log(tokenEvents, 'Transfer', [quote.payer, quote.spender, amount], quote.token),
  log(feedEvents, 'FeedRequested', [77,216,'fixture','600519','SH','CN',1,0,0,0,123], quote.spender),
] }; }
function fixture(options = {}) {
  const calls = [], progress = []; let fees = 0;
  const provider = { getNetwork: async () => ({ chainId: 97n }), getStorage: async () => '0x' + '0'.repeat(64), getCode: async () => '0x6000',
    send: async name => name === 'eth_blockNumber' ? '0x64' : name === 'eth_chainId' ? '0x61' : [options.account || quote.payer],
    getSigner: async () => ({ getAddress: async () => options.account || quote.payer }) };
  const token = { decimals: async () => 18n, balanceOf: async () => options.balance ?? ethers.parseUnits('10',18), allowance: async () => options.allowance ?? quote.amount,
    approve: async (to, amount) => { calls.push(['approve', to, amount]); return { hash: 'approval-hash', wait: async () => { if (options.approvalTimeout) throw Error('approval timeout'); return { status:1 }; } }; } };
  const feed = { usdt: async () => options.token || quote.token, optionsCore: async () => quote.core, tierConfigs: async () => ({totalFeeders:5,effectiveFeeds:3,totalFee:options.changeAfterApproval && fees > 1 ? quote.amount + 1n : options.fee ?? quote.amount}), getFeedFee: async () => { fees++; if (options.readFailure) throw Error('RPC read failed'); return options.changeAfterApproval && fees > 1 ? quote.amount + 1n : options.fee ?? quote.amount; },
    requestFeedPublic: async (...args) => { calls.push(['request', ...args]); if (options.rejected) throw Object.assign(Error('rejected'), {code:'ACTION_REJECTED'}); return { hash: receipt().hash, wait: async () => { if (options.timeout) throw Error('timeout'); if (options.replacement) throw options.replacement; return receipt(); } }; },
    submitSuggestedPrice: async (...args) => { calls.push(['volume', ...args]); return { hash: receipt().hash, wait: async () => ({ ...receipt(), logs: [log(new ethers.Interface(['event SuggestedPriceSubmitted(uint256 indexed requestId,uint256 indexed orderId,address indexed seller,uint256 suggestedPrice,string priceEvidence,uint8 feedType,uint256 timestamp)']), 'SuggestedPriceSubmitted', [77,216,quote.payer,1,'evidence',1,123],quote.spender)] }) }; }
  };
  const u = load({ Contract: function(address) { return address === quote.token ? token : feed; }, keccak256: options.volume ? () => utils.VERIFIED_VOLUME_DYNAMIC_RULE : ethers.keccak256 });
  return { u, provider, calls, progress, run: q => u.submitDynamicFeedPayment(provider, q || quote, options.volume ? {price:1n,evidence:'evidence'} : undefined, p => progress.push(p), () => { if (options.stale) throw Error('stale session'); }, options.beforePay) };
}
test('baseline: dynamic handler directly requests payment with no fee confirmation', () => {
  const old = fs.readFileSync('.tmp-deploy/dynamic-feed-fees-20261003/original/MyOrders.root.tsx','utf8');
  const body = old.slice(old.indexOf('const handleDynamicFeed ='), old.indexOf('const handleExercise ='));
  assert.match(body, /await handleStandardFeed/); assert.doesNotMatch(body, /readDynamicFeedQuote|dynamicPaymentOpen/);
  console.log('BASELINE_CONFIRMED: direct request -> no pre-payment fee/payer/receipt dialog');
});
test('fee is read live, never assumed zero when RPC fails', async () => {
  const f = fixture({fee: ethers.parseUnits('8.25',18)}); assert.equal(utils.paymentAmount(await f.u.readDynamicFeedQuote(f.provider,input)), '8.25');
  const failed = fixture({readFailure:true}); await assert.rejects(failed.u.readDynamicFeedQuote(failed.provider,input), /RPC read failed/);
});
test('token identity mismatch blocks quote', async () => { const f = fixture({token:A(9)}); await assert.rejects(f.u.readDynamicFeedQuote(f.provider,input), /配置不一致/); });
test('fee changes require new confirmation before wallet', async () => { const f = fixture({fee:quote.amount+1n}); await assert.rejects(f.run(), /费用或钱包已变化/); assert.equal(f.calls.length,0); });
test('normal payer pays actual fee; approval and business tx have separate stages', async () => {
  const f = fixture({allowance:0n}); const result = await f.run();
  assert.deepEqual(f.progress.map(x=>x.stage), ['preparing','approval_wallet','approval_pending','preparing','wallet','pending']);
  assert.deepEqual(f.calls[0],['approve',quote.spender,quote.amount]); assert.equal(result.amount,'3.0'); assert.equal(result.gas,'0.0001'); assert.equal(result.requestId,'77');
});
test('existing allowance does not request another approval', async () => { const f=fixture(); await f.run(); assert.deepEqual(f.progress.map(x=>x.stage),['preparing','wallet','pending']); assert.equal(f.calls.length,1); });
test('fee changes after approval stop before charging', async () => { const f=fixture({allowance:0n,changeAfterApproval:true}); await assert.rejects(f.run(), /费用或钱包已变化/); assert.equal(f.calls.length,1); assert.equal(f.calls[0][0],'approve'); });
test('insufficient balance, session switch, wallet rejection remain explicit', async () => {
  for (const [options,error] of [[{balance:0n},/余额不足/],[{stale:true},/stale session/],[{account:A(8)},/账户已变化/],[{rejected:true},/rejected/]]) { const f=fixture(options); await assert.rejects(f.run(),error); }
});
test('broadcast timeout preserves tx hash and pending stage', async () => {
  const f=fixture({timeout:true}); await assert.rejects(f.run(),/timeout/); assert.equal(f.progress.at(-1).stage,'pending'); assert.equal(f.progress.at(-1).txHash,receipt().hash);
  const a=fixture({allowance:0n,approvalTimeout:true}); await assert.rejects(a.run(),/approval timeout/); assert.equal(a.progress.at(-1).stage,'approval_pending'); assert.equal(a.calls.length,1);
});
test('repriced transaction uses replacement receipt; cancelled tx is not resubmitted', async () => {
  const replaced={...receipt(),hash:'0x'+'b'.repeat(64)}; const f=fixture({replacement:{code:'TRANSACTION_REPLACED',cancelled:false,receipt:replaced}}); assert.equal((await f.run()).txHash,replaced.hash);
  const c=fixture({replacement:{code:'TRANSACTION_REPLACED',cancelled:true,receipt:replaced}}); await assert.rejects(c.run(),/取消或替换/); assert.equal(c.progress.at(-1).stage,'error'); assert.equal(c.calls.length,1);
});
test('actual cost is receipt transfer, not current quoted price; unrelated transfers excluded', () => {
  const r=receipt(ethers.parseUnits('2.8',18)); r.logs.push(log(tokenEvents,'Transfer',[A(9),quote.spender,quote.amount],quote.token),log(tokenEvents,'Transfer',[quote.payer,A(9),quote.amount],quote.token));
  assert.equal(utils.parseDynamicFeedPayment(r,quote).amount,'2.8'); assert.throws(()=>utils.parseDynamicFeedPayment({...r,status:0},quote),/执行失败/); assert.throws(()=>utils.parseDynamicFeedPayment({...r,logs:[]},quote),/未核实/);
});
test('volume rule is fenced by live implementation identity, unknown implementation not free', async () => {
  const f=fixture({volume:true}); const q=await f.u.readDynamicFeedQuote(f.provider,{...input,volume:true}); assert.equal(q.amount,0n); const result=await f.run(q); assert.equal(result.amount,'0.0'); assert.equal(f.calls[0][0],'volume');
  const unknown=fixture(); await assert.rejects(unknown.u.readDynamicFeedQuote(unknown.provider,{...input,volume:true}), /规则待核验/);
});
test('read timeout is explicit and never requests a wallet', async () => { await assert.rejects(utils.withFeedReadTimeout(new Promise(()=>{}),5),/读取超时/); });
test('active task gate blocks before any wallet action; a concurrent task after approval cannot create a second charge',async()=>{
 const blocked=()=>{throw Error('original active');},first=fixture({allowance:0n,beforePay:blocked});await assert.rejects(first.run(),/original active/);assert.deepEqual(first.calls,[]);
 let checks=0;const raced=fixture({allowance:0n,beforePay:async()=>{if(++checks===3)blocked();}});await assert.rejects(raced.run(),/original active/);assert.equal(raced.calls.length,1);assert.equal(raced.calls[0][0],'approve');
});
test('duplicate selectors map to pending-task status instead of raw wallet RPC output',()=>{
 for(const name of ['ActiveFeedRequestExists','PendingRequestAlreadyExistsForThisOrderAndFeedType']) {
  const data=ethers.id(name+'()').slice(0,10);assert.equal(utils.isDuplicateDynamicFeedError({info:{error:{data:{data}}}}),true);
 }
 assert.equal(utils.isDuplicateDynamicFeedError({data:'0xdeadbeef'}),false);
});
test('same chain timestamp and block govern both wallets; expiry unlocks only when enforced on chain',async()=>{
 const row={requestId:77n,orderId:216n,feedType:1n,deadline:1000n,finalized:false,finalPrice:0n},calls=[];
 const u=load({Contract:function(){return{getOrderFeedRequests:async(_id,o)=>{assert.equal(o.blockTag,101);return[77n];},
 getFeedRequest:async(_id,o)=>{assert.equal(o.blockTag,101);return row;}};},keccak256:()=> '0x2ad13201514f756b3c81b70be9e36f699602bb39e4002ad34be1c20fc0b01e95'});
 const provider={send:async()=> '0x61',getBlock:async()=>({number:101,timestamp:1000}),getStorage:async(_a,_s,b)=>{calls.push(b);return '0x00';},
 getCode:async()=>{let code='0x'+'0'.repeat(24538*2);for(const offset of[7311,7561,10714]){const start=2+offset*2;code=code.slice(0,start)+input.spender.slice(2).padStart(64,'0')+code.slice(start+64);}return code;}};
 assert.equal((await u.readDynamicFeedGate(provider,input)).state,'pending');assert.deepEqual(calls,[]);
 provider.getBlock=async()=>({number:101,timestamp:1001});assert.equal((await u.readDynamicFeedGate(provider,input)).state,'ready');assert.deepEqual(calls,[101]);
 assert.equal((await u.readDynamicFeedGate({...provider,getCode:async()=> '0x6000'},input)).state,'expired-unsealed');
 row.finalized=true;row.finalPrice=31n;assert.deepEqual(await u.readDynamicFeedGate(provider,input),{state:'sync',requestId:77,price:31n,blockNumber:101});
});
test('the actual buyer and seller modal runs the same order check and falls back before reading fees', async()=>{
 const page=fs.readFileSync(base+'frontend/src/pages/MyOrders.tsx','utf8');
 const handlers=page.slice(page.indexOf('  const requireDynamicFeedAvailable ='),page.indexOf('  const completeDynamicPayment ='));
 const code=ts.transpileModule(handlers,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const trace=[], rpcError=Object.assign(Error('missing revert data for decimals()'),{code:'CALL_EXCEPTION'});
 const u=load({Contract:function(_a,_b,provider){return {
  getOrderFeedRequests:async(id,o)=>{trace.push([provider.node,id,o.blockTag]);if(provider.error)throw rpcError;return [1866n];},
  getFeedRequest:async()=>({requestId:1866n,orderId:254n,feedType:1n,finalPrice:0n,finalized:false,deadline:1100n}),
 };}});
 const rpc=(node,height,error,chain='0x61')=>({node,error,send:async()=>chain,getBlock:async()=>({number:height,timestamp:1000})});
 const bad=rpc('primary',101,true), backup=rpc('backup',102,false);
 let watched={};
 async function open(role, sources, seenBlock=0){
  const orderInput={...input,orderId:254,role,payer:role==='买方'?A(7):A(8)};
  const provider={getSigner:()=>assert.fail('status view must not open wallet')};
  const events=[];
  const deps={provider,dynamicPaymentInput:orderInput,dynamicPaymentBusy:{current:false},dynamicPaymentGeneration:{current:0},
    dynamicWalletSession:{current:{provider,chainId:97,account:orderInput.payer}},
    dynamicFeedGateReader:{current:{read:u.createDynamicFeedGateReader(sources,35)}},pendingDynamicFeeds:{254:{minimumBlock:seenBlock}},
    formatFullDateTime:()=> '2026/11/22 18:00', pendingDynamicFeedMessage:u.pendingDynamicFeedMessage,withFeedReadTimeout:u.withFeedReadTimeout,
    setPendingDynamicFeeds:update=>{watched=update(watched);},retryOrderRisk:()=>assert.fail('no risk recompute for a pending request'),
    setDynamicPaymentProgress:step=>events.push(step),setDynamicPaymentQuote:value=>assert.equal(value,null),
    setDynamicPaymentConfirmation:value=>assert.equal(value,null),setDynamicPaymentChoices:value=>assert.deepEqual(value,[]),
    readDynamicFeedQuote:()=>assert.fail('must not read fees for an active or unverified task'),
    readDynamicFeedChoices:()=>assert.fail('must not read tiers for an active or unverified task')};
  await new Function(...Object.keys(deps),code+'\nreturn loadDynamicPaymentQuote();')(...Object.values(deps));
  return events;
 }
 const buyer=await open('买方',[bad,backup]);
 const seller=await open('卖方',[bad,backup]);
 assert.deepEqual(seller,buyer);assert.deepEqual(buyer.map(x=>x.stage),['checking','blocked']);
 assert.match(buyer[1].error,/#1866.*等待价格回传.*买卖双方.*查询原任务不收费/);
 assert.equal(watched[254].requestId,1866);
 assert.deepEqual(trace,[['primary',254,101],['backup',254,102],['primary',254,101],['backup',254,102]]);
 const unknown=await open('卖方',[bad,rpc('wrong',104,false,'0x38'),rpc('stale',99,false)],102);
 assert.deepEqual(unknown.map(x=>x.stage),['checking','unverified']);
 assert.match(unknown[1].error,/暂未核实.*买卖双方/);assert.doesNotMatch(unknown[1].error,/CALL_EXCEPTION|revert|decimals/);
 assert.equal(trace.length,4,'stale and wrong-chain nodes never return an empty task list');
 await assert.rejects(u.createDynamicFeedGateReader([{send:()=>new Promise(()=>{}),getBlock:()=>new Promise(()=>{})}],5)(input),{code:'DYNAMIC_FEED_UNVERIFIED'});
});
test('actual payment JSX renders payer, live fee, gas, states and verified receipt', () => {
  const code=esbuild.buildSync({ entryPoints:[base+'frontend/src/components/DynamicFeedPaymentDetails.tsx'],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',external:['react','react/jsx-runtime'] }).outputFiles[0].text;
  const m={exports:{}};new Function('require','module','exports',code)(req,m,m.exports); const C=m.exports.DynamicFeedPaymentDetails;
  for (const stage of ['reading','ready','approval_wallet','approval_pending','wallet','pending','success','error']) {
    const html=renderToStaticMarkup(React.createElement(C,{quote:stage==='reading'?null:{...quote,amount:ethers.parseUnits('8.25',18)},progress:{stage,error:stage==='error'?'读取失败':undefined},result:stage==='success'?utils.parseDynamicFeedPayment(receipt(),quote):undefined,explorer:'https://testnet.bscscan.com'}));
    if(stage!=='reading'){assert.match(html,/8.25 USDT/);assert.match(html,/付款方/);assert.match(html,/Gas/);assert.match(html,/成功上链时/)}
    if(stage==='success')assert.match(html,/3.0 USDT/);if(stage==='reading')assert.match(html,/待链上读取/);
    if(process.env.FEED_PREVIEW_DIR){fs.mkdirSync(process.env.FEED_PREVIEW_DIR,{recursive:true});fs.writeFileSync(path.join(process.env.FEED_PREVIEW_DIR,`${stage}.html`),`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>动态喂价费用 · 组件测试数据</title><link rel="stylesheet" href="style.css"><body style="background:#080c12;color:#e5e7eb;font-family:system-ui"><main style="max-width:560px;margin:40px auto;padding:24px;border:1px solid #25313e;border-radius:18px"><h2>确认动态喂价 · #216</h2><p>组件测试数据，非真实扣款</p>${html}</main></body></html>`)}
  }
});
test('checking, unknown and active modal hide cached charge terms and render status instead of RPC error',()=>{
 const code=esbuild.buildSync({entryPoints:[base+'frontend/src/components/DynamicFeedPaymentDetails.tsx'],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',external:['react','react/jsx-runtime']}).outputFiles[0].text;
 const m={exports:{}};new Function('require','module','exports',code)(req,m,m.exports);
 for(const stage of ['checking','unverified','blocked']){
   const html=renderToStaticMarkup(React.createElement(m.exports.DynamicFeedPaymentDetails,{quote,progress:{stage,error:stage==='checking'?undefined:'查询原任务状态'},explorer:'https://testnet.bscscan.com'}));
   assert.doesNotMatch(html,/本次动态喂价服务费|付款方|role="alert"/);
   if(stage!=='checking')assert.match(html,/role="status"/);
 }
});
test('page routes dynamic feed through guarded confirmation; initial/final hooks preserved', () => {
  const page=fs.readFileSync(base+'frontend/src/pages/MyOrders.tsx','utf8');const body=page.slice(page.indexOf('const handleDynamicFeed ='),page.indexOf('const handleExercise ='));
  assert.match(body,/setDynamicPaymentOpen\(true\)/);assert.doesNotMatch(body,/await handleStandardFeed/);
  assert.match(body,/dynamicPaymentBusy.current = true/);assert.match(body,/dynamicPaymentProgress.txHash/);assert.match(body,/getTransactionReceipt/);assert.match(body,/generation !== dynamicPaymentGeneration.current/);
  assert.match(page,/本机已核验回执/);assert.match(page,/handleStandardFeed\(orderId, FEED_TYPE.INITIAL/);
});
