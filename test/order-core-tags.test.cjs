const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const React = require('../frontend/node_modules/react');
const ts = require('../frontend/node_modules/typescript');
const { renderToStaticMarkup } = require('../frontend/node_modules/react-dom/server');

const read = (file) => readFileSync(resolve(process.env.NST_TEST_ROOT || '.', 'frontend/src', file), 'utf8');
const page = read('pages/MyOrders.tsx');
const css = read('components/quoteConditions.css');
const exportsObject = {};
new Function('exports', 'React', ts.transpileModule(read('components/QuoteOrderHeading.tsx'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
}).outputText)(exportsObject, React);

test('buyer inquiry heading renders all four core facts as prominent labels', () => {
  const inquiry = page.slice(page.indexOf(') : isBuyerInquiryOrder ? ('), page.indexOf(') : isPublicSellerQuoteCard ? ('));
  for (const tone of ['tone="buyer"', 'tone="structure"', 'tone={directionTone}', 'tone="status"']) assert.ok(inquiry.includes(tone), tone);
  assert.match(inquiry, /openOrderExpired \? '已过期' : '询价中'/);
  assert.doesNotMatch(inquiry, />｜</);
  const { QuoteOrderHeading, QuoteOrderTag } = exportsObject;
  const labels = [['buyer', '买单'], ['structure', '差价结构'], ['put', '看跌'], ['status', '询价中']];
  const html = renderToStaticMarkup(React.createElement(QuoteOrderHeading, {
    title: 'feifei123（987063）', number: '买单 240 · #B-00240', created: '创建时间', market: '市场',
    tags: labels.map(([tone, label]) => React.createElement(QuoteOrderTag, { tone, key: tone }, label)),
    actions: React.createElement('button', null, '查看订单详情'),
  }));
  assert.match(html, /quote-template-number">买单 240 · #B-00240/);
  for (const [tone, label] of labels) assert.ok(html.includes('quote-core-tag--' + tone + '">' + label));
});

test('seller branches keep status sources and use the same structure and direction labels', () => {
  assert.equal((page.match(/<QuoteOrderTag tone="structure">/g) || []).length, 3);
  assert.equal((page.match(/<QuoteOrderTag tone=\{directionTone\}>/g) || []).length, 3);
  assert.match(page, /shortDirectionLabel === '看涨' \? 'call' : 'put'/);
  assert.match(page, /activeSellerQuoteExpired \? '已过期' : \(Number\(order.quoteStatus \?\? 0\) <= 1 \? '报价中' : sellerQuoteStatusLabel\)/);
  assert.match(page, /<StatusBadge status=\{statusBadgeValue\} customLabel=\{statusBadgeLabel\} \/>/);
});

test('core tags are larger and bold while header actions get a dedicated column', () => {
  assert.match(css, /\.quote-core-tag \{[^}]*font-size: 12px; font-weight: 650/);
  assert.match(css, /\.quote-template-heading \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto/);
  assert.match(css, /@container quote-card \(max-width: 700px\) \{[^}]*\.quote-template-heading \{ grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(css, /\.quote-template-tags \{[^}]*flex-wrap: wrap/);
});
