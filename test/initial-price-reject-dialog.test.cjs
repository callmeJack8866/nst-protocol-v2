const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { test } = require('node:test');
const req = createRequire(path.resolve('frontend/package.json'));
const ts = req('typescript');
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');
const { parseUnits, formatUnits } = req('ethers');
const root = process.env.REJECT_DIALOG_ROOT || '.';
const first = 1796422060;
const account = '0x00000000000000000000000000000000000010f4';
const buyer = '0x000000000000000000000000000000000000b036';
const freshOrder = { orderId: 268, status: 2, seller: account, buyer, underlyingName: '成都华微', underlyingCode: '688709',
  currentMargin: parseUnits('10', 18), strikePrice: 30n, lastFeedPrice: 30n, matchedAt: first - 200,
  initialFeedExpiresAt: first + 400, sellerConfirmationExpiresAt: first + 600, initialWindowsRead: true };
const feeRule = { rejectionPenaltyRateBp: 150 };
const flush = () => new Promise(resolve => setImmediate(resolve));
const baseline = process.argv.includes('--baseline');
const no = () => {};
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const pageFile = 'frontend/src/pages/MyOrders.tsx';
const ast = f => ts.createSourceFile(f, read(f), ts.ScriptTarget.Latest, true, f.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const tree = ast(pageFile);
const transpile = s => ts.transpileModule(s, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
} }).outputText;
const compile = (source, vars = {}) => new Function('require', 'exports', ...Object.keys(vars), transpile(source))(req, {}, ...Object.values(vars));
function load(f) {
  const exports = {};
  new Function('require', 'exports', transpile(read(f)))(req, exports);
  return exports;
}
function find(source, filter) {
  let match;
  function walk(node) {
    if (filter(node)) match = node;
    if (!match) ts.forEachChild(node, walk);
  }
  walk(source);
  return match;
}
const decl = (name, source = tree) => find(source, n => ts.isVariableDeclaration(n) && n.name.getText(source) === name)?.initializer.getText(source);
const fn = name => find(tree, n => ts.isFunctionDeclaration(n) && n.name?.text === name).getText(tree);
const { calculateInitialPriceRejection } = load('frontend/src/utils/initialFeedFinancialRules.ts');
const { assertInitialTradeDecision } = load('shared/initialTradeWindow.mts');
const fixtureReview = { orderId: 268, underlyingName: '成都华微', underlyingCode: '688709', rateBp: 150,
  funds: calculateInitialPriceRejection(freshOrder.currentMargin, 150n) };

function harness({ order = freshOrder, receipt = { status: 1 }, failRead, response = false } = {}) {
  const calls = [], toasts = [];
  const inFlight = { current: false }, version = { current: 0 }, choice = { current: null };
  const session = { current: '97:' + account };
  let review = null, active = null, liveOrder = order, rules = feeRule, now = first;
  const vars = {
    account, chainId: 97, targetChain: { chainId: 97 }, TARGET_CHAIN_ID: 97, activeOrdersAccountRef: session,
    initialRejectionChoice: choice, initialRejectionInFlight: inFlight, initialRejectionVersion: version,
    setInitialRejectionReview: value => { review = value; }, chainTimeOffset: 0,
    setWorkingOrderId: next => { active = typeof next === 'function' ? next(active) : next; },
    prepareQuoteStep: promise => promise, currentTime: first, Date: { now: () => now * 1000 },
    getOrder: async id => { calls.push(['read-order', id]); if (failRead) throw Error('RPC 无响应'); return liveOrder; },
    readInitialFeedFinancialRules: async () => { calls.push(['read-fees']); return rules; },
    getContractAddresses: () => ({}), readProvider: {}, isSameAddress: (a,b) => String(a).toLowerCase() === String(b).toLowerCase(),
    assertInitialTradeDecision, calculateInitialPriceRejection, formatUnits,
    window: { confirm: message => { calls.push(['native', message]); return response; } },
    rejectTradeAfterInitialFeed: async id => { calls.push(['wallet', id]); return receipt; },
    showToast: (...args) => toasts.push(args), refreshOrders: () => calls.push(['refresh']),
  };
  const start = compile('return (' + decl('handleRejectTradeAfterInitialFeed') + ');', vars);
  const answer = baseline ? null : compile('return (' + decl('answerInitialRejectionReview') + ');', vars);
  const effect = baseline ? null : find(tree, n => ts.isCallExpression(n) && n.expression.getText(tree) === 'useEffect'
    && n.arguments[0]?.getText(tree).includes('++initialRejectionVersion.current'));
  const cleanup = effect ? compile('return (' + effect.arguments[0].getText(tree) + ');', vars)() : no;
  return {
    start: click => start(click || order), answer, calls, toasts, cleanup,
    review: () => review, active: () => active, session, locked: () => inFlight.current,
    changeOrder: next => { liveOrder = { ...liveOrder, ...next }; },
    changeFee: rate => { rules = { rejectionPenaltyRateBp: rate }; },
    tick: value => { now = value; },
  };
}

function reviewNode(review, answer = no) {
  const modal = find(tree, n => ts.isJsxElement(n) && n.openingElement.tagName.getText(tree) === 'Modal'
    && n.openingElement.attributes.getText(tree).includes('确认拒绝初始价格'));
  assert.ok(modal);
  const ui = ast('frontend/src/components/UI.tsx');
  return compile('return (' + modal.getText(tree) + ');', {
    initialRejectionReview: review, answerInitialRejectionReview: answer, formatUnits,
    Modal: compile(fn('Modal') + '\nreturn Modal;'),
    SnapshotLine: compile(fn('SnapshotLine') + '\nreturn SnapshotLine;'),
    ActionButton: compile('return (' + decl('ActionButton', ui) + ');'),
  });
}

if (baseline) {
  (async () => {
    const prior = harness();
    await prior.start();
    const native = prior.calls.find(([kind]) => kind === 'native');
    assert.ok(native);
    assert.match(native[1], /卖方当前保证金 10\.0 USDT/);
    assert.match(native[1], /1\.5% = 0\.15 USDT，退回 9\.85 USDT/);
    assert.ok(!prior.calls.some(([kind]) => kind === 'wallet'));
    console.log('BASELINE the initial-price refusal opens a browser-native confirm after fee reads; cancel sends no wallet request.');
  })().catch(error => { console.error(error); process.exitCode = 1; });
} else if (process.argv.includes('--preview')) {
  const css = fs.readFileSync(process.argv.at(-2), 'utf8');
  const output = process.argv.at(-1);
  const markup = renderToStaticMarkup(reviewNode(fixtureReview));
  fs.writeFileSync(output, '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>NST · 弹窗样式验证</title><style>'
    + css + '</style><body class="min-h-screen bg-background text-foreground"><main class="mx-auto max-w-5xl p-6"><h1 class="text-xl font-semibold">我的订单 → 报价中</h1><section class="mt-4 rounded-2xl border border-border bg-card p-5"><h2 class="font-semibold">成都华微（688709）</h2><p class="pt-2 text-sm text-muted-foreground">订单 #268 · 初始价格已回传 · 等待卖方确认</p></section></main>'
    + markup + '</body></html>', 'utf8');
  console.log('RENDERED_' + path.basename(output));
} else {
  test('same NST modal shell renders an accessible dark review, with each live financial amount shown separately', () => {
    const html = renderToStaticMarkup(reviewNode(fixtureReview));
    assert.match(html, /role="alertdialog" aria-modal="true" aria-label="确认拒绝初始价格"/);
    assert.match(html, /bg-black\/70/);
    assert.match(html, /border-border bg-card shadow-2xl/);
    assert.match(html, /订单 #268.*成都华微/);
    assert.match(html, /当前锁定保证金.*10\.0 USDT/);
    assert.match(html, /拒绝扣费（1\.5%）.*0\.15 USDT/);
    assert.match(html, /预计退回保证金.*9\.85 USDT/);
    assert.match(html, /已收取的原喂价服务费不退；另需网络 Gas/);
    assert.match(html, /autofocus=""[^>]*>暂不拒绝/);
    assert.match(html, /确认拒绝/);
    assert.doesNotMatch(decl('handleRejectTradeAfterInitialFeed'), /window\.confirm/);
  });
  test('closing with the usual close button or Escape causes no transaction and releases the busy state', async () => {
    for (const how of ['close', 'Escape']) {
      const h = harness();
      const pending = h.start();
      await flush();
      assert.equal(h.review().orderId, 268);
      assert.equal(h.active(), 268);
      const dialog = reviewNode(h.review(), h.answer);
      if (how === 'close') dialog.props.onClose();
      else dialog.type(dialog.props).props.onKeyDown({ key: 'Escape', preventDefault: no, stopPropagation: no });
      await pending;
      assert.deepEqual(h.calls, [['read-order', 268], ['read-fees']]);
      assert.equal(h.active(), null);
      assert.equal(h.review(), null);
    }
  });
  test('only one explicit confirmation re-reads the chain and requests the original rejection transaction once', async () => {
    const h = harness();
    const pending = h.start();
    await h.start();
    await flush();
    assert.ok(h.locked());
    assert.deepEqual(h.calls, [['read-order', 268], ['read-fees']]);
    h.answer(true); h.answer(true);
    await pending;
    assert.deepEqual(h.calls, [['read-order', 268], ['read-fees'], ['read-order', 268], ['read-fees'], ['wallet', 268], ['refresh']]);
    assert.deepEqual(h.toasts, [['success', '已拒绝本次成交，资金和询价状态已按合约更新']]);
    assert.equal(h.locked(), false);
  });
  test('a different fee, guarantee, or accepted quote round after opening requires a new review, without a wallet request', async () => {
    for (const change of [
      h => h.changeFee(180),
      h => h.changeOrder({ currentMargin: parseUnits('12', 18) }),
      h => h.changeOrder({ matchedAt: first + 1, strikePrice: 31n, lastFeedPrice: 31n }),
    ]) {
      const h = harness();
      const pending = h.start();
      await flush();
      assert.ok(h.review());
      change(h);
      h.answer(true);
      await pending;
      assert.ok(!h.calls.some(([kind]) => kind === 'wallet'));
      assert.equal(h.toasts[0][0], 'warning');
      assert.equal(h.review(), null);
    }
  });
  test('the modal never sends after timeout, changed wallet, or teardown', async () => {
    for (const condition of ['deadline', 'wallet', 'cleanup']) {
      const h = harness();
      const pending = h.start();
      await flush();
      if (condition === 'deadline') h.tick(freshOrder.sellerConfirmationExpiresAt);
      if (condition === 'wallet') h.session.current = '97:' + buyer;
      if (condition === 'cleanup') h.cleanup();
      h.answer(true);
      await pending;
      assert.ok(!h.calls.some(([kind]) => kind === 'wallet'));
      assert.equal(h.locked(), false);
    }
  });
  test('an RPC failure, unauthorized seller, or absent receipt does not create a successful rejection result', async () => {
    for (const options of [{ failRead: true }, { order: { ...freshOrder, seller: buyer } }, { receipt: null }]) {
      const h = harness(options);
      const pending = h.start();
      await flush();
      if (options.receipt === null) {
        assert.ok(h.review());
        h.answer(true);
      } else assert.equal(h.review(), null);
      await pending;
      assert.ok(!h.toasts.some(([type]) => type === 'success'));
      assert.ok(!h.calls.some(([kind]) => kind === 'refresh'));
      assert.equal(h.active(), null);
    }
  });
}
