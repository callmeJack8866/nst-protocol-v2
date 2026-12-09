const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const { test } = require('node:test');
const { createRequire } = require('module');
const req = createRequire(path.resolve('frontend/package.json'));
const React = req('react'), ts = req('typescript'), { renderToStaticMarkup } = req('react-dom/server');
const prefix = process.env.QUOTE_SOURCE_PREFIX || '';
const file = path.join(prefix, 'frontend/src/components/QuoteConditionRow.tsx');
const source = fs.readFileSync(file, 'utf8');
const raw = source.replace(/^import .*;$/gm, '');
const js = ts.transpileModule(raw, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const moduleExports = {};
new Function('exports', 'React', 'createElement', 'useEffect', 'useState', js)(moduleExports, React, React.createElement, () => {}, React.useState);
const render = (name, props) => renderToStaticMarkup(React.createElement(moduleExports[name], props));
for (const status of [0, -1, 9, NaN]) test(`unacted/nondecision quote status ${status}: blank decision area`, () => {
  const html = render('QuoteDecisionStatus', { status });
  assert.match(html, /aria-label="报价处理结果"/);
  assert.ok(!html.includes('已接受') && !html.includes('已拒绝') && !html.includes('ph-'));
});
test('seller cancellation and expiration get distinct terminal labels, not a decision attributed to the buyer', () => {
  assert.match(render('QuoteDecisionStatus', { status: 4 }), /quote-cancelled.*卖方已取消报价/);
  assert.match(render('QuoteDecisionStatus', { status: 3 }), /quote-expired.*报价已过期/);
  assert.doesNotMatch(render('QuoteDecisionStatus', { status: 2 }), /卖方已取消报价/);
});
for (const [status, label, icon] of [[1, '已接受 · 已锁定', 'check-circle'], [2, '已拒绝 · 已失效', 'x-circle']]) test(`confirmed status ${status}: exact result and library icon`, () => {
  const html = render('QuoteDecisionStatus', { status });
  assert.ok(html.includes(label) && html.includes(`ph-${icon}`));
});
test('both buyer and seller share identical row frame, metrics and status', () => {
  for (const title of ['卖方A · 报价1', '我的报价 · 报价1']) {
    const html = render('QuoteConditionRow', { title, timestamp: '2026/09/23 16:56:14', status: 0, items: [{ label: '已更改', value: '1项' }], actions: React.createElement('button', null, '查看更改参数') });
    assert.match(html, /class="quote-condition-row"/); assert.ok(!html.includes('待买方处理'));
    assert.ok(html.includes('quote-condition-metrics') && html.includes('quote-condition-actions'));
  }
});
test('selected quote border and single four-column trade panel', () => {
  assert.ok(render('QuoteConditionRow', { title: '报价2', timestamp: '', status: 1, items: [], actions: null }).includes('is-selected'));
  const html = render('QuoteTradeInfo', { seller: '卖方B · 报价2', status: '已接受并锁定', feedStatus: '等待喂价', price: '', currency: 'CNY' });
  for (const label of ['报价状态', '喂价状态', '初始成交价格', '计价币种']) assert.equal(html.split(label).length - 1, 1);
  assert.ok(html.includes('CNY') && !html.includes('0 CNY'));
});
test('page integration preserves gating, details, and conditional trade information', () => {
  const page = fs.readFileSync(path.join(prefix, 'frontend/src/pages/MyOrders.tsx'), 'utf8');
  assert.equal((page.match(/<QuoteConditionRow/g) || []).length, 2);
  assert.ok(page.includes('status={historyStatus ?? Number(quote.status ?? 0)}') && page.includes('<QuoteSellerTerms'));
  assert.match(page, /!buyerInquiryOpen && initialWindow\.stage && \([\s\S]*?<QuoteTradeInfo/);
  assert.ok(page.includes('Number(order.quoteStatus ?? 0) === 1 ? <QuoteTradeInfo'));
  assert.ok(page.includes('busy || openOrderExpired || !quoteLifecycle.canBuyerAct'));
  assert.ok(page.includes('handleConfirmTradeAfterInitialFeed(order)') && page.includes('handleRejectTradeAfterInitialFeed(order)'));
  assert.ok(page.includes('quoteChangeOpen ? (') && page.includes('sellerQuoteDetailsOpen ? ('));
});
test('baseline pending quote incorrectly displays its lifecycle badge/status cells', () => {
  const old = fs.readFileSync('.tmp-deploy/quote-design-20261004/original/MyOrders.root.tsx', 'utf8');
  assert.ok(old.includes('{quoteLifecycle.quoteStatus}') && old.includes("{ label: '报价状态', value: quoteLifecycle.quoteStatus }"));
  console.log('BASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank');
});
