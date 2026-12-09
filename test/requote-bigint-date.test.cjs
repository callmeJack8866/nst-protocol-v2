const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { test } = require('node:test'), { createRequire } = require('node:module'), { pathToFileURL } = require('node:url');
const req = createRequire(path.resolve('frontend/package.json')), ts = req('typescript');
const { BEIJING_TIME_ZONE } = require(path.resolve('frontend/src/utils/beijingTime.ts'));
const { ORDER_STATUS } = require(path.resolve('frontend/src/constants/orderStatus.ts'));
const { getMarketListingExpiresAt, isMarketListingExpired } = require(path.resolve('frontend/src/utils/marketLifecycle.ts'));
const { canRequoteSellerQuote } = require(path.resolve('shared/sellerQuoteLifecycle.mts'));
const proof = require(path.resolve('.tmp-deploy/seller-rfq-countdown-272-20261209/verification.json')).chainEvidence;
const sourceRoot = process.env.REQUOTE_BIGINT_UI_ROOT || '.';
const useFile = name => {
  const staged = path.resolve(sourceRoot, name);
  return fs.existsSync(staged) ? staged : path.resolve(name);
};
const quoteFile = useFile('frontend/src/pages/SubmitQuotePage.tsx');
const myOrdersFile = useFile('frontend/src/pages/MyOrders.tsx');
const tree = file => ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function find(tree, predicate) {
  let found;
  function visit(node) { if (predicate(node)) found = node; if (!found) ts.forEachChild(node, visit); }
  visit(tree);
  assert.ok(found);
  return found;
}
function run(source, scope) {
  return new Function(...Object.keys(scope), ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText)(...Object.values(scope));
}
const page = tree(quoteFile), myOrders = tree(myOrdersFile);
const formatDateDecl = find(page, n => ts.isVariableDeclaration(n) && n.name.getText(page) === 'formatDate');
const formatDate = run(`return (${formatDateDecl.initializer.getText(page)});`, { BEIJING_TIME_ZONE });
const openDecl = find(myOrders, n => ts.isVariableDeclaration(n) && n.name.getText(myOrders) === 'openRequote');
const quote = { orderId: 272, quoteId: 175, status: proof.orderStatus, quoteStatus: proof.quoteStatus, quoteExpiresAt: proof.quoteExpiry,
  createdAt: proof.createdAt, expiryTimestamp: proof.contractExpiry, premiumRate: 599, marginRate: 1000,
  sellerAdditionalMarginRate: 300, sellerMarginCallDeadline: 43200, sellerMaintenanceMarginRate: 500, sellerLiquidationMarginRate: 100 };
function getNavigation(now) {
  let navigation = null, warning = '';
  const scope = { ORDER_STATUS, getMarketListingExpiresAt, isMarketListingExpired, currentTime: now, canRequoteSellerQuote,
    navigate: (pathname, options) => { navigation = { pathname, ...options }; }, showToast: (_, text) => { warning = text; } };
  for (const name of ['getStatusValue', 'getRfqDeadline', 'isOpenOrderExpired', 'isSellerQuoteExpired', 'quoteRateInputFromBp']) {
    const fn = find(myOrders, n => ts.isFunctionDeclaration(n) && n.name?.text === name);
    scope[name] = run(`return (${fn.getText(myOrders)});`, scope);
  }
  run(`return (${openDecl.initializer.getText(myOrders)});`, scope)(quote);
  return { navigation, warning };
}

async function browserFixture(htmlFile, cssFile) {
  const esbuild = req('esbuild');
  const script = path.join(path.dirname(htmlFile), 'requote-browser.js');
  const nav = getNavigation(proof.buyerRejectedAt + 1).navigation;
  const quoteSource = JSON.stringify(quoteFile.replaceAll('\\', '/'));
  await esbuild.build({
    bundle: true, outfile: script, format: 'iife', platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' }, nodePaths: [path.resolve('frontend/node_modules')],
    plugins: [{ name: 'mock-wallet-in-requote-fixture', setup(build) {
      build.onResolve({ filter: /^\.\.\/hooks(?:\/useAlertDraft)?$/ }, ({ path: specifier, importer }) =>
        importer.endsWith('SubmitQuotePage.tsx') ? { path: specifier, namespace: 'quote-fixture' } : undefined);
      build.onLoad({ filter: /.*/, namespace: 'quote-fixture' }, ({ path: specifier }) => ({ contents: specifier.endsWith('/useAlertDraft')
        ? 'export const useAlertDraft = () => () => {};' : 'export const useOptions = () => window.requoteFixture.options; export const useWallet = () => window.requoteFixture.wallet;' }));
    } }],
    stdin: { resolveDir: path.resolve('frontend'), sourcefile: 'requote-browser-entry.jsx', loader: 'jsx', contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
      import SubmitQuotePage from ${quoteSource};
      const nav = ${JSON.stringify(nav)};
      const expired = location.hash === '#expired';
      const result = document.querySelector('#result');
      const audit = { readIds: [], writes: 0 };
      const fail = text => { if (!result.textContent) result.textContent = 'REQUOTE_BROWSER_FAILED: ' + String(text); };
      window.addEventListener('error', event => fail(event.message));
      const order = { orderId: 272n, buyer: '0x000000000000000000000000000000000000b036', status: 0n, underlyingName: '海天瑞声', underlyingCode: '688787',
        market: '上交所', country: '中国大陆', refPrice: '111.52', contractStructure: 0n, direction: 0n, sellerType: 0n,
        createdAt: ${proof.createdAt}n, expiryTimestamp: ${proof.contractExpiry}n, notionalUSDT: 100000000000000000000n,
        maxPremiumRate: 599n, minMarginRate: 1000n, sellerAdditionalMarginRate: 300n, sellerMarginCallDeadline: 43200n,
        sellerMaintenanceMarginRate: 500n, sellerLiquidationMarginRate: 100n, exerciseDelay: 1n };
      const write = () => { audit.writes++; throw Error('fixture never signs or submits'); };
      window.requoteFixture = { wallet: { account: '0x00000000000000000000000000000000000010f4', isConnected: true, chainId: 97 }, options: {
        getOrder: async id => { audit.readIds.push(id); return order; },
        getQuotesForOrder: async () => [{ quoteId: 174n, status: 4n }, { quoteId: 175n, status: 2n }],
        submitQuote: write, createSellerOrder: write, acceptQuote: write, loading: false, error: '',
      } };
      Date.now = () => (expired ? ${proof.inquiryDeadline} : ${proof.buyerRejectedAt + 1}) * 1000;
      function OrderFixture() {
        const navigate = useNavigate();
        return <button id="requote" onClick={() => navigate(nav.pathname, { state: nav.state })}>按原条件新报价</button>;
      }
      createRoot(document.querySelector('#root'), { onUncaughtError: error => fail(error.message) }).render(
        <MemoryRouter initialEntries={expired ? [{ pathname: nav.pathname, state: nav.state }] : ['/orders']}>
          <Routes><Route path="/orders" element={<OrderFixture />} /><Route path="/quote/:orderId" element={<SubmitQuotePage />} /></Routes>
        </MemoryRouter>
      );
      const findButton = title => [...document.querySelectorAll('#root button')].find(element => element.textContent.trim() === title);
      function until(predicate) {
        return new Promise((resolve, reject) => {
          const check = () => { const value = predicate(); if (value) { observer.disconnect(); clearTimeout(timeout); resolve(value); } };
          const observer = new MutationObserver(check);
          const timeout = setTimeout(() => { observer.disconnect(); reject(Error('UI evidence missing')); }, 2200);
          observer.observe(document.querySelector('#root'), { subtree: true, childList: true, attributes: true, characterData: true });
          check();
        });
      }
      (async () => {
        if (!expired) (await until(() => document.querySelector('#requote'))).click();
        const submit = await until(() => findButton('提交报价'));
        const period = [...document.querySelectorAll('#root button')].find(button => /合约参数/.test(button.textContent));
        period.click();
        await until(() => /2027\\/3\\/9/.test(document.querySelector('#root').textContent));
        if (audit.readIds.join(',') !== '272' || !document.querySelector('#root').textContent.includes('100 USDT') || ![...document.querySelectorAll('#root input')].some(input => input.value === '5.99')) throw Error('BigInt order fields or quote prefill were lost');
        if (expired) {
          if (!submit.disabled || !document.querySelector('#root').textContent.includes('该买方询价已过期，不可继续报价。')) throw Error('expiry did not keep submission disabled');
          submit.click();
          if (document.querySelector('[role="dialog"]')) throw Error('expired quote opened confirmation');
        } else {
          if (submit.disabled) throw Error('valid quote unexpectedly disabled');
          submit.click();
          const dialog = await until(() => document.querySelector('[role="dialog"][aria-label="确认提交报价"]'));
          if (!/5\\.99%/.test(dialog.textContent) || !/10\\.00%/.test(dialog.textContent)) throw Error('prefilled terms missing from confirmation');
        }
        if (audit.writes !== 0 || result.textContent.startsWith('REQUOTE_BROWSER_FAILED')) throw Error('unexpected write or unhandled exception');
        result.textContent = expired ? 'REQUOTE_EXPIRED_BROWSER_OK' : 'REQUOTE_BIGINT_BROWSER_OK';
      })().catch(error => fail(error.message));
    ` },
  });
  fs.writeFileSync(htmlFile, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(cssFile).href}"><div id="root"></div><output id="result"></output><script defer src="${path.basename(script)}"></script>`, 'utf8');
}

if (process.argv.includes('--baseline')) {
  assert.throws(() => formatDate(BigInt(proof.contractExpiry)), { name: 'TypeError', message: /Cannot mix BigInt and other types/ });
  console.log('BASELINE #272: formatDate(1804550400n) throws TypeError: Cannot mix BigInt and other types, use explicit conversions');
} else if (process.argv.includes('--preview')) {
  const at = process.argv.indexOf('--preview');
  void browserFixture(process.argv[at + 1], process.argv[at + 2]).catch(error => { console.error(error); process.exitCode = 1; });
} else {
  test('#272 accepts the chain uint256 date without changing or rounding the underlying data', () => {
    for (const input of [BigInt(proof.contractExpiry), proof.contractExpiry, String(proof.contractExpiry)]) assert.equal(formatDate(input), '2027/3/9');
    const beforeBeijingMidnight = Date.UTC(2027, 2, 8, 15, 59, 59) / 1000;
    assert.equal(formatDate(beforeBeijingMidnight), '2027/3/8');
    assert.equal(formatDate(BigInt(beforeBeijingMidnight + 1)), '2027/3/9');
  });
  test('invalid, missing and out-of-range dates use a placeholder instead of breaking the form', () => {
    for (const input of [undefined, null, 0n, -1n, 'not a date', NaN, Infinity, 8_640_000_000_001n, 2n ** 255n]) assert.equal(formatDate(input), '--');
  });
  test('My Orders still passes exact earlier terms and stops routing at the inquiry expiry', () => {
    const { navigation } = getNavigation(proof.buyerRejectedAt + 1);
    assert.equal(navigation.pathname, '/quote/272');
    assert.equal(navigation.state.requote.premiumRate, '5.99');
    assert.equal(navigation.state.requote.marginRate, '10.00');
    const expired = getNavigation(proof.inquiryDeadline);
    assert.equal(expired.navigation, null);
    assert.match(expired.warning, /已过期/);
  });
}
