const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json'));
const ts = req('typescript');
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');
const root = process.env.QUOTE_SYNC_ROOT || '.';
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const transpile = (source) => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
} }).outputText;
function load(file) {
  const m = { exports: {} };
  new Function('require', 'module', 'exports', transpile(read(file)))(req, m, m.exports);
  return m.exports;
}
const { getBuyerQuoteRead } = load('frontend/src/utils/buyerQuoteRead.ts');
const { BuyerQuoteSyncNotice } = load('frontend/src/components/BuyerQuoteSyncNotice.tsx');
const notice = (phase, snapshot, count) => renderToStaticMarkup(React.createElement(BuyerQuoteSyncNotice, {
  read: getBuyerQuoteRead(phase, snapshot, count), hasQuotes: count > 0,
}));
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((r, j) => { resolve = r; reject = j; });
  return { promise, resolve, reject };
}
const page = read('frontend/src/pages/MyOrders.tsx');
const source = ts.createSourceFile('MyOrders.tsx', page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function effectWith(marker) {
  let result;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect' &&
        node.arguments[0]?.getText(source).includes(marker)) result = node.arguments[0].getText(source);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(result, marker);
  return result;
}
const compile = (effect, vars) => new Function(...Object.keys(vars), transpile(`const fn = ${effect};`) + 'return fn;')(...Object.values(vars));
const open = (orderId, extra = {}) => ({ orderId, status: 1, buyer: 'wallet', notionalUSDT: 100n, ...extra });

function pageHarness({ ids = [268], cached = [], stalledId = 240, baseline = false, details = {} } = {}) {
  const active = { current: cached.length ? '97:wallet' : '' };
  const buyerQuoteOrdersRef = { current: cached };
  const buyerQuoteSchedulerRef = { current: null };
  const older = deferred(), quoteCalls = [], baseReads = [];
  let orders = cached, phase = {}, manualPending = {}, timeout, loading, time = 1000, visible = true;
  const base = {
    ordersLoadGenerationRef: { current: 0 }, activeOrdersAccountRef: active, baseOrdersReadyAccountRef: { current: '' },
    lastOrdersWalletRef: { current: '' }, isConnected: true, account: 'wallet', chainId: 97, targetChain: { chainId: 97 },
    SELLER_ORDER_READ_BATCH_SIZE: 4, setStatusFilter() {}, setSellerOrders() {}, setManualRefreshing() {},
    setOrderListIncomplete() {}, setLoading: v => { loading = v; },
    setTimeout: (f) => { timeout = f; return 1; }, clearTimeout() {},
    setBuyerOrders: update => { orders = typeof update === 'function' ? update(orders) : update; },
    setQuoteReadStateByOrder: update => { phase = typeof update === 'function' ? update(phase) : update; },
    getBuyerOrders: async () => { baseReads.push('buyerIds'); return ids; },
    getSellerOrders: async () => { baseReads.push('sellerIds'); return []; },
    getSellerQuotedOrders: async () => true,
    getBuyerOrderForDisplay: async id => {
      baseReads.push(id);
      if (id === stalledId) await older.promise;
      return open(id, details[id]);
    },
    getQuotesForOrder: (id, listRead) => {
      assert.equal(listRead, true);
      const call = { id, ...deferred() };
      quoteCalls.push(call);
      return call.promise;
    },
    toPlainOrder: o => o, getOrderId: o => o.orderId, readOrderField: (o, k) => o[k], ZERO_ADDRESS: 'zero',
    toNumber: Number, isSameAddress: (a, b) => a === b, isLegacyActiveInquiryOrQuote: () => false,
    getStatusValue: o => o.status, ORDER_STATUS: { RFQ_CREATED: 0, QUOTING: 1, MATCHED: 2, WAITING_INITIAL_FEED: 3, LIVE: 4 },
    mergeBuyerOrderRead: (a, b) => ({ ...a, ...b }), mergeSellerOrderSnapshots: (a, b) => [...a, ...b],
    console: { warn() {}, error() {} },
  };
  const stopBase = compile(effectWith('const loadSellerBase ='), base)();
  const scope = {
    ...base, buyerQuoteOrdersRef, buyerQuoteSchedulerRef, buyerQuoteSession: '97:wallet', chainTimeOffset: 0,
    setBuyerQuoteManualPending: update => { manualPending = typeof update === 'function' ? update(manualPending) : update; },
    isOpenBuyerQuotePhase: status => status === 0 || status === 1,
    getRfqDeadline: order => order.expiresAt || 0,
    window: { setInterval: () => 1, clearInterval() {} },
    document: { get visibilityState() { return visible ? 'visible' : 'hidden'; }, addEventListener() {}, removeEventListener() {} },
  };
  let stopQuote = () => {};
  if (!baseline) {
    const { createBuyerQuoteScheduler } = load('frontend/src/utils/buyerQuoteScheduler.ts');
    scope.createBuyerQuoteScheduler = opts => createBuyerQuoteScheduler({ ...opts, now: () => time });
    stopQuote = compile(effectWith('const scheduler = createBuyerQuoteScheduler'), scope)();
  }
  return {
    older, quoteCalls, baseReads, active, phase: () => phase, orders: () => orders, loading: () => loading, manualPending: () => manualPending,
    publish: () => compile(effectWith('const candidates: BuyerQuoteCandidate[]'), { ...scope, buyerOrders: orders })(),
    refresh: id => buyerQuoteSchedulerRef.current?.refresh(id),
    tick(ms) { time += ms; buyerQuoteSchedulerRef.current?.pump(); }, timeout: () => timeout(),
    setVisible(value) { visible = value; }, stop() { stopQuote(); stopBase(); },
    update: base.setBuyerOrders,
  };
}

if (process.argv.includes('--baseline')) {
  (async () => {
    const h = pageHarness({ baseline: true, ids: [268, 267, 266, 265, 240] });
    try {
      await flush();
      assert.equal(h.loading(), true);
      assert.ok(h.orders().some(row => row.orderId === 268));
      assert.equal(h.quoteCalls.length, 0);
      assert.equal(getBuyerQuoteRead('error', true, 1).title, '报价读取失败');
      console.log('BASELINE: #268 card visible while #240 stalls; quote reads=0; cached 1/5 heading is 报价读取失败.');
    } finally { h.stop(); h.older.resolve(); }
  })().catch(error => { console.error(error); process.exitCode = 1; });
} else {
  test('starts #268 quotes before historical orders finish, even within the same batch and after base timeout', async () => {
    for (const ids of [[268, 240], [268, 267, 266, 265, 240]]) {
      const h = pageHarness({ ids });
      try {
        await flush();
        assert.equal(h.loading(), true);
        assert.ok(h.orders().some(row => row.orderId === 268));
        h.publish();
        assert.equal(h.quoteCalls[0].id, 268);
        h.timeout();
        h.quoteCalls[0].resolve([{ quoteId: 1, premiumRate: 490, status: 0 }]);
        await flush();
        assert.equal(h.phase()[268], 'ready');
        assert.equal(h.orders().find(row => row.orderId === 268).quotes[0].premiumRate, 490);
      } finally { h.stop(); h.older.resolve(); }
    }
  });

  test('coalesces manual refreshes, preserves 1/5 on failure, and recovers on the bounded retry', async () => {
    const h = pageHarness();
    try {
      await flush();
      h.publish(); h.publish();
      assert.equal(h.quoteCalls.length, 1);
      const first = [{ quoteId: 1, status: 0, premiumRate: 490 }];
      h.quoteCalls[0].resolve(first);
      await flush();
      h.publish(); h.tick(19_999); h.publish();
      assert.equal(h.quoteCalls.length, 1);
      h.tick(1);
      assert.equal(h.quoteCalls.length, 2);
      assert.equal(h.phase()[268], 'ready');
      h.quoteCalls[1].reject(Error('429'));
      await flush();
      assert.equal(h.orders()[0].quotes, first);
      assert.deepEqual(getBuyerQuoteRead(h.phase()[268], true, 1), {
        state: 'stale', capacity: '1/5 · 暂未更新', title: '卖方报价（1/5）',
      });
      assert.match(notice('error', true, 1), /显示上次链上读取结果/);
      assert.doesNotMatch(notice('error', true, 1), /报价读取失败|暂无有效报价/);
      h.publish(); h.tick(14_999);
      assert.equal(h.quoteCalls.length, 2);
      h.tick(1);
      h.quoteCalls[2].resolve([{ quoteId: 2, status: 0, premiumRate: 475 }]);
      await flush();
      assert.equal(h.phase()[268], 'ready');
      assert.equal(h.orders()[0].quotes[0].premiumRate, 475);
    } finally { h.stop(); }
  });

  test('single-card refresh reads only #267 even with fresh snapshots and does not refetch base orders', async () => {
    const h = pageHarness({ ids: [268, 267] });
    try {
      await flush();
      h.publish();
      h.quoteCalls[0].resolve([{ quoteId: 168, status: 0 }]);
      h.quoteCalls[1].resolve([{ quoteId: 167, status: 0, premiumRate: 490 }]);
      await flush();
      h.publish();
      const baseReads = [...h.baseReads];
      h.tick(1);
      h.refresh(267); h.refresh(267); h.refresh(267);
      assert.deepEqual(h.quoteCalls.map(c => c.id), [268, 267, 267]);
      assert.deepEqual(h.baseReads, baseReads);
      assert.deepEqual(h.manualPending(), { 267: true });
      assert.equal(h.orders().find(row => row.orderId === 267).quotes[0].premiumRate, 490);
      h.quoteCalls[2].resolve([{ quoteId: 169, status: 0, premiumRate: 495 }]);
      await flush();
      assert.deepEqual(h.manualPending(), {});
      assert.equal(h.orders().find(row => row.orderId === 267).quotes[0].premiumRate, 495);
      assert.equal(h.orders().find(row => row.orderId === 268).quotes[0].quoteId, 168);
      h.refresh(267); h.refresh(267); h.tick(2_999);
      assert.equal(h.quoteCalls.length, 3);
      h.tick(1);
      assert.deepEqual(h.quoteCalls.map(c => c.id), [268, 267, 267, 267]);
    } finally { h.stop(); }
  });

  test('manual request joins an active read and leads the queue for its own order without exceeding two slots', async () => {
    const h = pageHarness({ ids: [268, 267, 266, 265] });
    try {
      await flush();
      h.publish();
      h.refresh(268); h.refresh(265); h.refresh(265);
      assert.deepEqual(h.quoteCalls.map(c => c.id), [268, 267]);
      assert.deepEqual(h.manualPending(), { 268: true, 265: true });
      h.quoteCalls[1].resolve([]);
      await flush();
      assert.deepEqual(h.quoteCalls.map(c => c.id), [268, 267, 265]);
      h.quoteCalls[0].resolve([]);
      await flush();
      assert.deepEqual(h.manualPending(), { 265: true });
      assert.deepEqual(h.quoteCalls.map(c => c.id), [268, 267, 265, 266]);
      h.quoteCalls[2].resolve([]);
      await flush();
      assert.deepEqual(h.manualPending(), {});
    } finally { h.stop(); }
  });

  test('a single-card retry respects quote backoff and stops when the order closes', async () => {
    const h = pageHarness({ ids: [268, 267, 266], details: { 267: { expiresAt: 1 }, 266: { status: 2 } } });
    try {
      await flush();
      h.publish();
      h.refresh(268); h.refresh(267); h.refresh(266); h.refresh(999);
      assert.deepEqual(h.quoteCalls.map(c => c.id), [268, 266]);
      assert.deepEqual(h.manualPending(), { 268: true });
      h.quoteCalls[0].reject(Error('429')); h.quoteCalls[1].resolve([]);
      await flush();
      assert.deepEqual(h.manualPending(), {});
      assert.equal(h.phase()[268], 'error');
      h.refresh(268); h.tick(14_999);
      assert.equal(h.quoteCalls.length, 2);
      assert.deepEqual(h.manualPending(), { 268: true });
      h.update(orders => orders.map(order => order.orderId === 268 ? { ...order, status: 10 } : order));
      h.publish(); h.tick(1);
      assert.deepEqual(h.manualPending(), {});
      assert.equal(h.quoteCalls.length, 2);
    } finally { h.stop(); }
  });

  test('only confirmed empty is 0/5; failed revalidation of that snapshot is marked stale', () => {
    assert.equal(getBuyerQuoteRead('ready', true, 0).capacity, '0/5');
    assert.match(notice('ready', true, 0), /暂无有效报价/);
    assert.match(getBuyerQuoteRead('error', true, 0).capacity, /^0\/5 · 暂未更新$/);
    assert.doesNotMatch(notice('error', true, 0), /暂无有效报价/);
    for (const phase of [undefined, 'loading', 'error']) {
      assert.match(getBuyerQuoteRead(phase, false, 0).capacity, /^--\/5/);
      assert.doesNotMatch(notice(phase, false, 0), /暂无有效报价/);
    }
    assert.match(notice('error', false, 0), /不代表无人报价/);
  });

  test('two newest independent reads, then the waiting inquiry; no historical, holding, expired, or foreign reads', async () => {
    const h = pageHarness({ ids: [268,267,266,265,264,263,262,261], details: {
      265: { status: 4 }, 264: { status: 10 }, 263: { buyer: 'other' },
      262: { expiresAt: 1 }, 261: { status: 3, matchedAt: 880 },
    } });
    try {
      await flush();
      h.publish();
      assert.deepEqual(h.quoteCalls.map(c => c.id), [268,267]);
      h.quoteCalls[1].resolve([]);
      await flush();
      assert.equal(h.phase()[267], 'ready');
      assert.deepEqual(h.orders().find(o => o.orderId === 267).quotes, []);
      assert.deepEqual(h.quoteCalls.map(c => c.id), [268,267,266]);
      h.quoteCalls[2].resolve([]);
      await flush();
      assert.equal(h.quoteCalls[3].id, 261);
      h.quoteCalls[3].resolve([{ quoteId: 5, status: 1 }]);
      await flush();
      h.setVisible(false);
      h.tick(21_000); h.publish();
      assert.equal(h.quoteCalls.length, 4);
      h.setVisible(true); h.tick(0);
      assert.equal(h.quoteCalls[4].id, 267);
      assert.equal(h.quoteCalls.filter(c => c.id === 261).length, 1);
    } finally { h.stop(); }
  });

  test('chain/wallet cleanup and newer transaction data are protected from late quote responses', async () => {
    const h = pageHarness();
    try {
      await flush(); h.publish();
      const fresh = [{ quoteId: 4, status: 1 }];
      h.update(orders => orders.map(order => ({ ...order, quotes: fresh })));
      h.quoteCalls[0].resolve([{ quoteId: 3, status: 0 }]);
      await flush();
      assert.equal(h.orders()[0].quotes, fresh);
      h.publish(); h.tick(20_000);
      h.stop(); h.active.current = '97:other';
      h.update([open(268, { buyer: 'other' })]);
      h.quoteCalls[1].reject(Error('late 429'));
      await flush();
      assert.equal(h.phase()[268], 'ready');
      assert.equal(h.orders()[0].quotes, undefined);
    } finally { h.stop(); }
  });

  test('a confirmed local change invalidates a running read without sending two concurrent reads for that order', async () => {
    const { createBuyerQuoteScheduler } = load('frontend/src/utils/buyerQuoteScheduler.ts');
    const pending = [], published = [];
    const queue = createBuyerQuoteScheduler({
      isVisible: () => true, read: () => { const call = deferred(); pending.push(call); return call.promise; },
      onRead: (_, quotes) => published.push(quotes), onError: (_, err) => assert.fail(err),
    });
    queue.update([{ orderId: 268, cycle: 'inquiry', expiresAt: 0 }]);
    queue.invalidate(268);
    assert.equal(pending.length, 1);
    pending[0].resolve('old');
    await flush();
    assert.deepEqual(published, []);
    assert.equal(pending.length, 2);
    pending[1].resolve('fresh');
    await flush();
    assert.deepEqual(published, ['fresh']);
    queue.stop();
  });

  test('headings and rows share the per-order result; accepting still preflights against fresh RPC data', () => {
    assert.ok(page.includes('报价容量 {buyerQuoteRead.capacity}'));
    assert.match(page, /buyerInquiryOpen \? <div className="quote-module-bar quote-module-heading"><span>\{buyerQuoteRead\.title\}/);
    assert.ok(page.includes('{buyerInquiryOpen && <BuyerQuoteSyncNotice read={buyerQuoteRead} hasQuotes={buyerQuoteRecords.current.length > 0}'));
    assert.match(page, /splitBuyerQuoteRecords\(displayQuotes, currentTime\)/);
    assert.match(page, /collapsed: false, quotes: buyerQuoteRecords\.current[\s\S]*?collapsed: true, quotes: buyerQuoteRecords\.history/);
    assert.match(page, /onClick=\{\(\) => buyerQuoteSchedulerRef\.current\?\.refresh\(orderId\)\}/);
    assert.match(page, /const handleAcceptQuote[\s\S]*?getQuotesForOrder\(orderId\)/);
    assert.doesNotMatch(effectWith('const loadSellerBase ='), /getQuotesForOrder/);
  });
}
