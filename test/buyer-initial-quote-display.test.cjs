const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { test } = require('node:test'), { createRequire } = require('node:module');
const requireFrontend = createRequire(path.resolve('frontend/package.json'));
const ts = requireFrontend('typescript'), React = requireFrontend('react');
const { renderToStaticMarkup } = requireFrontend('react-dom/server');
const inputRoot = process.env.BUYER_INITIAL_UI_ROOT || '.';
const page = fs.readFileSync(path.join(inputRoot, 'frontend/src/pages/MyOrders.tsx'), 'utf8');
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
const holdingProgressNode = find(n => ts.isConditionalExpression(n) && n.condition.getText(tree) === '!quotingCard && !isBuyerInquiryOrder' && n.whenTrue.getText(tree).includes('<OrderProgressPanel'));
const phaseExpr = find(n => ts.isVariableDeclaration(n) && n.name.getText(tree) === 'phaseLabel').initializer.getText(tree);
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file).exports;
  const m = { exports: {} };
  cache.set(file, m);
  const staged = path.resolve(inputRoot, path.relative(process.cwd(), file));
  new Function('require', 'module', 'exports', compile(fs.readFileSync(fs.existsSync(staged) ? staged : file, 'utf8')))(name => {
    if (name.endsWith('.css')) return {};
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
const { QuoteTradeInfo, QuoteCardDetails, QuoteConditionRow, QuoteCancellationNotice, QuoteRecordsGroup } = load('frontend/src/components/QuoteConditionRow.tsx');
const { inactiveBuyerQuoteStatus, splitBuyerQuoteRecords } = load('frontend/src/utils/buyerHallQuotes.ts');
const { getBuyerQuoteLifecycle } = load('shared/quoteSelectionLifecycle.mts');
const { OrderProgressPanel } = load('frontend/src/components/OrderProgressPanel.tsx');
const { getPreTradeOrderTab } = load('shared/myOrderTabs.mts');
const { InitialTradeWindowNotice } = load('frontend/src/components/InitialTradeWindowNotice.tsx');
const { getInitialTradeWindow, initialWindowTimeoutLabel } = load('frontend/src/utils/initialTradeWindow.ts');
const { formatBeijingDateTime } = load('frontend/src/utils/beijingTime.ts');
const inquiryPeriodNode = tree.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'getBuyerInquiryContractPeriod');
const getBuyerInquiryContractPeriod = inquiryPeriodNode && evalExpr(inquiryPeriodNode.getText(tree), {});
const getDirectionLabel = evalExpr(find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'getDirectionLabel').getText(tree), {});
const deadline = 1795983107;
const buyer = '0x00000000000000000000000000000000000010f4';
const fixture = { orderId: 259, buyer, status: ORDER_STATUS.WAITING_INITIAL_FEED, strikePrice: 0n, lastFeedPrice: 0n, initialFeedExpiresAt: deadline, sellerConfirmationExpiresAt: 0, initialWindowsRead: true };
const seller = '0x123456789abcdef000000000000000000000b036', zero = '0x0000000000000000000000000000000000000000';
const order260 = { ...fixture, orderId: 260, initialFeedExpiresAt: 1795984378, seller, notionalUSDT: 100, matchedAt: 1795983778, expiryTimestamp: 1796582400 };
const returned260 = { ...order260, status: ORDER_STATUS.MATCHED, strikePrice: 36n, lastFeedPrice: 36n, sellerConfirmationExpiresAt: 1795984828 };
// Replay #268's confirmed basics in the pre-trade state shown in the report.
const inquiry268 = { ...fixture, orderId: 268, status: ORDER_STATUS.QUOTING, direction: 0, notionalUSDT: 100,
  createdAt: 1796418614, expiryTimestamp: 1801612800 };
function render({ phase, order = fixture, now = deadline - 120, expanded = true, hasSnapshot = false, count = 0, eligibleForTimeout = false, cachedSelected,
  openOrderExpired = false, buyerQuoteSession = '97:' + buyer, manualRefreshing = false, quotes }) {
  const buyerInquiryOpen = isOpenBuyerQuotePhase(order.status);
  const isBuyerInquiryOrder = getPreTradeOrderTab(order, buyer) === 'inquiry';
  const initialWindow = getInitialTradeWindow(order, now);
  const buyerQuoteRead = getBuyerQuoteRead(phase, hasSnapshot, count);
  const labelScope = { isBuyerInquiryOrder, order, isSellerOrder: false, currentTime: now, initialWindow, initialWindowTimeoutLabel,
    getMyOrderPhaseLabel: evalExpr(find(n => ts.isFunctionDeclaration(n) && n.name?.getText(tree) === 'getMyOrderPhaseLabel').getText(tree), {
      getStatusValue: o => o.status, ORDER_STATUS, isOpenOrderExpired: () => false, toNumber: Number,
    }) };
  const isSameAddress = (a, b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
  const matchedDecl = page.includes('const matchedBuyerQuote =') ? find(n => ts.isVariableDeclaration(n) && n.name.getText(tree) === 'matchedBuyerQuote').initializer.getText(tree) : 'undefined';
  const matchedBuyerQuote = evalExpr(matchedDecl, { acceptedBuyerQuote: cachedSelected, order, isSameAddress });
  const displayQuotes = quotes || (cachedSelected ? [cachedSelected] : []);
  const scope = { ...labelScope, buyerInquiryOpen, buyerInquiryExpanded: expanded, buyerQuoteRead, BuyerQuoteSyncNotice, InitialTradeWindowNotice, QuoteTradeInfo, QuoteCardDetails, OrderProgressPanel, quotingCard: false,
    phaseLabel: isBuyerInquiryOrder ? evalExpr(phaseExpr, labelScope) : '', buyerInquiryStatusLabel: buyerQuoteRead.title, openOrderExpired, getRfqDeadlineText: () => '剩余 10分0秒',
    inquiryCountdownText: buyerInquiryOpen ? (openOrderExpired ? '询价已截止' : '询价倒计时 10:00') : null,
    buyerQuoteSession, buyerQuoteManualPending: manualRefreshing ? { [order.orderId]: true } : {},
    getMyOrderTypeLabel: () => '买单', getContractStructureLabel: () => '期权结构', shortDirectionLabel: '看涨', directionTone: 'call',
    QuoteOrderTag: ({ children }) => React.createElement('span', null, children), QuoteIcon: () => null, acceptedBuyerQuote: cachedSelected,
    initialFeedRules: null, displayQuotes, orderId: order.orderId, setExpandedBuyerInquiryIds() {},
    buyerQuoteRecords: splitBuyerQuoteRecords ? splitBuyerQuoteRecords(displayQuotes, now) : null,
    QuoteCancellationNotice, QuoteRecordsGroup, QuoteConditionRow, inactiveBuyerQuoteStatus, getBuyerQuoteLifecycle,
    expandedQuoteChangeIds: {}, getQuoteKey: (_id, quote) => quote.quoteId, getQuoteChangeRows: () => [],
    getQuoteSummaryItems: (_order, quote) => [{ label: '报价编号', value: `#${quote.quoteId}` }],
    matchedBuyerQuote, isSameAddress, ZERO_ADDRESS: zero, formatShortAddress: a => `${a.slice(0, 6)}...${a.slice(-4)}`,
    getSellerNameText: (_order, quote) => quote.sellerName, getDirectionLabel, toNumber: o => Number(o || 0),
    formatFullDateTime: formatBeijingDateTime, getBuyerInquiryContractPeriod,
    formatFeedPriceWithCurrency: (price, currency) => `${price} ${currency}`, feedQuoteCurrency: 'CNY',
    initialAnchorPrice: Number(order.lastFeedPrice || order.strikePrice), initialPriceSource: '待核验', initialPriceProof: undefined,
    awaitingInitialFeed: order.status === ORDER_STATUS.WAITING_INITIAL_FEED, initialFeedExpired: eligibleForTimeout, busy: false,
    ActionButton: ({ children, disabled }) => React.createElement('button', { disabled }, children),
  };
  if (!isBuyerInquiryOrder) return renderToStaticMarkup(evalExpr(holdingProgressNode.getText(tree), scope));
  return renderToStaticMarkup(React.createElement(React.Fragment, null,
    evalExpr(tagNode.initializer.expression.getText(tree), scope), evalExpr(bodyNode.whenTrue.getText(tree), scope)));
}
const mixed272 = { phase: 'ready', hasSnapshot: true, count: 1, now: 1796773400,
  order: { ...inquiry268, orderId: 272, createdAt: 1796771992, expiryTimestamp: 1804550400 },
  quotes: [
    { quoteId: 174, sellerName: '卖方A', status: 4, createdAt: 1796772512, expiresAt: 1796775592, cancelledAt: 1796772712 },
    { quoteId: 175, sellerName: '卖方A', status: 0, createdAt: 1796773398, expiresAt: 1796775592 },
  ] };
const timeline = html => [...html.matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/g)].map(([, attrs, contents]) => ({
  current: attrs.includes('aria-current="step"'), labels: [...contents.matchAll(/>([^<>]+)<\/div>/g)].map(m => m[1]),
}));

if (process.argv.includes('--cancel-history-baseline')) {
  const html = render(mixed272);
  assert.match(html, /<button[^>]*aria-expanded="true"[^>]*>.*查看已失效报价记录/);
  assert.doesNotMatch(html, /卖方已取消报价|<details/);
  assert.match(html, /#174.*#175/);
  assert.doesNotMatch(render({ ...mixed272, expanded: false }), /#174|#175/);
  console.log('BASELINE #272: the history-labelled button hides both active #175 and seller-cancelled #174.');
} else if (process.argv.includes('--cancel-history-preview')) {
  const index = process.argv.indexOf('--cancel-history-preview');
  const out = process.argv[index + 1];
  const css = fs.readFileSync(process.argv[index + 2] || path.join(inputRoot, 'frontend/src/components/quoteConditions.css'), 'utf8');
  fs.writeFileSync(out, `<!doctype html><meta charset="utf-8"><style>${css}</style><main>${render(mixed272)}</main><output id="result"></output><script>
    const history = document.querySelector('details.quote-history');
    const active = [...document.querySelectorAll('.quote-condition-row')].find(row => row.textContent.includes('#175'));
    const cancelled = history.querySelector('.quote-condition-row');
    const label = document.querySelector('.quote-cancellation-notice');
    const visible = element => Boolean(element && element.getClientRects().length);
    const initial = !history.open && visible(active) && visible(label) && !visible(cancelled);
    history.querySelector('summary').click();
    const opened = history.open && visible(active) && visible(cancelled);
    history.querySelector('summary').click();
    const closed = !history.open && visible(active) && !visible(cancelled) && visible(label);
    document.getElementById('result').textContent = initial && opened && closed ? 'CANCEL_HISTORY_BROWSER_OK' : 'CANCEL_HISTORY_BROWSER_FAILED';
  </script>`, 'utf8');
} else if (process.argv.includes('--baseline-inquiry-summary')) {
  const html = render({ order: inquiry268, phase: 'error', expanded: true });
  assert.match(html, /报价读取失败/);
  assert.doesNotMatch(html, /quote-card-summary|名义本金|合约周期|到期时间/);
  console.log('BASELINE_CONFIRMED: #268 open buyer card omits the order summary when quotes fail');
} else if (process.argv.includes('--baseline-progress')) {
  for (const order of [order260, returned260]) {
    const html = render({ order, phase: 'error', expanded: false, now: 1795984078 });
    assert.match(html, /aria-label="成交信息"/);
    assert.doesNotMatch(html, /aria-label="订单交易进度"/);
  }
  assert.deepEqual(timeline(render({ order: { ...returned260, status: ORDER_STATUS.LIVE }, now: 1795984550 }))[3].labels, ['订单生效', '进行中']);
  console.log('BASELINE_CONFIRMED: buyer #260 gets trade details before LIVE but the five-step timeline only mounts after LIVE');
} else if (process.argv.includes('--baseline-summary')) {
  const html = render({ phase: 'error', order: order260, now: 1795984078, expanded: false });
  assert.match(html, /初始喂价倒计时：05分00秒/);
  assert.doesNotMatch(html, /aria-label="成交信息"|已接受并锁定|标的币种/);
  console.log('BASELINE_CONFIRMED: buyer #260 has a countdown but no trade summary when quote details are unavailable');
} else if (process.argv.includes('--baseline')) {
  const html = render({ phase: 'error' });
  assert.match(html, /报价已接受，待初始喂价/);
  assert.match(html, /报价容量 --\/5 · 报价读取失败/);
  assert.match(html, /当前报价数量待核验/);
  console.log('BASELINE_CONFIRMED: accepted #259 showed feed phase and quote-read failure simultaneously');
} else {
  test('#272: seller-cancelled #174 is visible as a notice; history toggle never contains active #175', () => {
    const html = render({ ...mixed272, expanded: false });
    const [outside, history] = html.split('<details');
    assert.match(outside, /卖方已取消报价.*报价 #174/);
    assert.match(outside, /报价容量 1\/5.*#175/);
    assert.match(outside, /接受报价条件/);
    assert.match(history, /查看已失效报价记录.*#174.*卖方已取消报价/);
    assert.match(history, /取消时间：.*北京时间/);
    assert.doesNotMatch(history, /#175|接受报价条件|拒绝报价条件/);
    const onlyHistory = render({ ...mixed272, count: 0, quotes: [mixed272.quotes[0]] });
    assert.match(onlyHistory, /暂无有效报价/);
    assert.match(onlyHistory, /卖方已取消报价/);
    const stale = render({ ...mixed272, phase: 'error' });
    assert.match(stale, /上次链上记录/);
  });
  test('waiting for the initial feed ignores pending, failed and empty quote snapshots', () => {
    for (const phase of [undefined, 'loading', 'error', 'ready']) {
      const html = render({ phase, hasSnapshot: phase === 'ready' });
      assert.match(html, /报价已接受，待初始喂价/);
      assert.match(html, /初始喂价剩余时间<\/div><div[^>]*>02分00秒/);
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
      assert.doesNotMatch(render({ phase: 'error', order }), /初始喂价(?:倒计时|剩余时间)/);
    }
  });
  test('single-order quote refresh is visible when collapsed, pending per card, and hidden outside open inquiries', () => {
    const props = { phase: 'error', order: inquiry268, expanded: false };
    assert.match(render(props), /<button>单独刷新报价<\/button>/);
    assert.match(render({ ...props, manualRefreshing: true }), /<button disabled="">报价刷新中…<\/button>/);
    assert.doesNotMatch(render({ ...props, openOrderExpired: true }), /单独刷新报价/);
    assert.doesNotMatch(render({ ...props, buyerQuoteSession: '' }), /单独刷新报价/);
    assert.doesNotMatch(render({ ...props, order: order260 }), /单独刷新报价/);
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
    assert.match(html, /卖方确认剩余时间<\/div><div[^>]*>09分59秒/);
    assert.doesNotMatch(html, /报价读取失败|初始喂价(?:倒计时|剩余时间)/);
  });
  test('buyer #260 shows detailed trade information while the quote list is down and collapsed', () => {
    const html = render({ phase: 'error', order: order260, now: 1795984078, expanded: false });
    assert.match(html, /买入看涨 Call/);
    assert.match(html, /名义本金.*100 USDT/);
    assert.match(html, /到期时间.*接受报价时间/);
    assert.match(html, /已选卖方 0x1234\.\.\.b036/);
    assert.match(html, /报价状态.*已接受并锁定.*喂价状态.*等待初始喂价/);
    assert.match(html, /初始成交价格.*--.*标的币种.*CNY/);
    assert.match(html, /初始喂价剩余时间<\/div><div[^>]*>05分00秒.*2026\/11\/30 04:32:58/);
    assert.match(html, /回传后由卖方确认或拒绝，买方无需再次接受报价/);
    assert.match(html, /检查 \/ 授权我的喂价费/);
    assert.equal((html.match(/aria-label="成交信息"/g) || []).length, 1);
    assert.doesNotMatch(html, /报价读取失败|接受该价格成交|拒绝该价格成交|取消交易并按合约退款/);
  });
  test('only a selected quote matching the order seller supplies the attribution', () => {
    const renderQuote = confirmedSeller => render({ phase: 'error', order: order260, expanded: false, now: 1795984078, cachedSelected: { seller: confirmedSeller, sellerName: '卖方B', status: 1 } });
    assert.match(renderQuote(seller), /卖方B · 报价1/);
    assert.doesNotMatch(renderQuote(zero), /卖方B/);
    assert.match(renderQuote(zero), /已选卖方 0x1234\.\.\.b036/);
  });
  test('buyer summary shows returned price and only offers cancellation when the existing timeout gate allows it', () => {
    const order = { ...order260, status: ORDER_STATUS.MATCHED, lastFeedPrice: 36n, strikePrice: 36n, sellerConfirmationExpiresAt: order260.initialFeedExpiresAt + 400 };
    const pending = render({ order, now: order260.initialFeedExpiresAt, phase: 'error' });
    assert.match(pending, /待卖方确认初始价格/);
    assert.match(pending, /初始成交价格.*36\.00.*标的币种.*CNY/);
    assert.doesNotMatch(pending, /暂未回传|授权我的喂价费|取消交易并按合约退款/);
    const timedOut = render({ order, now: order.sellerConfirmationExpiresAt, eligibleForTimeout: true });
    assert.match(timedOut, /卖方确认已超时.*取消交易并按合约退款/);
    assert.doesNotMatch(timedOut, /授权我的喂价费|接受该价格成交|拒绝该价格成交/);
  });
  test('buyer can see all five steps already during feed wait and seller confirmation; only LIVE advances step four', () => {
    for (const [order, now] of [[order260, 1795984078], [returned260, 1795984520]]) {
      const html = render({ order, now, phase: 'error', expanded: false });
      const steps = timeline(html);
      assert.equal((html.match(/aria-label="订单交易进度"/g) || []).length, 1);
      assert.equal(steps.length, 5);
      assert.deepEqual(steps[2], { current: true, labels: ['初始喂价 / 卖方确认', '进行中'] });
      assert.deepEqual(steps[3], { current: false, labels: ['订单生效', '待进行'] });
      assert.match(html, /买方需要做什么/);
      assert.doesNotMatch(html, /合约已生效|>(?:浮动盈亏|净盈亏)</);
    }
    const html = render({ order: { ...returned260, status: ORDER_STATUS.LIVE }, now: 1795984550 });
    const live = timeline(html);
    assert.deepEqual(live[2], { current: false, labels: ['初始喂价 / 卖方确认', '已完成'] });
    assert.deepEqual(live[3], { current: true, labels: ['订单生效', '进行中'] });
    assert.match(html, /合约已生效 \/ 持仓中/);
  });
  test('expired and unverified pretrade windows retain chain-specific guidance without marking the order live', () => {
    const expired = render({ order: returned260, now: returned260.sellerConfirmationExpiresAt, phase: 'error' });
    assert.deepEqual(timeline(expired)[2].labels, ['初始喂价 / 卖方确认', '已超时']);
    assert.deepEqual(timeline(expired)[3].labels, ['订单生效', '待进行']);
    assert.doesNotMatch(expired, /订单已取消/);
    const unverified = render({ order: { ...returned260, sellerConfirmationExpiresAt: undefined, initialWindowsRead: false }, now: 1795984520 });
    assert.match(unverified, /初始价格已回传，等待卖方确认/);
    assert.match(unverified, /正在读取链上期限/);
    assert.match(unverified, /等待已选卖方处理，当前无需提交交易/);
    assert.doesNotMatch(unverified, /链上截止时间：|历史订单/);
    assert.deepEqual(timeline(unverified)[3].labels, ['订单生效', '待进行']);
  });
  test('#268 shows its order summary before any quote data and even with quote details collapsed', () => {
    for (const [phase, expanded] of [['loading', true], ['error', true], ['error', false], ['ready', false]]) {
      const html = render({ order: inquiry268, phase, expanded, hasSnapshot: phase === 'ready' });
      assert.equal((html.match(/class="quote-card-summary"/g) || []).length, 1);
      assert.match(html, /方向<\/span><strong>买入看涨 Call<\/strong>/);
      assert.match(html, /名义本金<\/span><strong>100 USDT<\/strong>/);
      assert.match(html, /合约周期<\/span><strong><span[^>]*>60 天<\/span>/);
      assert.match(html, /到期时间<\/span><strong>2027\/02\/03 08:00:00<\/strong>/);
      assert.ok(html.indexOf('quote-card-summary') < html.indexOf('quote-module-bar'));
      assert.doesNotMatch(html, /接受报价时间|aria-label="成交信息"/);
    }
  });
  test('the period uses Beijing dates, shows an unavailable range as unknown and survives acceptance', () => {
    assert.equal(getBuyerInquiryContractPeriod(inquiry268), '60 天');
    assert.equal(getBuyerInquiryContractPeriod({ ...inquiry268, expiryTimestamp: inquiry268.createdAt + 30 }), '不足 1 天');
    assert.equal(getBuyerInquiryContractPeriod({ expiryTimestamp: inquiry268.expiryTimestamp }), '--');
    assert.equal(getBuyerInquiryContractPeriod({ createdAt: inquiry268.expiryTimestamp, expiryTimestamp: inquiry268.createdAt }), '--');
    const put = render({ order: { ...inquiry268, direction: 1, notionalUSDT: 250 }, phase: 'loading', expanded: false });
    assert.match(put, /买入看跌 Put/);
    assert.match(put, /250 USDT/);
    const html = render({ order: { ...inquiry268, status: ORDER_STATUS.WAITING_INITIAL_FEED, matchedAt: inquiry268.createdAt + 30 }, phase: 'error' });
    assert.match(html, /合约周期<\/span><strong><span[^>]*>60 天<\/span>/);
    assert.match(html, /接受报价时间/);
    assert.equal((html.match(/class="quote-card-summary"/g) || []).length, 1);
  });
}
