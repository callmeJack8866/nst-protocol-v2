const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { createRequire } = require('module');
const req = createRequire(path.resolve('frontend/package.json'));
const React = req('react'), ts = req('typescript'), esbuild = req('esbuild');
const { renderToStaticMarkup } = req('react-dom/server');
const h = React.createElement;
const folder = '.tmp-deploy/quote-progress-20261003';
function load(entry) {
  const output = esbuild.buildSync({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic', external: ['react', 'react/jsx-runtime'] }).outputFiles[0].text;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', output)(req, module, module.exports);
  return module.exports;
}
const { OrderProgressPanel, OrderQuoteGroup } = load('frontend/src/components/OrderProgressPanel.tsx');
const { ActionButton, SectionCard } = load('frontend/src/components/UI.tsx');
const { getBuyerQuoteLifecycle, isActiveQuote } = load('shared/quoteSelectionLifecycle.mts');
const source = fs.readFileSync('frontend/src/pages/MyOrders.tsx', 'utf8');
const ast = ts.createSourceFile('MyOrders.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let quoteExpression;
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(ast).endsWith('].map') && node.getText(ast).startsWith('[\n') && node.getText(ast).includes("title: '已选报价'")) quoteExpression = node.getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);
assert.ok(quoteExpression, 'Actual page quote-group JSX found');
const pair = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'SellerQuotePair').getText(ast);
const raw = `${pair}\nfunction PreviewQuotes(){ return <div className="space-y-3">{${quoteExpression}}</div>; }`;
const js = ts.transpileModule(raw, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const now = 1790535817;
const quotes = [
  { quoteId: 123, status: 1, seller: '0x32EbcC7e4404e4a277AE983F29ECA94BbFFF10F4', premiumRate: 400, marginRate: 1000, createdAt: 1790535772, expiresAt: 1790539271 },
  { quoteId: 122, status: 4, seller: '0x32EbcC7e4404e4a277AE983F29ECA94BbFFF10F4', premiumRate: 500, marginRate: 1000, createdAt: 1790535737, expiresAt: 1790539271 },
];
const order = { orderId: 215, status: 2, strikePrice: 65000, lastFeedPrice: 65000, matchedAt: now, contractStructure: 0, quotes };
const noop = () => {};
const dependencies = {
  React, OrderQuoteGroup, ActionButton, order, displayQuotes: quotes, currentTime: now, acceptedBuyerQuote: quotes[0],
  getBuyerQuoteLifecycle, isActiveQuote, getQuoteKey: (_id, quote) => String(quote.quoteId),
  orderId: 215, expandedQuoteChangeIds: {}, getQuoteChangeRows: () => [],
  initialAnchorPrice: 65000, feedQuoteCurrency: 'CNY',
  getContractStructureLabel: () => '期权结构', getSellerNameText: () => '开放卖方A',
  formatFullDateTime: value => new Date(value * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }),
  getSellerTypeText: () => '开放卖方', setExpandedQuoteChangeIds: noop, handleRejectQuote: noop, handleAcceptQuote: noop,
  busy: false, openOrderExpired: false,
  getQuoteSummaryItems: (_order, quote) => [{ label: '卖方报价开仓费率', value: `${quote.premiumRate / 100}%` }, { label: '卖方初始保证金率', value: '10.00%' }, { label: '已更改', value: quote.quoteId === 123 ? '1项' : '0项' }],
  formatFeedPriceWithCurrency: (value, currency) => `${value.toLocaleString()} ${currency}`,
};
const PreviewQuotes = new Function(...Object.keys(dependencies), `${js};return PreviewQuotes;`)(...Object.values(dependencies));
const quoteHtml = renderToStaticMarkup(h(PreviewQuotes));
assert.ok(quoteHtml.includes('已取消') && !quoteHtml.includes('暂时锁定'));
assert.ok(!quoteHtml.includes('接受报价') && !quoteHtml.includes('拒绝报价'));
assert.ok(quoteHtml.includes('<details') && quoteHtml.includes('历史报价（1）'));
const buyer = renderToStaticMarkup(h(OrderProgressPanel, { order, side: 'buyer', now, initialFeedDeadlineSeconds: 600 }));
const seller = renderToStaticMarkup(h(OrderProgressPanel, { order, side: 'seller', now, initialFeedDeadlineSeconds: 600 }));
assert.ok(buyer.includes('等待已选卖方处理') && seller.includes('在下方确认成交或拒绝'));
assert.ok(buyer.includes('不设独立确认倒计时') && !buyer.includes('分00秒'));
const waiting = renderToStaticMarkup(h(OrderProgressPanel, { order: { ...order, status: 3, strikePrice: 0 }, side: 'buyer', now: now + 30, initialFeedDeadlineSeconds: 600 }));
assert.ok(waiting.includes('09分30秒'));
const css = fs.readdirSync(`${folder}/stage/frontend/dist/assets`).find(name => name.endsWith('.css'));
const shell = body => `<!DOCTYPE html><html class="dark" lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NST 订单流程组件验证</title><style>${fs.readFileSync(`${folder}/stage/frontend/dist/assets/${css}`, 'utf8')}</style></head><body style="background:#070b11;color:#e6edf3">${body}</body></html>`;
const sidebarSource = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'HoldingPortfolioSummary').getText(ast);
const sidebarJs = ts.transpileModule(sidebarSource, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const sidebarDeps = {
  React, SectionCard, ActionButton, Link: ({ children, to, ...props }) => h('a', { href: to, ...props }, children),
  NstSelect: ({ options }) => h('select', { className: 'rounded-lg border border-border bg-card p-2 text-xs' }, options.map(o => h('option', { key: o.value }, o.label))),
  getOrderSide: () => 'buyer', calculatePnL: () => ({ floating: 0, net: -5.1, verified: true }), getSettlementCurrencyLabel: () => 'USDT',
  getHoldingState: () => ({ label: '正常', tone: 'text-emerald-300', category: 'normal' }), getDirectionLabel: () => '看涨 Call', getContractStructureLabel: () => '期权结构',
};
const Sidebar = new Function(...Object.keys(sidebarDeps), sidebarJs + ';return HoldingPortfolioSummary;')(...Object.values(sidebarDeps));
const sidebar = h(Sidebar, { orders: [{ ...order, orderId: 216, underlyingName: '贵州茅台', underlyingCode: '600519' }], feeRecordsByOrder: {}, selectedOrderId: 216, holdingFilter: 'all', compact: false, onFilterChange: noop, onSelectOrder: noop, onToggleCompact: noop });
const content = h('main', { className: 'mx-auto max-w-7xl space-y-4 p-4' },
  h('h1', { className: 'rounded-xl border border-border p-4 text-xl font-semibold' }, '我的订单 → 全部'),
  h('p', { className: 'text-xs text-muted-foreground' }, '组件验证：复现截图的待卖方确认阶段；#215 当前链上已取消，此处不是当前链上状态。'),
  h('div', { className: 'grid items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]' }, h('aside', null, sidebar),
    h('article', { className: 'min-w-0 space-y-4 rounded-xl border border-primary/40 bg-card p-4' },
      h('div', { className: 'flex items-start justify-between gap-4' }, h('div', null, h('h2', { className: 'font-semibold' }, '贵州茅台（600519）'), h('p', { className: 'mt-1 text-xs text-muted-foreground' }, '买单 215 · #B-00215 · 期权结构 · 看涨 Call')), h(ActionButton, { size: 'sm' }, '查看订单详情')),
      h(OrderProgressPanel, { order, side: 'buyer', now, initialFeedDeadlineSeconds: 600 }), h(PreviewQuotes))));
fs.writeFileSync(`${folder}/preview.html`, shell(renderToStaticMarkup(content)));
fs.writeFileSync(`${folder}/seller-preview.html`, shell(`<main class="mx-auto max-w-4xl space-y-4 p-6"><h1 class="text-xl font-semibold">卖方视角：初始喂价与价格确认</h1>${seller}<h2>等待初始 Feed</h2>${waiting}</main>`));
console.log('ACTUAL_PAGE_JSX_RENDER_OK: cancelled quote 122; selected quote 123; history collapsed; accept/reject hidden; buyer/seller next action; feed countdown 09:30; no confirmation timer.');
