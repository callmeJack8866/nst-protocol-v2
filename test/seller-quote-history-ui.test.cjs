const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { test } = require('node:test'), { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json'));
const ts = req('typescript'), React = req('react'), { renderToStaticMarkup } = req('react-dom/server');
const sourceRoot = process.env.SELLER_QUOTE_HISTORY_UI_ROOT || '.';
const read = file => fs.readFileSync(path.join(sourceRoot, file), 'utf8');
const { selectLatestSellerQuote, getEarlierSellerQuotes } = require(path.resolve(sourceRoot, 'shared/sellerQuoteHistory.mts'));
const { inactiveBuyerQuoteStatus } = require(path.resolve('frontend/src/utils/buyerHallQuotes.ts'));
const { formatBeijingDateTime } = require(path.resolve('frontend/src/utils/beijingTime.ts'));
const compile = text => ts.transpileModule(text, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const makeTree = (file, kind) => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, kind);
const hook = makeTree('frontend/src/hooks/useContracts.ts', ts.ScriptKind.TS);
const page = makeTree('frontend/src/pages/MyOrders.tsx', ts.ScriptKind.TSX);
function find(tree, predicate) {
  let found;
  function visit(node) { if (predicate(node)) found = node; if (!found) ts.forEachChild(node, visit); }
  visit(tree);
  return found;
}
function evaluate(text, scope) {
  return new Function('require', 'exports', ...Object.keys(scope), compile(text))(req, {}, ...Object.values(scope));
}
function loadFn(name, scope = {}) {
  const decl = find(page, n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  return decl && evaluate(`${decl.getText(page)}; return ${name};`, scope);
}

const proof = require(path.resolve('.tmp-deploy/buyer-quote-cancel-history-272-20261209/verification.json')).chainEvidence;
const seller = '0x00000000000000000000000000000000000010f4', other = '0x000000000000000000000000000000000000b036';
// Match the audited quote ids, times and terminal states; different quote terms exercise rendering each snapshot independently.
const records = proof.records.map(quote => ({ ...quote, seller, premiumRate: quote.quoteId === 174 ? 500 : 599,
  marginRate: quote.quoteId === 174 ? 1100 : 1000, overnightRateBp: 0, profitShareRate: 0 }));
const testQuotes = [...records, { ...records[0], seller: other, quoteId: 176, premiumRate: 399 }];
const field = (row, key, index) => row[key] ?? row[index];
const adapterNode = find(hook, n => ts.isVariableDeclaration(n) && n.name.getText(hook) === 'readQuotedOrder');
async function snapshot(quotes = testQuotes, account = seller) {
  const calls = [];
  const adapt = evaluate(`return (${adapterNode.initializer.getText(hook)});`, {
    sellerAddress: account.toLowerCase(), readOptionsCore: {}, selectLatestSellerQuote, getEarlierSellerQuotes,
    readQuotesSafely: async (_core, id) => { calls.push(['getQuotes', id]); return quotes; },
    readQuoteMeta: async (_core, id) => { calls.push(['getQuoteMeta', id]); return { buyerProcessedAt: 1796773883 }; },
    readOrderWithAssetCategory: async (_core, id) => { calls.push(['getOrder', id]); return { orderId: id, buyer: other, status: 0, createdAt: 1796771992 }; },
    normalizeLegacyBuyerRfq: order => order, readResultField: field,
    readResultNumber: (...args) => Number(field(...args) ?? 0), readResultBigInt: (...args) => BigInt(field(...args) ?? 0),
    readResultAddress: (...args) => String(field(...args) ?? ''), readResultText: (...args) => String(field(...args) ?? ''),
  });
  return { order: await adapt(272), calls };
}

const formatPercentFromBp = loadFn('formatPercentFromBp');
const isSameAddress = loadFn('isSameAddress');
const SellerQuoteHistory = loadFn('SellerQuoteHistory', { isSameAddress, formatPercentFromBp, inactiveBuyerQuoteStatus,
  getSettlementCurrencyLabel: () => 'USDT', formatFullDateTime: formatBeijingDateTime });
const heading = find(page, n => ts.isJsxElement(n) && n.openingElement.tagName.getText(page) === 'button'
  && n.openingElement.getText(page).includes('aria-expanded={sellerQuoteExpanded}'));
const historyTag = find(page, n => ts.isJsxExpression(n) && n.expression?.getText(page).startsWith('isConnected && chainId === targetChain.chainId && <SellerQuoteHistory'));
const htmlOf = (node, scope) => renderToStaticMarkup(evaluate(`return (${node.getText(page)});`, scope));
function render(order, { account = seller, chainId = 97, isConnected = true, sellerQuoteExpanded = true } = {}) {
  const headingHtml = htmlOf(heading, { order, sellerQuoteExpanded, activeSellerQuoteExpired: false, setExpandedSellerQuoteIds: () => assert.fail('no seller action on render'),
    orderId: 272, formatFullDateTime: formatBeijingDateTime, QuoteIcon: () => null });
  const history = historyTag && htmlOf(historyTag.expression, { SellerQuoteHistory, order, account, chainId, isConnected, targetChain: { chainId: 97 }, quoteCardKey: `${chainId}:${account}:272`, currentTime: proof.blockTime });
  return { heading: headingHtml, history: history || '' };
}

if (process.argv.includes('--baseline')) {
  void (async () => {
    const { order, calls } = await snapshot();
    assert.equal(order.quoteId, 175);
    assert.equal(order.quoteStatus, 2);
    assert.equal(order.sellerQuoteHistory, undefined);
    assert.equal(render(order).history, '');
    assert.deepEqual(calls, [['getQuotes', 272], ['getQuoteMeta', 175], ['getOrder', 272]]);
    console.log('BASELINE #272: getQuotes includes #174 and #175, only #175 survives in the seller card.');
  })().catch(error => { console.error(error); process.exitCode = 1; });
} else if (process.argv.includes('--preview')) {
  void (async () => {
    const option = process.argv.indexOf('--preview');
    const css = fs.readFileSync(process.argv[option + 2], 'utf8');
    const { order } = await snapshot();
    const html = render(order);
    fs.writeFileSync(process.argv[option + 1], `<!doctype html><meta charset="utf-8"><style>${css}</style><main class="quote-order-card">${html.heading}${html.history}</main><output id="result"></output><script>
      const group = document.querySelector('details.seller-quote-history');
      const header = document.querySelector('.quote-own-heading');
      const prior = group?.querySelector('article');
      const visible = el => Boolean(el?.getClientRects().length);
      const closed = group && !group.open && !visible(prior) && visible(header) && header.textContent.includes('#175');
      group?.querySelector('summary').click();
      const opened = group?.open && visible(prior) && visible(header) && prior.textContent.includes('#174') && prior.textContent.includes('我方已取消报价');
      group?.querySelector('summary').click();
      const again = group && !group.open && !visible(prior) && visible(header);
      document.querySelector('#result').textContent = closed && opened && again ? 'SELLER_QUOTE_HISTORY_BROWSER_OK' : 'SELLER_QUOTE_HISTORY_BROWSER_FAILED';
    </script>`, 'utf8');
  })().catch(error => { console.error(error); process.exitCode = 1; });
} else {
  test('#272 seller adapter retains both quotes, leaves #175 as the exact latest quote, and does not add any RPC reads', async () => {
    const { order, calls } = await snapshot();
    assert.equal(order.quoteId, 175);
    assert.equal(order.quoteStatus, 2);
    assert.equal(order.premiumRate, 599);
    assert.deepEqual(order.sellerQuoteHistory.map(quote => [quote.quoteId, quote.status, quote.premiumRate, quote.marginRate]), [[174, 4, 500, 1100]]);
    assert.deepEqual(calls, [['getQuotes', 272], ['getQuoteMeta', 175], ['getOrder', 272]]);
  });

  test('seller card keeps #175 rejected separate from the read-only #174 cancellation and its original terms', async () => {
    const { order } = await snapshot();
    const { heading, history } = render(order, { sellerQuoteExpanded: false });
    assert.match(heading, /#175[\s\S]*买方已拒绝报价/);
    assert.match(history, /<details class="quote-history seller-quote-history">[\s\S]*查看我方报价历史[\s\S]*（1）/);
    assert.match(history, /#174[\s\S]*我方已取消报价[\s\S]*2026\/12\/09 07:28:32[\s\S]*5\.00%[\s\S]*11\.00%/);
    assert.doesNotMatch(history, /#175|#176|<button|<a\s|重新报价/);
  });

  test('wallet or chain changes and other orders never carry over a visible history', async () => {
    const { order } = await snapshot();
    for (const config of [{ account: other }, { account: null }, { chainId: 56 }, { isConnected: false }]) {
      assert.equal(render(order, config).history, '');
    }
    const [record] = order.sellerQuoteHistory;
    assert.equal(render({ ...order, sellerQuoteHistory: [{ ...record, orderId: 271 }, { ...record, seller: other }] }).history, '');
  });

  test('no duplicate/empty history for one quote; additional historical statuses remain distinct', async () => {
    const first = await snapshot([records[1]]);
    assert.equal(render(first.order).history, '');
    const { order } = await snapshot([...testQuotes, { ...records[0], quoteId: 172, status: 2 }, { ...records[0], quoteId: 171, status: 0 }]);
    const { history } = render(order);
    assert.match(history, /（3）[\s\S]*#174[\s\S]*我方已取消报价[\s\S]*#172[\s\S]*买方已拒绝报价[\s\S]*#171[\s\S]*报价已过期/);
  });
}
