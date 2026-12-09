const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { test } = require('node:test'), { createRequire } = require('node:module');
const frontend = createRequire(path.resolve('frontend/package.json'));
const ts = frontend('typescript'), React = frontend('react'), { renderToStaticMarkup } = frontend('react-dom/server');
const sourceRoot = process.env.SELLER_RFQ_UI_ROOT || '.';
const relative = 'frontend/src/pages/MyOrders.tsx';
const tree = ts.createSourceFile(relative, fs.readFileSync(path.join(sourceRoot, relative), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const compile = text => ts.transpileModule(text, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function find(predicate) {
  let found;
  function visit(node) { if (predicate(node)) found = node; if (!found) ts.forEachChild(node, visit); }
  visit(tree);
  return found;
}
const declaration = name => find(n => ts.isVariableDeclaration(n) && n.name.getText(tree) === name)?.initializer;
function buildExpression(node) {
  const compiled = compile('return (' + node.getText(tree) + ');');
  return (runtime, scope) => new Function('require', 'exports', ...Object.keys(scope), compiled)(runtime, {}, ...Object.values(scope));
}
const loadFn = (name, scope) => buildExpression(find(n => ts.isFunctionDeclaration(n) && n.name?.text === name))(frontend, scope);
const tags = tone => buildExpression(find(n => ts.isJsxAttribute(n) && n.name.getText(tree) === 'tags'
  && n.getText(tree).includes(`tone="${tone}"`) && n.getText(tree).includes(tone === 'seller' ? 'selectedSellerInitial' : 'buyerInquiryOpen')).initializer.expression);

const { ORDER_STATUS } = require(path.resolve('frontend/src/constants/orderStatus.ts'));
const { getMarketListingExpiresAt, isMarketListingExpired } = require(path.resolve('frontend/src/utils/marketLifecycle.ts'));
const { formatCountdownToTimestamp } = require(path.resolve('frontend/src/utils/countdown.ts'));
const { getInitialTradeWindow } = require(path.resolve('shared/initialTradeWindow.mts'));
function loadModule(file, resolve = frontend) {
  const m = { exports: {} };
  new Function('require', 'module', 'exports', compile(fs.readFileSync(file, 'utf8')))(resolve, m, m.exports);
  return m.exports;
}
const { QuoteOrderHeading, QuoteOrderTag } = loadModule('frontend/src/components/QuoteOrderHeading.tsx');
const { initialWindowCountdown, initialWindowTimeoutLabel } = loadModule('frontend/src/utils/initialTradeWindow.ts', name => name === './countdown'
  ? { formatCountdownToTimestamp } : { getInitialTradeWindow });
const { isOpenBuyerQuotePhase } = loadModule('frontend/src/utils/buyerQuoteAcceptance.ts', name => name === '../constants/orderStatus' ? { ORDER_STATUS } : frontend(name));

const functions = { ORDER_STATUS, getMarketListingExpiresAt, isMarketListingExpired, formatCountdownToTimestamp };
for (const name of ['getStatusValue', 'getRfqDeadline', 'getRfqDeadlineText', 'isOpenOrderExpired', 'getQuoteStatusLabel', 'isSellerQuoteExpired']) {
  functions[name] = loadFn(name, functions);
}
if (find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'getQuoteCountdownText')) {
  functions.getQuoteCountdownText = loadFn('getQuoteCountdownText', functions); // old release, for the failing scenario
}
const renderTags = { seller: tags('seller'), buyer: tags('buyer') };
const renderCountdown = Object.fromEntries(['buyerInquiryOpen', 'inquiryCountdownText', 'sellerQuoteCountdownText']
  .filter(name => declaration(name)).map(name => [name, buildExpression(declaration(name))]));

// Replay #272 after #175 was rejected, before the inquiry closed. Current chain time is outside this window.
const rejectedAt = 1796773883, deadline = 1796775592;
const fixture = { orderId: 272, status: ORDER_STATUS.RFQ_CREATED, createdAt: deadline - 3600,
  expiryTimestamp: 1804550400, quoteId: 175, quoteStatus: 2, quoteExpiresAt: deadline };
function render(side, order = fixture, currentTime = rejectedAt + 1, selectedSellerInitial = false) {
  const status = functions.getStatusValue(order), rfqDeadline = functions.getRfqDeadline(order);
  const initialWindow = getInitialTradeWindow(order, currentTime);
  const scope = { ...functions, order, status, currentTime, rfqDeadline, initialWindow, selectedSellerInitial, isOpenBuyerQuotePhase,
    openOrderExpired: functions.isOpenOrderExpired(order, currentTime),
    activeSellerQuoteExpired: order.quoteStatus === 0 && functions.isSellerQuoteExpired(order, currentTime),
    sellerQuoteStatusLabel: functions.getQuoteStatusLabel(order), initialWindowCountdown, initialWindowTimeoutLabel,
    initialAnchorPriceReady: status === ORDER_STATUS.MATCHED && Number(order.lastFeedPrice || 0) > 0,
    QuoteOrderTag, getMyOrderTypeLabel: () => '买单', getContractStructureLabel: () => '期权结构', directionTone: 'call', shortDirectionLabel: '看涨',
    buyerInquiryStatusLabel: '询价中', phaseLabel: '待初始喂价或确认', buyerQuoteRead: { capacity: '0/5' } };
  for (const [name, run] of Object.entries(renderCountdown)) scope[name] = run(frontend, scope);
  return renderToStaticMarkup(React.createElement(QuoteOrderHeading, { title: '海天瑞声（688787）', number: '买单 272 · #B-00272',
    tags: renderTags[side](frontend, scope) }));
}

const replay = () => [render('seller'), render('buyer')];
if (process.argv.includes('--baseline')) {
  const [seller, buyer] = replay();
  assert.match(seller, /买方已拒绝成交[\s\S]*?倒计时 --/);
  assert.ok(buyer.includes('倒计时 28:28'));
  console.log('BASELINE #272 quote #175 rejected: seller "倒计时 --"; buyer "倒计时 28:28".');
} else if (process.argv.includes('--preview')) {
  const pass = process.argv.indexOf('--preview');
  const css = fs.readFileSync(process.argv[pass + 2], 'utf8');
  const [seller, buyer] = replay();
  fs.writeFileSync(process.argv[pass + 1], `<!doctype html><meta charset="utf-8"><style>${css}</style>
    <section id="seller" class="quote-order-card">${seller}</section><section id="buyer" class="quote-order-card">${buyer}</section>
    <section id="expired" class="quote-order-card">${render('seller', fixture, deadline)}</section><output id="result"></output><script>
    const label = id => document.querySelector('#' + id + ' .text-rose-400');
    const works = (id, text) => label(id)?.textContent === text && label(id).getClientRects().length > 0;
    document.querySelector('#result').textContent = works('seller', '询价倒计时 28:28') && works('buyer', '询价倒计时 28:28') && works('expired', '询价已截止') ? 'SELLER_RFQ_COUNTDOWN_BROWSER_OK' : 'SELLER_RFQ_COUNTDOWN_BROWSER_FAILED';
    </script>`, 'utf8');
} else {
  test('#272 after rejection: sellers see the same remaining inquiry time as buyers, and the quote stays rejected', () => {
    const [seller, buyer] = replay();
    assert.match(seller, /买方已拒绝成交/);
    for (const html of [seller, buyer]) assert.match(html, />询价倒计时 28:28</);
    for (const side of ['seller', 'buyer']) assert.match(render(side, fixture, rejectedAt + 2), />询价倒计时 28:27</);
  });
  test('active, rejected, expired and cancelled seller quotes all show the same inquiry timer', () => {
    for (const status of [ORDER_STATUS.RFQ_CREATED, ORDER_STATUS.QUOTING]) {
      for (const quoteStatus of [0, 2, 3, 4]) {
        const order = { ...fixture, status, quoteStatus, quoteExpiresAt: quoteStatus === 0 ? rejectedAt + 60 : rejectedAt - 1 };
        assert.match(render('seller', order), />询价倒计时 28:28</);
      }
    }
  });
  test('expiry, once reached, does not reopen or reset the inquiry clock', () => {
    for (const side of ['seller', 'buyer']) {
      assert.match(render(side, fixture, deadline - 1), />询价倒计时 00:01</);
      assert.match(render(side, fixture, deadline), />询价已截止</);
      assert.match(render(side, fixture, deadline + 5), />询价已截止</);
      assert.doesNotMatch(render(side, fixture, deadline + 5), /倒计时|>--</);
    }
  });
  test('an earlier contract expiry still limits the inquiry and missing dates never invent a countdown', () => {
    const shorter = { ...fixture, expiryTimestamp: rejectedAt + 61 };
    for (const side of ['seller', 'buyer']) {
      assert.match(render(side, shorter), />询价倒计时 01:00</);
      assert.match(render(side, { ...fixture, createdAt: 0, expiryTimestamp: 0 }), />询价期限待核实</);
    }
  });
  test('after acceptance only the selected seller sees the appropriate phase timer', () => {
    const accepted = { ...fixture, quoteStatus: 1, status: ORDER_STATUS.WAITING_INITIAL_FEED,
      initialFeedExpiresAt: deadline + 120, sellerConfirmationExpiresAt: 0, initialWindowsRead: true };
    assert.match(render('seller', accepted, deadline + 20, true), />初始喂价倒计时 01分40秒</);
    const confirming = { ...accepted, status: ORDER_STATUS.MATCHED, lastFeedPrice: 30n, sellerConfirmationExpiresAt: deadline + 600 };
    assert.match(render('seller', confirming, deadline + 20, true), />卖方确认倒计时 09分40秒</);
    assert.match(render('seller', confirming, deadline + 600, true), /卖方确认倒计时 00:00 · 已超时/);
    assert.doesNotMatch(render('seller', { ...accepted, quoteStatus: 2 }), /倒计时/);
    for (const status of [ORDER_STATUS.LIVE, ORDER_STATUS.CANCELLED]) {
      assert.doesNotMatch(render('seller', { ...accepted, status }), /倒计时|询价已截止/);
    }
  });
}
