const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const { test } = require('node:test'), { createRequire } = require('module');
const req = createRequire(path.resolve('frontend/package.json'));
const React = req('react'), ts = req('typescript'), { renderToStaticMarkup } = req('react-dom/server');
const prefix = process.env.QUOTE_SOURCE_PREFIX || '';
const source = fs.readFileSync(path.join(prefix, 'frontend/src/components/QuoteConditionRow.tsx'), 'utf8');
const js = ts.transpileModule(source.replace(/^import .*;$/gm, ''), { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const components = {};
new Function('exports', 'React', 'createElement', 'useEffect', 'useState', js)(components, React, React.createElement, () => {}, React.useState);
const items = ['方向', '名义本金', '报价时间', '到期时间'].map(label => ({ label, value: '实际订单字段' }));
const render = (name, props) => renderToStaticMarkup(React.createElement(components[name], props));
for (const expanded of [true, false]) test(`master expanded=${expanded}: four-field summary persists; details visibility follows flag`, () => {
  const html = render('QuoteCardDetails', { expanded, items, children: React.createElement('button', null, '接受这个价格成交') });
  for (const item of items) assert.ok(html.includes(item.label));
  assert.equal(html.includes('class="quote-card-expanded" hidden=""'), !expanded);
  assert.ok(html.includes('接受这个价格成交')); // mounted but hidden to retain inner state; browser checks actual visibility
});
for (const expanded of [true, false]) test(`master toggle expanded=${expanded}: label, accessibility, one callback and no bubbling`, () => {
  let calls = 0, stops = 0;
  const button = components.QuoteCardToggle({ expanded, onToggle: () => calls++ });
  assert.equal(button.props['aria-expanded'], expanded);
  assert.equal(button.props['aria-label'], expanded ? '收起报价模块' : '展开报价模块');
  button.props.onClick({ stopPropagation: () => stops++ });
  assert.equal(calls, 1); assert.equal(stops, 1);
});
test('seller trade information owns its collapse button and price-decision controls', () => {
  const html = render('QuoteTradeInfo', { seller: '我的报价', status: '已接受并锁定', feedStatus: '待我方确认', price: '6.8 CNY', currency: 'CNY', collapsible: true, children: React.createElement('button', null, '接受这个价格成交') });
  assert.ok(html.includes('aria-label="收起成交信息"') && html.includes('aria-expanded="true"'));
  assert.ok(html.includes('quote-trade-content') && html.includes('quote-trade-actions'));
  assert.ok(html.includes('6.80') && html.includes('CNY') && !html.includes('6.8 CNY') && html.includes('接受这个价格成交'));
  assert.equal((html.match(/aria-label="成交信息"/g) || []).length, 1);
});
test('buyer trade panel keeps existing non-collapsible behavior', () => {
  const html = render('QuoteTradeInfo', { seller: '卖方A', status: '已接受', feedStatus: '等待喂价', price: '', currency: 'CNY' });
  assert.ok(!html.includes('收起成交信息') && !html.includes(' hidden=""'));
});
test('real page wiring covers submitted and public seller quote cards with account/chain scoped state', () => {
  const page = fs.readFileSync(path.join(prefix, 'frontend/src/pages/MyOrders.tsx'), 'utf8');
  assert.equal((page.match(/<QuoteCardDetails expanded=\{quoteCardExpanded\} items=\{quoteSummaryItems\}>/g) || []).length, 2);
  assert.equal((page.match(/<QuoteCardToggle/g) || []).length, 2);
  assert.ok(page.includes("${chainId || TARGET_CHAIN_ID}:${(account || '').toLowerCase()}:${orderId}"));
  assert.ok(page.includes('!quotingCard && !isBuyerInquiryOrder ? <OrderProgressPanel'));
  assert.ok(page.includes('QuoteTradeInfo collapsible'));
  assert.ok(page.includes('disabled={busy || !sellerQuoteLifecycle.sellerDecisionReady}'));
});
test('baseline lacked master collapse and always rendered six summary tiles', () => {
  const baseline = fs.readFileSync('.tmp-deploy/quote-collapse-20261004/original/MyOrders.root.tsx', 'utf8');
  assert.ok(!baseline.includes('collapsedQuoteCardIds') && !baseline.includes('QuoteCardDetails'));
  assert.ok(baseline.includes("{ label: '当前阶段', value: activeSellerQuoteExpired") && baseline.includes("{ label: '报价有效期', value: order.quoteExpiresAt"));
  console.log('BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields');
});
