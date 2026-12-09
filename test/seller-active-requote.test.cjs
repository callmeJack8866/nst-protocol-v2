const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json'));
const ts = req('typescript'), React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');
const root = process.env.REQUOTE_SOURCE_ROOT || '.';
const read = file => {
  const snapshot = path.join(root, 'frontend/src', file);
  return fs.readFileSync(fs.existsSync(snapshot) ? snapshot : path.join('frontend/src', file), 'utf8');
};
const baseline = process.argv.includes('--baseline');
const rpcBaseline = process.argv.includes('--rpc-baseline');
const buyer = '0x000000000000000000000000000000000000b036';
const seller = '0x00000000000000000000000000000000000010f4';
const other = '0x000000000000000000000000000000000000f3e4';
const now = 1796421150;
const order = { orderId: 268, buyer, status: 1, notionalUSDT: 100n * 10n ** 18n,
  maxPremiumRate: 500, createdAt: 1796418614, expiryTimestamp: 1801612800 };
const quote = { orderId: 268, quoteId: 169, seller, status: 0, premiumRate: 495, marginRate: 1000, expiresAt: 1796422214 };
const row = { ...order, seller, sellerQuotePending: true, quoteId: 169, quoteStatus: 0, quoteExpiresAt: quote.expiresAt };
const intent = { orderId: 268, quoteId: 169, seller, chainId: 97 };
const flush = () => new Promise(resolve => setImmediate(resolve));
const noop = () => {};
const clock = { now: () => now * 1000 };
const transpile = text => ts.transpileModule(text, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
} }).outputText;
function compile(code, vars = {}) {
  return new Function('require', 'exports', ...Object.keys(vars), transpile(code))(req, {}, ...Object.values(vars));
}
function load(file, deps = {}) {
  const out = {};
  new Function('require', 'exports', transpile(read(file)))(key => deps[key] || req(key), out);
  return out;
}
const util = baseline ? {} : load('utils/sellerRequote.ts', { './marketLifecycle': load('utils/marketLifecycle.ts') });
function parse(file) {
  return ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
function find(tree, condition) {
  let match;
  function walk(node) {
    if (condition(node)) match = node;
    if (!match) ts.forEachChild(node, walk);
  }
  walk(tree);
  return match;
}
const mine = parse('pages/MyOrders.tsx'), hall = parse('pages/BuyerHall.tsx');
function decl(tree, name) {
  return find(tree, n => ts.isVariableDeclaration(n) && n.name.getText(tree) === name)?.initializer?.getText(tree);
}
function sellerCardActions(value, account = seller, chainId = 97) {
  const attr = find(mine, n => ts.isJsxAttribute(n) && n.name.getText(mine) === 'actions' && n.getText(mine).includes('archiveSellerQuote(order)'));
  assert.ok(attr);
  const nav = [];
  const scope = { ...util, isConnected: Boolean(account), chainId, account, targetChain: { chainId: 97 },
    order: value, orderId: value.orderId, currentTime: now, busy: false,
    orderUnread: false, sellerQuoteCanRequote: false, isSellerQuotePending: item => item.quoteStatus === 0 && item.status === 1,
    sellerQuoteArchiveEnabled: false, QuoteCardToggle: () => null, quoteCardExpanded: true,
    navigate: (...args) => nav.push(args),
  };
  const targetSource = decl(mine, 'activeRequoteTarget');
  const activeRequoteTarget = targetSource ? compile('return (' + targetSource + ');', scope) : null;
  const jsx = compile('return (' + attr.initializer.expression.getText(mine) + ');', { ...scope, activeRequoteTarget });
  const button = React.Children.toArray(jsx.props.children).find(child => child.props.children === '重新报价');
  return { markup: renderToStaticMarkup(jsx), button, nav };
}

function hallFlow({ status = 1, original = quote, statusAfterGate, statusAfterCancel, newReceipt = { status: 1 },
  alreadyCancelled = false, changedWallet = false, decline = false, readError } = {}) {
  const calls = [], toasts = [], formErrors = [], opened = [];
  const openingRequote = { current: null };
  const current = { status, original };
  const cancellationClass = load('utils/walletSignature.ts').WalletSignatureCancelledError;
  const replacementSubmitting = { current: false };
  const common = {
    ...util, TARGET_CHAIN_ID: 97, sessionRef: { current: '97:' + (changedWallet ? other : seller) },
    Date: clock, useCallback: fn => fn, withTimeout: work => work,
    getOrder: async id => { calls.push(['getOrder', id]); return { ...order, status: current.status }; },
    getQuotesForOrder: async id => { calls.push(['getQuotes', id]); return [current.original]; },
    readSellerRequote: async (id, quoteId, minimumBlock) => {
      calls.push(['getOrder', id], ['getQuotes', id]);
      assert.equal(quoteId, intent.quoteId);
      if (newReceipt?.blockNumber && Number(current.original.status) === 4 && !alreadyCancelled) assert.equal(minimumBlock, newReceipt.blockNumber);
      if (readError) throw readError;
      return { order: { ...order, status: current.status }, quotes: [current.original], block: { number: 123, timestamp: now } };
    },
  };
  const readRequoteTarget = compile('return (' + decl(hall, 'readRequoteTarget') + ');', common);
  const effect = find(hall, n => ts.isCallExpression(n) && n.expression.getText(hall) === 'useEffect' &&
    n.arguments[0]?.getText(hall).includes('parseSellerRequoteIntent(location.state)'));
  assert.ok(effect);
  const openVerifiedRequote = compile('return (' + decl(hall, 'openVerifiedRequote') + ');', {
    ...common, readRequoteTarget, openingRequote, setOpeningRequoteId: noop, lastRequoteWarning: { current: { key: '', at: 0 } },
    getSeatCapacity: noop, isSeatActive: noop,
    showQuoteForm: (rfq, q, target) => opened.push({ rfq, q, target }),
    showToast: (...args) => toasts.push(args), setQuoteSnapshots: noop, quoteReadRevision: { current: 0 },
  });
  const runEffect = compile('return (' + effect.arguments[0].getText(hall) + ');', {
    ...common, openVerifiedRequote, account: seller, chainId: 97,
    location: { pathname: '/buyer-hall', search: '', state: { sellerRequote: intent } },
    navigate: (...args) => calls.push(['navigate', ...args]),
  });
  const openFromHall = compile('return (' + decl(hall, 'openQuote') + ');', {
    ...common, openVerifiedRequote, openingRequote, account: seller, chainId: 97,
    getActiveQuoteFromAccount: quotes => quotes[0], quoteSnapshots: { 268: { quotes: [original] } },
    showToast: (...args) => toasts.push(args),
  });
  const submitSelectedQuote = compile('return (' + decl(hall, 'submitSelectedQuote') + ');', {
    ...common, readRequoteTarget, account: seller, chainId: 97, nowTimestamp: now,
    replacementTarget: intent, replacementCancelled: alreadyCancelled, replacementSubmitting, selectedRFQ: order,
    setSubmitting: noop, setSubmitError: msg => formErrors.push(msg), setQuoteConfirmOpen: confirmed => calls.push(['confirm', confirmed]),
    isMarketListingExpired: () => false, getPremiumRateLimitError: () => '', getQuoteSubmissionRoute: () => ({ kind: 'quote' }),
    minAllowedMarginRateBp: 1000, quoteConfirmed: true, quoteForm: { premiumRate: '4.8', marginRate: '10' },
    provider: {}, requireTradingChannel: async () => {
      calls.push(['binding']);
      if (statusAfterGate !== undefined) current.status = statusAfterGate;
    },
    setCancellingQuoteId: noop, setReplacementCancelled: next => calls.push(['replacementCancelled', next]),
    cancelQuote: async id => {
      calls.push(['cancelQuote', id]);
      if (decline) throw new cancellationClass({ code: 4001 });
      if (newReceipt?.status === 1) current.original = { ...current.original, status: 4 };
      if (statusAfterCancel !== undefined) current.status = statusAfterCancel;
      return newReceipt;
    },
    clampHoursInput: () => '12', submitQuote: async params => calls.push(['submitQuote', params.orderId, params.premiumRate]),
    showToast: (...args) => toasts.push(args), WalletSignatureCancelledError: cancellationClass,
    getQuoteSubmitErrorMessage: e => e.message, clearAlertsDraft: noop, closeQuoteDialog: () => calls.push(['close']), loadRFQs: async () => calls.push(['refresh']),
  });
  return { calls, toasts, formErrors, opened, runEffect, openFromHall, submitSelectedQuote, replacementSubmitting };
}

if (rpcBaseline) {
  const opened = [], warnings = [];
  const hallOrder = { ...order, orderId: 272, status: 'QUOTING', createdAt: 1796771992, expiryTimestamp: 1804550400 };
  const hallQuote = { ...quote, orderId: 272, quoteId: 174, expiresAt: 1796775592 };
  compile('return (' + decl(hall, 'openQuote') + ');', {
    quoteBlockedReason: () => '', myActiveQuotes: { 272: hallQuote }, chainId: 97, TARGET_CHAIN_ID: 97, account: seller,
    Date: { now: () => 1796772600 * 1000 }, ...util,
    showToast: (...args) => warnings.push(args), showQuoteForm: (...args) => opened.push(args),
  })(hallOrder);
  assert.deepEqual(opened, []);
  assert.deepEqual(warnings, [['warning', '原报价状态或钱包网络已变化，请刷新后重试。']]);
  console.log('BASELINE #272/#174 active QUOTING card rejects re-quote without making an RPC call');
} else if (baseline) {
  const old = sellerCardActions(row);
  assert.match(old.markup, /取消报价/);
  assert.doesNotMatch(old.markup, /重新报价/);
  assert.equal(decl(hall, 'readRequoteTarget'), undefined);
  console.log('BASELINE active #B-00268 / #169 seller card has 取消报价 but no 重新报价; no fresh per-quote route.');
} else {
  test('My Orders active seller row keeps cancel and adds an independent re-quote action bound to its order, quote, wallet and chain', () => {
    const card = sellerCardActions(row);
    assert.match(card.markup, /取消报价/);
    assert.ok(card.button);
    let stopped = false;
    card.button.props.onClick({ stopPropagation() { stopped = true; } });
    assert.equal(stopped, true);
    assert.deepEqual(card.nav, [['/buyer-hall', { state: { sellerRequote: intent } }]]);
  });
  test('render hides re-quote for buyer/other wallet, wrong chain, missing quote, locked, accepted, cancelled, rejected, expired, or archived', () => {
    for (const status of [2, 3, 4, 10]) assert.equal(sellerCardActions({ ...row, status }).button, undefined);
    for (const quoteStatus of [undefined, null, 1, 2, 3, 4]) assert.equal(sellerCardActions({ ...row, quoteStatus }).button, undefined);
    for (const overrides of [{ quoteExpiresAt: now }, { quoteId: 0 }, { archivedBySeller: true }, { createdAt: now - 3600 }]) {
      assert.equal(sellerCardActions({ ...row, ...overrides }).button, undefined);
    }
    for (const address of [buyer, other, null]) assert.equal(sellerCardActions(row, address).button, undefined);
    assert.equal(sellerCardActions(row, seller, 56).button, undefined);
  });
  test('direct entry opens the existing form with the freshly read original terms; opening/clicking to review never touches the wallet', async () => {
    const h = hallFlow();
    h.runEffect();
    await flush();
    assert.deepEqual(h.opened, [{ rfq: order, q: quote, target: intent }]);
    assert.deepEqual(h.calls, [['getOrder', 268], ['getQuotes', 268], ['navigate', '/buyer-hall', { replace: true, state: null }]]);
    await h.submitSelectedQuote(false);
    assert.deepEqual(h.calls.slice(-3), [['getOrder', 268], ['getQuotes', 268], ['confirm', true]]);
    assert.equal(h.replacementSubmitting.current, false);
  });
  test('Hall QUOTING status opens the form once on repeated clicks; transport failure is not an invalid quote or wallet', async () => {
    const card = { ...order, status: 'QUOTING' };
    const h = hallFlow();
    h.openFromHall(card); h.openFromHall(card); h.openFromHall(card);
    await flush();
    assert.deepEqual(h.calls, [['getOrder', 268], ['getQuotes', 268]]);
    assert.equal(h.opened.length, 1);
    const busy = hallFlow({ readError: new Error('链上报价读取繁忙，请稍后再点「重新报价」，无需刷新整页。') });
    busy.openFromHall(card); busy.openFromHall(card);
    await flush();
    busy.openFromHall(card);
    await flush();
    assert.equal(busy.opened.length, 0);
    assert.deepEqual(busy.toasts, [['warning', '链上报价读取繁忙，请稍后再点「重新报价」，无需刷新整页。']]);
    assert.ok(!busy.calls.some(([name]) => name === 'cancelQuote' || name === 'submitQuote'));
  });
  test('stale card cannot open the form if already accepted; session switch or a different original quote blocks the same deep link', async () => {
    for (const opts of [{ status: 3 }, { status: 2 }, { changedWallet: true }, { original: { ...quote, quoteId: 170 } }]) {
      const h = hallFlow(opts);
      h.runEffect();
      await flush();
      assert.deepEqual(h.opened, []);
      assert.equal(h.toasts[0][0], 'warning');
      assert.ok(!h.calls.some(([action]) => action === 'cancelQuote' || action === 'submitQuote'));
    }
  });
  test('confirm rechecks chain before asking for cancellation and again after the reminder gate', async () => {
    for (const opts of [{ status: 3 }, { statusAfterGate: 3 }, { status: 1, original: { ...quote, status: 1 } }]) {
      const h = hallFlow(opts);
      await h.submitSelectedQuote(true);
      assert.ok(h.formErrors.at(-1));
      assert.ok(!h.calls.some(([action]) => action === 'cancelQuote' || action === 'submitQuote'));
    }
  });
  test('confirmed replacement uses the existing exact-quote cancellation then submits the edited quote only after receipt and latest RFQ check', async () => {
    const h = hallFlow({ newReceipt: { status: 1, blockNumber: 123 } });
    await h.submitSelectedQuote(true);
    assert.deepEqual(h.calls, [
      ['getOrder', 268], ['getQuotes', 268], ['binding'], ['getOrder', 268], ['getQuotes', 268],
      ['cancelQuote', 169], ['replacementCancelled', true], ['getOrder', 268], ['getQuotes', 268],
      ['submitQuote', 268, 480], ['close'], ['refresh'],
    ]);
    assert.deepEqual(h.toasts, [['success', '原报价已取消，新报价已提交成功。']]);
  });
  test('rejecting the cancellation signature or lacking a success receipt never submits a new quote', async () => {
    for (const opts of [{ decline: true }, { newReceipt: null }, { newReceipt: { status: 0 } }]) {
      const h = hallFlow(opts);
      await h.submitSelectedQuote(true);
      assert.equal(h.calls.filter(([name]) => name === 'cancelQuote').length, 1);
      assert.ok(!h.calls.some(([name]) => name === 'submitQuote' || name === 'replacementCancelled'));
      if (opts.decline) assert.deepEqual(h.toasts, [['info', '你已取消签名，本次操作未提交']]);
    }
  });
  test('if a buyer selects another quote meanwhile, stop before new submit; retry after verified prior cancellation does not cancel again', async () => {
    const h = hallFlow({ statusAfterCancel: 3 });
    await h.submitSelectedQuote(true);
    assert.ok(!h.calls.some(([name]) => name === 'submitQuote'));
    assert.match(h.formErrors.at(-1), /原报价已取消.*已被接受/);
    const retry = hallFlow({ alreadyCancelled: true, original: { ...quote, status: 4 } });
    await retry.submitSelectedQuote(true);
    assert.ok(!retry.calls.some(([name]) => name === 'cancelQuote'));
    assert.deepEqual(retry.calls.find(([name]) => name === 'submitQuote'), ['submitQuote', 268, 480]);
  });
  test('forged owner/chain state and new quote under the same wallet cannot bypass the exact original quote check', () => {
    assert.equal(util.parseSellerRequoteIntent({ sellerRequote: { ...intent, seller: 'invalid' } }), null);
    assert.throws(() => util.assertSellerRequoteState(order, [{ ...quote, seller: other }], intent, now), /原报价状态已变化/);
    assert.throws(() => util.assertSellerRequoteState(order, [{ ...quote, status: 4 }, { ...quote, quoteId: 170 }], intent, now, true), /原报价状态已变化/);
  });
}
