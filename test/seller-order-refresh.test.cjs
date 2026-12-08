const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const ts = require('../frontend/node_modules/typescript');
const { selectSellerQuotedOrderIds } = require('../shared/sellerQuoteHistory.mts');

function parse(file) {
  const path = resolve(process.env.NST_TEST_ROOT || '.', file);
  return ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
}

function compile(source, vars) {
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(vars), code)(...Object.values(vars));
}

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const flush = () => new Promise((done) => setImmediate(done));

function indexHarness() {
  const ast = parse('frontend/src/hooks/useContracts.ts');
  const stmt = ast.statements.find((node) => node.getText(ast).startsWith('const readSellerQuotedOrderIds ='));
  const calls = [];
  const old = deferred();
  class Contract {
    async nextQuoteId() { return 143n; }
    async getQuote(id) {
      calls.push(id);
      if (id <= 134) await old.promise;
      return { orderId: id >= 141 ? 240 : 239, seller: id >= 141 ? 'WALLET' : 'OTHER' };
    }
  }
  const run = compile(stmt.getText(ast) + '; return readSellerQuotedOrderIds;', {
    Contract, OrderBookQuoteIndexABI: [], targetReadProvider: {}, QUOTE_INDEX_READ_BATCH_SIZE: 8,
    selectSellerQuotedOrderIds,
    mapInBatches: async (ids, size, fn) => {
      const out = [];
      for (let i = 0; i < ids.length; i += size) out.push(...await Promise.all(ids.slice(i, i + size).map(fn)));
      return out;
    },
  });
  return { calls, old, run: (onBatch, isCurrent) => run({ orderBook: async () => 'BOOK' }, 'wallet', onBatch, isCurrent) };
}

test('latest #240 seller quote is published while older index entries are still stalled', async () => {
  const { calls, old, run } = indexHarness();
  const published = [];
  const scan = run(async (ids) => published.push(...ids), () => true);
  try {
    await flush();
    assert.deepEqual(published, [240]);
    assert.deepEqual(calls.slice(0, 8), [142, 141, 140, 139, 138, 137, 136, 135]);
  } finally {
    old.resolve();
    await scan;
  }
  assert.deepEqual(published, [240]);
  assert.equal(calls.length, 142);
});

test('a superseded wallet refresh stops reading older quote batches', async () => {
  const { calls, old, run } = indexHarness();
  let current = true;
  const scan = run(async () => { current = false; }, () => current);
  old.resolve();
  await scan;
  assert.equal(calls.length, 8);
});

function pageHarness({ failSellerIndex = false, delaySellerIndex = false, failAllDetails = false, chainId = 97, cached = [], sameWallet = false, previousWallet = '' } = {}) {
  const ast = parse('frontend/src/pages/MyOrders.tsx');
  let effect;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect'
      && node.arguments[0]?.getText(ast).includes('const loadSellerBase =')) effect = node.arguments[0];
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(effect);
  const stall = deferred();
  const index = deferred();
  const quoted = deferred();
  const readIds = [];
  const merges = (before, fresh) => [...new Map([...before, ...fresh].map((o) => [o.orderId, o])).values()];
  let sellerOrders = cached, incomplete = false, ready = '', timeout, filter = 'inquiry';
  let loading = true;
  const run = compile('return ' + effect.getText(ast) + ';', {
    ordersLoadGenerationRef: { current: 0 }, activeOrdersAccountRef: { current: sameWallet ? '97:wallet' : '' },
    baseOrdersReadyAccountRef: { set current(value) { ready = value; } }, lastOrdersWalletRef: {current:previousWallet}, isConnected: true, account: 'wallet', chainId,
    setStatusFilter: value => { filter = value; },
    targetChain: { chainId: 97 }, SELLER_ORDER_READ_BATCH_SIZE: 4,
    setBuyerOrders() {}, setQuoteReadStateByOrder() {}, setManualRefreshing() {}, setLoading: (value) => { loading = value; },
    setOrderListIncomplete: value => { incomplete = value; }, setTimeout: (fn, ms) => { assert.equal(ms, 45000); timeout = fn; return 1; }, clearTimeout: () => {},
    setSellerOrders: (value) => { sellerOrders = typeof value === 'function' ? value(sellerOrders) : value; },
    getBuyerOrders: async () => [],
    getSellerOrders: async () => {
      if (failSellerIndex) throw Error('direct index unavailable');
      if (delaySellerIndex) await index.promise;
      return [230, 231, 232, 233, 234];
    },
    getOrder: async (orderId, _block, list, windows) => {
      assert.equal(list,true);assert.equal(windows,'base');
      readIds.push(orderId);
      if (failAllDetails) throw Error('READ_FAILED');
      if (orderId === 230) await stall.promise;
      return { orderId };
    },
    getSellerQuotedOrders: async (_ids, publish) => {
      await quoted.promise;
      if (publish) publish([{ orderId: 240 }]);
      return true;
    },
    toPlainOrder: (o) => o, getOrderId: (o) => o.orderId, isLegacyActiveInquiryOrQuote: () => false,
    getStatusValue: () => -1, ORDER_STATUS: {}, mergeSellerOrderSnapshots: merges,
    console: { error() {}, warn() {} },
  });
  return { run, stall, index, quoted, readIds, ids: () => sellerOrders.map((o) => o.orderId), loading: () => loading, incomplete: () => incomplete, ready: () => ready, expire: () => timeout(), filter: () => filter };
}

test('quote and newest direct orders render without waiting for historical direct reads', async () => {
  const h = pageHarness();
  h.run();
  h.quoted.resolve();
  try {
    await flush();
    assert.equal(h.loading(), true);
    assert.ok(h.ids().includes(240));
    assert.ok(h.ids().includes(234));
    assert.equal(h.ids().includes(230), false);
    assert.deepEqual(h.readIds, [234, 233, 232, 231, 230]);
  } finally {
    h.stall.resolve();
    await flush();
  }
  assert.equal(h.loading(), false);
  assert.ok(h.ids().includes(230));
  assert.equal(h.ids().filter((id) => id === 240).length, 1);
});

test('direct seller index failure does not hide confirmed wallet quotes', async () => {
  const h = pageHarness({ failSellerIndex: true });
  h.run();
  h.quoted.resolve();
  await flush();
  assert.deepEqual(h.ids(), [240]);
  assert.equal(h.loading(), false);
});

test('quote discovery starts even when the direct seller index has not responded', async () => {
  const h = pageHarness({ delaySellerIndex: true });
  h.run();
  h.quoted.resolve();
  try {
    await flush();
    assert.deepEqual(h.ids(), [240]);
    assert.deepEqual(h.readIds, []);
  } finally {
    h.index.resolve();
    h.stall.resolve();
    await flush();
  }
});

test('effect cleanup discards late seller batches', async () => {
  const h = pageHarness();
  const cleanup = h.run();
  await flush();
  try {
    assert.equal(typeof cleanup, 'function');
    cleanup();
    const before = h.ids();
    h.quoted.resolve();
    h.stall.resolve();
    await flush();
    assert.deepEqual(h.ids(), before);
  } finally {
    h.quoted.resolve();
    h.stall.resolve();
    await flush();
  }
});

test('failed details preserves same-wallet known orders and stops after the first wholly failed batch', async () => {
  const h = pageHarness({ failAllDetails: true, sameWallet: true, cached: [{orderId: 233}] });
  h.run(); h.quoted.resolve(); await flush();
  assert.deepEqual(h.ids(), [233, 240]); assert.equal(h.incomplete(), true); assert.equal(h.ready(), '');
  assert.deepEqual(h.readIds, [234, 233, 232, 231]); assert.equal(h.loading(), false);
});
test('wallet switch clears prior wallet rows and filters; timeout keeps completed new batches and rejects late responses', async () => {
  const h = pageHarness({ cached: [{orderId: 987}], previousWallet:'97:buyer-wallet' });
  h.run(); h.quoted.resolve(); await flush();
  assert.ok(!h.ids().includes(987)); assert.ok(h.ids().includes(240)); assert.equal(h.filter(),'all'); h.expire();
  const ids = h.ids(); assert.equal(h.loading(), false); assert.equal(h.incomplete(), true);
  h.stall.resolve(); await flush(); assert.deepEqual(h.ids(), ids); assert.ok(!h.ids().includes(230));
});
test('wrong chain never dispatches list RPC work or displays cached rows', async () => {
  const h = pageHarness({ chainId: 56, cached: [{orderId: 987}] });
  h.run(); await flush(); assert.deepEqual(h.ids(), []); assert.deepEqual(h.readIds, []); assert.equal(h.loading(), false);
});
