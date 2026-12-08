const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { test } = require('node:test'), { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json')), ts = req('typescript'), esbuild = req('esbuild');
const root = process.env.AUTO_RISK_ROOT || '.', page = path.join(root, 'frontend/src/pages/MyOrders.tsx');
const text = fs.readFileSync(page, 'utf8'), ast = ts.createSourceFile(page, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const helper = path.join(root, 'frontend/src/utils/dynamicRiskSync.ts');
let utils = {};
if (fs.existsSync(helper)) {
  const js = esbuild.buildSync({ entryPoints: [helper], bundle: true, write: false, platform: 'node', format: 'cjs' }).outputFiles[0].text;
  const mod = { exports: {} }; new Function('require', 'module', 'exports', js)(req, mod, mod.exports); utils = mod.exports;
}
function extract(kind, marker, vars) {
  let source;
  function visit(n) {
    if (kind === 'effect' && ts.isCallExpression(n) && n.expression.getText(ast) === 'useEffect' && n.arguments[0]?.getText(ast).includes(marker)) source = n.arguments[0].getText(ast);
    if (kind === 'callback' && ts.isVariableDeclaration(n) && n.name.getText(ast) === marker) source = ts.isCallExpression(n.initializer) ? n.initializer.arguments[0].getText(ast) : n.initializer.getText(ast);
    ts.forEachChild(n, visit);
  }
  visit(ast); assert.ok(source, 'actual implementation: ' + marker);
  const js = ts.transpileModule('exports.fn=' + source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const mod = { exports: {} }; new Function('exports', ...Object.keys(vars), js)(mod.exports, ...Object.values(vars)); return mod.exports.fn;
}
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
function environment() {
  const timers = new Map(), events = new Map(), visibility = new Map(); let serial = 0;
  return {
    timers, events, visibility,
    window: {
      setInterval: (fn, ms) => { timers.set(++serial, { fn, ms }); return serial; }, clearInterval: id => timers.delete(id),
      addEventListener: (name, fn) => events.set(name, fn), removeEventListener: (name, fn) => { if (events.get(name) === fn) events.delete(name); },
    },
    document: { visibilityState: 'visible', addEventListener: (name, fn) => visibility.set(name, fn), removeEventListener: (name, fn) => { if (visibility.get(name) === fn) visibility.delete(name); } },
  };
}
function pollHarness(extra = {}) {
  const env = environment(), now = Date.now(), pending = { startedAt: now, volumeBased: false, requestId: 1848, minimumBlock: 100 };
  const h = { env, pending: { 242: pending }, records: {}, request: { requestId: 1848, orderId: 242, feedType: 1, createdAt: Math.floor(now / 1000), finalPrice: 721n, finalized: false, deadline: now / 1000 + 600 }, reads: [], synced: true, idsRead: 0 };
  Object.assign(h, extra);
  const vars = { ...env, ...utils, pendingDynamicFeeds: h.pending, isConnected: true, chainId: 97,
    readProvider: { getBlock: async () => ({timestamp:Math.floor(now/1000)}) }, withFeedReadTimeout:p=>p,
    getOrderFeedRequests: async () => { h.idsRead++; return [1847, 1848]; }, getOrderVolumeRequests: async () => [1848],
    getFeedRequest: async () => h.request, getVolumeRequest: async () => h.request,
    normalizeFeedRecord: r => ({ ...r, source: 'normal' }), normalizeVolumeFeedRecord: r => ({ ...r, source: 'volume' }), markTimeoutFinalFeedRecords: r => r,
    setFeedRecordsByOrder: fn => { h.records = fn(h.records); }, setPendingDynamicFeeds: fn => { h.pending = fn(h.pending); },
    retryOrderRisk: async (...args) => { h.reads.push(args); return typeof h.synced === 'function' ? h.synced() : h.synced; },
    // Global/funding refresh is deliberately absent: production callbacks must not require it.
  };
  h.cleanup = extract('effect', 'const pollDynamicFeeds', vars)(); return h;
}
test('dynamic feed auto-sync implementation exists', () => assert.equal(typeof utils.dynamicFeedCompletion, 'function'));
test('request success requires the same order/type/request and a positive final price', () => {
  const pending = { startedAt: 100_000, volumeBased: false, requestId: 8 }, good = { requestId: 8, orderId: 242, feedType: 1, finalPrice: 721n, finalized: true };
  assert.deepEqual(utils.dynamicFeedCompletion(242, pending, good), { success: true, price: 721n });
  for (const change of [{ orderId: 243 }, { feedType: 0 }, { requestId: 7 }, { finalPrice: 0n }]) assert.equal(utils.dynamicFeedCompletion(242, pending, { ...good, ...change }), null);
  assert.equal(utils.dynamicFeedCompletion(242, pending, { ...good, finalized: false }), null);
  assert.deepEqual(utils.dynamicFeedCompletion(242, pending, { ...good, failureReason: 'CALLBACK_FAILED' }), { success: false });
});
test('volume completion and failure statuses are distinct; legacy requests exclude stale history', () => {
  const pending = { startedAt: 1_000_000, volumeBased: true }, request = { orderId: 242, feedType: 1, submittedAt: 1000, finalPrice: 721n };
  for (const status of [1, 3, 5]) assert.deepEqual(utils.dynamicFeedCompletion(242, pending, { ...request, status }), { success: true, price: 721n });
  for (const status of [2, 4]) assert.deepEqual(utils.dynamicFeedCompletion(242, pending, { ...request, status }), { success: false });
  assert.equal(utils.dynamicFeedCompletion(242, pending, { ...request, status: 0 }), null);
  assert.equal(utils.dynamicFeedCompletion(242, pending, { ...request, submittedAt: 1, status: 5 }), null);
});
test('request submitted alone does not refresh or report completion; callback success directly rereads risk', async () => {
  const h = pollHarness(); await flush(); assert.equal(h.reads.length, 0); assert.ok(h.pending[242]);
  assert.equal(h.env.timers.values().next().value.ms, 4000);
  h.request.finalized = true; h.env.events.get('focus')(); await flush();
  assert.deepEqual(h.reads, [[242, { automatic: true, minimumBlock: 100, expectedPrice: 721n }]]);
  assert.equal(h.pending[242], undefined); assert.equal(h.records[242][0].finalPrice, 721n); assert.equal(h.idsRead, 0);
  h.cleanup(); assert.equal(h.env.timers.size, 0); assert.equal(h.env.events.size, 0); assert.equal(h.env.visibility.size, 0);
});
test('a failed risk read or unapplied NST callback retains pending and retries successfully', async () => {
  const h = pollHarness({ synced: false }); h.request.finalized = true; await flush();
  assert.ok(h.pending[242]); assert.equal(h.reads.length, 1);
  h.synced = true; h.env.timers.values().next().value.fn(); await flush();
  assert.equal(h.reads.length, 2); assert.equal(h.pending[242], undefined); h.cleanup();
});
test('failure does not present a successful feed price and still reconciles risk', async () => {
  const h = pollHarness(); h.request.failureReason = 'NO_CONSENSUS'; await flush();
  assert.equal(h.reads[0][1].expectedPrice, undefined); assert.equal(h.pending[242], undefined); h.cleanup();
});
test('a newer unfinished legacy request is not replaced with the previous completed request', async () => {
  const h = pollHarness({ pending: { 242: { startedAt: Date.now(), volumeBased: false } } }); await flush();
  assert.equal(h.idsRead, 1); assert.equal(h.reads.length, 0); assert.ok(h.pending[242]); h.cleanup();
});
test('cleanup discards old request responses and a hidden tab defers polling', async () => {
  const h = pollHarness(); h.env.document.visibilityState = 'hidden'; await flush();
  h.request.finalized = true; h.env.events.get('focus')(); await flush(); assert.equal(h.reads.length, 0);
  h.cleanup(); h.env.document.visibilityState = 'visible'; assert.equal(h.env.timers.size, 0);
});
function retryHarness() {
  const h = { session: { current: '97:wallet' }, blocks: [], messages: [], state: {}, orders: [{ orderId: 242, lastFeedPrice: 680n }], next: { freshOrder: { orderId: 242, lastFeedPrice: 721n }, read: { blockNumber: 101, seller: { riskStatus: 'margin_call', currentMarginRateBp: 397n } } } };
  h.fn = extract('callback', 'retryOrderRisk', { activeOrdersAccountRef: h.session, riskRetryInFlight: { current: new Set() }, riskRetryVersions: { current: {} },
    isConnected: true, chainId: 97, confirmedMarginBlock: { current: 99 }, setRiskRefreshingByOrder: () => {},
    holdingRiskReader: { read: async (_id, block) => { h.blocks.push(block); return h.next; } },
    setBuyerOrders: fn => { h.orders = fn(h.orders); }, setSellerOrders: () => {}, mergeAuthoritativeOrderSnapshot: (a, b) => ({ ...a, ...b }),
    setRiskSnapshotsByOrder: fn => { h.state = fn(h.state); }, showToast: (...args) => h.messages.push(args),
  }); return h;
}
test('automatic risk retry pins minimum receipt block, updates price/risk and stays silent on success', async () => {
  const h = retryHarness(); assert.equal(await h.fn(242, { automatic: true, expectedPrice: 721n, minimumBlock: 100 }), true);
  assert.deepEqual(h.blocks, [100]); assert.equal(h.orders[0].lastFeedPrice, 721n); assert.equal(h.state[242].seller.currentMarginRateBp, 397n); assert.equal(h.messages.length, 0);
});
test('finalized feed with stale NST price is not accepted as a synchronized risk snapshot', async () => {
  const h = retryHarness(); h.next.freshOrder.lastFeedPrice = 680n;
  assert.equal(await h.fn(242, { automatic: true, expectedPrice: 721n }), false);
  assert.match(h.state[242].error, /DYNAMIC_FEED_NOT_SYNCED/); assert.match(h.state[242].error, /继续重试/); assert.equal(h.orders[0].lastFeedPrice, 680n); assert.equal(h.messages.length, 0);
  h.next.freshOrder.lastFeedPrice = 721n; assert.equal(await h.fn(242, { automatic: true, expectedPrice: 721n }), true); assert.equal(h.state[242].error, undefined);
});
test('visible holdings keep checking after pending removal, including later keeper deadlines; polling is bounded', async () => {
  const env = environment(), reads = []; let block;
  const cleanup = extract('effect', 'const syncVisibleRisk', { ...env, isConnected: true, chainId: 97, automaticRiskOrderIdsKey: '242,243,244',
    retryOrderRisk: async (...args) => { reads.push(args); if (block) await block; },
  })(); await flush(); assert.deepEqual(reads.map(r => r[0]), [242, 243]);
  const timer = env.timers.values().next().value; assert.equal(timer.ms, 8000);
  timer.fn(); await flush(); assert.deepEqual(reads.slice(2).map(r => r[0]), [244, 242]);
  env.document.visibilityState = 'hidden'; timer.fn(); await flush(); assert.equal(reads.length, 4);
  env.document.visibilityState = 'visible'; let resolve; block = new Promise(r => resolve = r);
  env.events.get('focus')(); env.visibility.get('visibilitychange')(); timer.fn(); await flush(); assert.equal(reads.length, 6);
  resolve(); await flush(); cleanup(); timer.fn(); await flush(); assert.equal(reads.length, 6); assert.equal(env.events.size, 0);
  assert.ok(reads.every(r => r[1].automatic === true));
});
test('payment completion retains exact request ID and receipt block for subsequent callback tracking', () => {
  let pending = {}, history = [];
  const fn = extract('callback', 'completeDynamicPayment', { localStorage: { removeItem: () => {}, setItem: () => {} }, setDynamicPaymentProgress: () => {},
    setPendingDynamicFeeds: f => { pending = f(pending); }, setDynamicPaymentHistory: f => { history = f(history); }, refreshOrders: () => {},
  });
  fn({ orderId: 242, chainId: 97, payer: 'WALLET', volume: false }, { requestId: '1848', blockNumber: 100, txHash: 'HASH' });
  assert.equal(pending[242].requestId, 1848); assert.equal(pending[242].minimumBlock, 100); assert.equal(history[0].txHash, 'HASH');
});
