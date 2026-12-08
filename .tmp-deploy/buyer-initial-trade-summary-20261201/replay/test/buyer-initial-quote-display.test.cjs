const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { test } = require('node:test'), { createRequire } = require('node:module');
const requireFrontend = createRequire(path.resolve('frontend/package.json'));
const ts = requireFrontend('typescript'), React = requireFrontend('react');
const { renderToStaticMarkup } = requireFrontend('react-dom/server');
const page = fs.readFileSync(path.join(process.env.BUYER_INITIAL_UI_ROOT || '.', 'frontend/src/pages/MyOrders.tsx'), 'utf8');
const tree = ts.createSourceFile('MyOrders.tsx', page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const compile = source => ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function find(predicate) {
  let found;
  function visit(node) { if (predicate(node)) found = node; if (!found) ts.forEachChild(node, visit); }
  visit(tree);
  assert.ok(found);
  return found;
}
const tagNode = find(n => ts.isJsxAttribute(n) && n.name.getText(tree) === 'tags' && n.getText(tree).includes('tone="buyer"'));
const bodyNode = find(n => ts.isConditionalExpression(n) && n.condition.getText(tree) === 'isBuyerInquiryOrder' && n.whenTrue.getText(tree).includes('<BuyerQuoteSyncNotice'));
const phaseExpr = find(n => ts.isVariableDeclaration(n) && n.name.getText(tree) === 'phaseLabel').initializer.getText(tree);
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file).exports;
  const m = { exports: {} };
  cache.set(file, m);
  new Function('require', 'module', 'exports', compile(fs.readFileSync(file, 'utf8')))(name => {
    if (!name.startsWith('.')) return requireFrontend(name);
    const base = path.resolve(path.dirname(file), name);
    return load([base, base + '.ts', base + '.tsx', base + '.mts'].find(f => fs.existsSync(f) && fs.statSync(f).isFile()));
  }, m, m.exports);
  return m.exports;
}
function evalExpr(source, scope) {
  return new Function('require', 'exports', ...Object.keys(scope), compile('return (' + source + ');'))(requireFrontend, {}, ...Object.values(scope));
}
const { ORDER_STATUS } = load('frontend/src/constants/orderStatus.ts');
const { isOpenBuyerQuotePhase } = load('frontend/src/utils/buyerQuoteAcceptance.ts');
const { getBuyerQuoteRead } = load('frontend/src/utils/buyerQuoteRead.ts');
const { BuyerQuoteSyncNotice } = load('frontend/src/components/BuyerQuoteSyncNotice.tsx');
const { InitialTradeWindowNotice } = load('frontend/src/components/InitialTradeWindowNotice.tsx');
const { getInitialTradeWindow, initialWindowTimeoutLabel } = load('frontend/src/utils/initialTradeWindow.ts');
const deadline = 1795983107;
const fixture = { orderId: 259, status: ORDER_STATUS.WAITING_INITIAL_FEED, strikePrice: 0n, lastFeedPrice: 0n, initialFeedExpiresAt: deadline, sellerConfirmationExpiresAt: 0, initialWindowsRead: true };
function render({ phase, order = fixture, now = deadline - 120, expanded = true, hasSnapshot = false, count = 0 }) {
  const buyerInquiryOpen = isOpenBuyerQuotePhase(order.status);
  const initialWindow = getInitialTradeWindow(order, now);
  const buyerQuoteRead = getBuyerQuoteRead(phase, hasSnapshot, count);
  const labelScope = { isBuyerInquiryOrder: true, order, isSellerOrder: false, currentTime: now, initialWindow, initialWindowTimeoutLabel,
    getMyOrderPhaseLabel: evalExpr(find(n => ts.isFunctionDeclaration(n) && n.name?.getText(tree) === 'getMyOrderPhaseLabel').getText(tree), {
      getStatusValue: o => o.status, ORDER_STATUS, isOpenOrderExpired: () => false, toNumber: Number,
    }) };
  const scope = { ...labelScope, buyerInquiryOpen, buyerInquiryExpanded: expanded, buyerQuoteRead, BuyerQuoteSyncNotice, InitialTradeWindowNotice,
    phaseLabel: evalExpr(phaseExpr, labelScope), buyerInquiryStatusLabel: buyerQuoteRead.title, openOrderExpired: false, getRfqDeadlineText: () => '剩余 10分0秒',
    getMyOrderTypeLabel: () => '买单', getContractStructureLabel: () => '期权结构', shortDirectionLabel: '看涨', directionTone: 'call',
    QuoteOrderTag: ({ children }) => React.createElement('span', null, children), QuoteIcon: () => null, acceptedBuyerQuote: undefined,
    initialFeedRules: null, displayQuotes: [], orderId: order.orderId, setExpandedBuyerInquiryIds() {} };
  return renderToStaticMarkup(React.createElement(React.Fragment, null,
    evalExpr(tagNode.initializer.expression.getText(tree), scope), evalExpr(bodyNode.whenTrue.getText(tree), scope)));
}

if (process.argv.includes('--baseline')) {
  const html = render({ phase: 'error' });
  assert.match(html, /报价已接受，待初始喂价/);
  assert.match(html, /报价容量 --\/5 · 报价读取失败/);
  assert.match(html, /当前报价数量待核验/);
  console.log('BASELINE_CONFIRMED: accepted #259 showed feed phase and quote-read failure simultaneously');
} else {
  test('waiting for the initial feed ignores pending, failed and empty quote snapshots', () => {
    for (const phase of [undefined, 'loading', 'error', 'ready']) {
      const html = render({ phase, hasSnapshot: phase === 'ready' });
      assert.match(html, /报价已接受，待初始喂价/);
      assert.match(html, /初始喂价倒计时：02分00秒/);
      assert.match(html, /报价记录与成交条件/);
      assert.doesNotMatch(html, /报价读取失败|报价同步中|暂无有效报价|报价容量/);
    }
  });
  test('initial feed deadline remains visible even when quote details are collapsed', () => {
    const html = render({ phase: 'error', expanded: false });
    assert.match(html, /aria-expanded="false"/);
    assert.match(html, /链上截止时间/);
    assert.doesNotMatch(html, /报价读取失败/);
  });
  test('before quote acceptance, real quote-reading and empty states are still distinct', () => {
    for (const status of [ORDER_STATUS.RFQ_CREATED, ORDER_STATUS.QUOTING]) {
      const order = { ...fixture, status };
      assert.match(render({ phase: 'error', order }), /报价读取失败/);
      assert.match(render({ phase: 'loading', order }), /报价同步中/);
      assert.match(render({ phase: 'ready', order, hasSnapshot: true }), /报价容量 0\/5.*暂无有效报价/);
      assert.doesNotMatch(render({ phase: 'error', order }), /初始喂价倒计时/);
    }
  });
  test('at expiry, render initial feed timeout rather than quote failure or cancellation', () => {
    const html = render({ phase: 'error', now: deadline });
    assert.match(html, /初始喂价已超时/);
    assert.match(html, /等待链上处理/);
    assert.doesNotMatch(html, /报价读取失败|询价中|订单已取消|卖方确认已超时/);
  });
  test('after the price returns, the actual seller confirmation window replaces the feed window', () => {
    const order = { ...fixture, status: ORDER_STATUS.MATCHED, strikePrice: 35n, lastFeedPrice: 35n, sellerConfirmationExpiresAt: deadline + 600 };
    const html = render({ phase: 'error', order, now: deadline + 1 });
    assert.match(html, /待卖方确认标的价格/);
    assert.match(html, /卖方确认倒计时：09分59秒/);
    assert.doesNotMatch(html, /报价读取失败|初始喂价倒计时/);
  });
}
