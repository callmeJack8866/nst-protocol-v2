const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { test } = require('node:test'), { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json')), ts = req('typescript');
const root = process.env.BUYER_LIVE_SYNC_ROOT || '.';
const reader = file => fs.readFileSync(path.join(root, file), 'utf8');
const compile = text => ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function evalCode(text, scope = {}) { return new Function(...Object.keys(scope), compile(text))(...Object.values(scope)); }
const tree = ts.createSourceFile('MyOrders.tsx', reader('frontend/src/pages/MyOrders.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function find(predicate) {
  let found;
  const visit = node => { if (predicate(node)) found = node; if (!found) ts.forEachChild(node, visit); };
  visit(tree); return found;
}
const decl = name => find(n => ts.isVariableDeclaration(n) && n.name.getText(tree) === name)?.initializer?.getText(tree);
const functionSource = name => find(n => ts.isFunctionDeclaration(n) && n.name?.getText(tree) === name).getText(tree);
function loadModule(source, resolve = req) {
  const m = { exports: {} };
  new Function('require', 'exports', 'module', compile(source))(resolve, m.exports, m);
  return m.exports;
}
const ORDER_STATUS = loadModule(fs.readFileSync('frontend/src/constants/orderStatus.ts', 'utf8')).ORDER_STATUS;
const { RFQ_CREATED, QUOTING, MATCHED, WAITING_INITIAL_FEED, LIVE, CANCELLED } = ORDER_STATUS;
const getStatusValue = order => Number(order.status);
const same = (a, b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
const statusImports = name => name.includes('orderStatus') ? { ORDER_STATUS } : req(name);
const { isOpenBuyerQuotePhase, mergeBuyerOrderRead } = loadModule(reader('frontend/src/utils/buyerQuoteAcceptance.ts'), statusImports);
const { mergeOrderSnapshot, mergeSellerOrderSnapshots } = loadModule(fs.readFileSync('shared/sellerOrderSync.mts', 'utf8'), statusImports);
const { getInitialTradeWindow } = loadModule(fs.readFileSync('shared/initialTradeWindow.mts', 'utf8'));
const mergeSilentlyRefreshedOrders = evalCode(functionSource('getSilentOrderRefreshVersion') + '\n' + functionSource('mergeSilentlyRefreshedOrders') + '\nreturn mergeSilentlyRefreshedOrders;', { getStatusValue, mergeOrderSnapshot, mergeBuyerOrderRead });
const effect = find(n => ts.isCallExpression(n) && n.expression.getText(tree) === 'useEffect' && n.arguments[0]?.getText(tree).includes('const refreshWaitingOrders =')).getText(tree);
const buyer = 'test-buyer', seller = 'test-seller', accountKey = '97:' + buyer;
const inquiry = { orderId: 260, buyer, seller: '', status: QUOTING, quotes: [{ quoteId: 160, status: 0 }] };
const pending = { orderId: 260, buyer, seller, status: WAITING_INITIAL_FEED, matchedAt: 1795983778, strikePrice: 0n, lastFeedPrice: 0n, initialFeedExpiresAt: 1795984378, sellerConfirmationExpiresAt: 0, initialWindowsRead: true };
const returned = { ...pending, status: MATCHED, strikePrice: 36000000000000000000n, lastFeedPrice: 36000000000000000000n, sellerConfirmationExpiresAt: 1795984828 };
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { resolve, promise }; };
const flush = () => new Promise(resolve => setImmediate(resolve));
function select(rows, account = buyer) {
  const env = { sourceOrders: rows, useMemo: fn => fn(), account, ORDER_STATUS, getStatusValue, isSameAddress: same, isOpenBuyerQuotePhase };
  return { waitingFeedOrderIdsKey: evalCode('return ' + decl('waitingFeedOrderIdsKey'), env),
    buyerOpenOrderIdsKey: decl('buyerOpenOrderIdsKey') ? evalCode('return ' + decl('buyerOpenOrderIdsKey'), env) : '' };
}
function start(rows, read, options = {}) {
  let buyerRows = rows, sellerRows = options.sellers || [], tick;
  const activeOrdersAccountRef = { current: accountKey }, calls = [], acceptedBuyerBlocks = { current: options.accepted || new Map() };
  const scope = { ...select([...rows, ...sellerRows]), useEffect: fn => fn(), isConnected: true, account: buyer, chainId: options.chainId ?? 97, targetChain: { chainId: 97 }, activeOrdersAccountRef,
    getBuyerOrderForDisplay: (id, session) => { calls.push([id, 'pinned', session]); return read(id); },
    getOrder: (id, block, list, mode) => { calls.push([id, mode, list]); return read(id); }, acceptedBuyerBlocks,
    toPlainOrder: o => o, isSameAddress: same, setBuyerOrders: fn => { buyerRows = fn(buyerRows); }, setSellerOrders: fn => { sellerRows = fn(sellerRows); },
    mergeSilentlyRefreshedOrders, mergeSellerOrderSnapshots, console,
    document: { visibilityState: options.hidden ? 'hidden' : 'visible', addEventListener() {}, removeEventListener() {} },
    window: { setInterval: fn => { tick = fn; return 1; }, clearInterval() {}, addEventListener() {}, removeEventListener() {} } };
  const close = evalCode('return ' + effect, scope);
  return { close, calls, activeOrdersAccountRef, buyerRows: () => buyerRows, sellerRows: () => sellerRows, tick: () => tick?.() };
}
if (process.argv.includes('--baseline')) {
  const h = start([inquiry], async () => returned);
  assert.deepEqual(select([inquiry]), { waitingFeedOrderIdsKey: '', buyerOpenOrderIdsKey: '' });
  assert.deepEqual(h.calls, []);
  assert.equal(h.buyerRows()[0].status, QUOTING);
  console.log('BASELINE_CONFIRMED: buyer #260 stuck in QUOTING does not poll even though chain has MATCHED and a positive price');
} else {
  test('an already-returned #260 advances directly from stale inquiry, independent of quotes and without reload', async () => {
    let next = inquiry;
    const h = start([inquiry], async () => next);
    await flush(); assert.equal(h.buyerRows()[0].status, QUOTING);
    next = returned; h.tick(); await flush();
    const row = h.buyerRows()[0];
    assert.equal(row.status, MATCHED);
    assert.equal(row.lastFeedPrice, 36000000000000000000n);
    assert.equal(getInitialTradeWindow(row, 1795984520).stage, 'confirmation');
    assert.equal(getInitialTradeWindow(row, 1795984520).deadline, 1795984828);
    assert.equal(row.quotes, inquiry.quotes);
    assert.deepEqual(h.sellerRows(), []);
    assert.deepEqual(h.calls, [[260, 'display', true], [260, 'display', true]]);
    h.close();
  });
  test('the same open card can pass through feed, price return and seller confirmation in-place', async () => {
    const h = start([{ ...inquiry, status: RFQ_CREATED }], async () => pending);
    await flush(); assert.equal(h.buyerRows()[0].status, WAITING_INITIAL_FEED); h.close();
    const accepted = new Map([[accountKey + ':260', 100]]);
    const h2 = start(h.buyerRows(), async () => ({ ...returned, __buyerOrderReadBlock: 101 }), { accepted });
    await flush(); assert.equal(h2.buyerRows()[0].status, MATCHED);
    assert.deepEqual(h2.calls, [[260, 'pinned', accountKey]]); h2.close();
    const h3 = start(h2.buyerRows(), async () => ({ ...returned, status: LIVE, __buyerOrderReadBlock: 102 }), { accepted });
    await flush(); assert.equal(h3.buyerRows()[0].status, LIVE); h3.close();
    assert.deepEqual(select(h3.buyerRows()), { waitingFeedOrderIdsKey: '', buyerOpenOrderIdsKey: '' });
  });
  test('a stalled unrelated order does not block publishing a returned price; hidden and wrong-wallet reads do not publish', async () => {
    const slow = deferred(), older = { ...pending, orderId: 250 };
    const h = start([older, inquiry], id => id === 250 ? slow.promise : Promise.resolve(returned));
    await flush(); assert.equal(h.buyerRows().find(o => o.orderId === 260).status, MATCHED);
    h.activeOrdersAccountRef.current = '97:other'; slow.resolve({ ...older, status: CANCELLED }); await flush();
    assert.equal(h.buyerRows().find(o => o.orderId === 250).status, WAITING_INITIAL_FEED); h.close();
    const other = start([inquiry], async () => ({ ...returned, buyer: 'other' })); await flush();
    assert.equal(other.buyerRows()[0].status, QUOTING); other.close();
    for (const options of [{ hidden: true }, { chainId: 56 }]) {
      const skipped = start([inquiry], async () => returned, options); assert.deepEqual(skipped.calls, []); skipped.close?.();
    }
  });
  test('buyer and existing wait polls share a six-read budget and both make progress', async () => {
    const waiting = Array.from({ length: 10 }, (_, i) => ({ ...pending, orderId: 240 + i }));
    const open = Array.from({ length: 7 }, (_, i) => ({ ...inquiry, orderId: 254 + i }));
    const unrelated = [{ ...inquiry, orderId: 261, buyer: 'other' }, { ...inquiry, orderId: 262, sellerQuotePending: true }];
    const h = start([...waiting, ...open, ...unrelated], async () => { throw Error('RPC_LIMIT'); });
    await flush(); assert.deepEqual(h.calls.map(c => c[0]), [249, 248, 247, 246, 260, 259]);
    h.tick(); await flush(); assert.deepEqual(h.calls.slice(6).map(c => c[0]), [245, 244, 243, 242, 258, 257]);
    h.close();
  });
  test('display read keeps the acceptance block fence and lets a price through even with no deadline', async () => {
    let head = 99;
    const calls = [], acceptedBuyerBlocks = { current: new Map([[accountKey + ':260', 100]]) };
    const unverified = { ...returned, initialWindowsRead: false, initialFeedExpiresAt: undefined, sellerConfirmationExpiresAt: undefined };
    const read = evalCode('return ' + decl('getBuyerOrderForDisplay'), { useCallback: fn => fn, acceptedBuyerBlocks,
      getOrder: async (...args) => { calls.push(args); return unverified; }, readProvider: { getBlock: async () => ({ number: head }) },
      withFeedReadTimeout: (work, ms) => { assert.equal(ms, 8000); return work; }, toPlainOrder: o => o });
    await assert.rejects(read(260, accountKey), /BUYER_ACCEPTANCE_BLOCK_NOT_READY/);
    assert.deepEqual(calls, []); head = 101;
    const row = await read(260, accountKey);
    assert.equal(row.__buyerOrderReadBlock, 101); assert.equal(row.status, MATCHED); assert.equal(row.lastFeedPrice, returned.lastFeedPrice);
    assert.equal(getInitialTradeWindow(row, 1795984520).kind, 'loading');
    await read(261, accountKey);
    assert.deepEqual(calls, [[260, 101, true, 'display'], [261, undefined, true, 'display']]);
  });
  test('an optional deadline failure preserves only a verified deadline for the same acceptance and stage', () => {
    const previous = { ...returned, __buyerOrderReadBlock: 101 };
    const fresh = { ...previous, __buyerOrderReadBlock: 102, initialWindowsRead: false, sellerConfirmationExpiresAt: undefined, initialFeedExpiresAt: undefined };
    assert.equal(mergeBuyerOrderRead(previous, fresh).sellerConfirmationExpiresAt, 1795984828);
    assert.equal(mergeBuyerOrderRead(previous, { ...fresh, matchedAt: fresh.matchedAt + 1 }).sellerConfirmationExpiresAt, undefined);
    assert.equal(mergeBuyerOrderRead(previous, { ...fresh, seller: 'other' }).sellerConfirmationExpiresAt, undefined);
    assert.equal(mergeBuyerOrderRead(previous, { ...fresh, status: QUOTING }).status, QUOTING);
    assert.equal(mergeBuyerOrderRead(previous, { ...fresh, __buyerOrderReadBlock: 100, status: QUOTING }), previous);
  });
}
