const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const React = require('../frontend/node_modules/react');
const ts = require('../frontend/node_modules/typescript');
const { renderToStaticMarkup } = require('../frontend/node_modules/react-dom/server');
const root = process.env.NST_TEST_ROOT || '.';
const read = file => readFileSync(path.resolve(root, file), 'utf8');
const transpile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText;
function compile(source, vars = {}) {
  return new Function(...Object.keys(vars), transpile(source))(...Object.values(vars));
}
function ast(file) { return ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); }
function find(tree, predicate) {
  let found;
  function visit(n) { if (predicate(n)) found = n; ts.forEachChild(n, visit); }
  visit(tree); return found;
}
function variable(tree, name) {
  const n = find(tree, n => ts.isVariableDeclaration(n) && n.name.getText(tree) === name);
  assert.ok(n, name); return n.initializer.getText(tree);
}

for (const name of ['CreateBuyerRFQ', 'CreateSellerOrder']) {
  const file = 'frontend/src/pages/' + name + '.tsx';
  const tree = ast(file), text = read(file);
  test(name + ' defaults to separate agreement, never a true adjustment flag', () => {
    const initial = find(tree, n => ts.isVariableDeclaration(n) && n.name.getText(tree) === '[dividendNoAdjustmentConfirmed, setDividendNoAdjustmentConfirmed]');
    assert.ok(initial);
    assert.equal(initial.initializer.getText(tree), 'useState(true)');
    assert.match(text, /<DividendNoAdjustmentConsent checked=\{dividendNoAdjustmentConfirmed\} onChange=\{setDividendNoAdjustmentConfirmed\}/);
    assert.doesNotMatch(text, /setField\('dividendAdjustment'/);
    assert.doesNotMatch(text, /Boolean\(source.dividendAdjustment\)/);
    assert.doesNotMatch(text, /分红调整（选填）/);
  });
  for (const agreed of [false, true]) {
    test(name + ' stock validation for agreement=' + agreed, () => {
      const form = new Proxy({ endDate: '2099-01-01', notionalUSDT: '100', settlementCurrency: 'USDT', sellerType: 'open' }, { get: (o, k) => o[k] ?? '0' });
      const validate = compile('return ' + variable(tree, 'validate'), {
        form, isStockAsset: true, dividendNoAdjustmentConfirmed: agreed, validatePublicationDraft: () => '',
        getPublicationReferencePriceError: () => '', getPublicationNotionalError: () => '', getPublicationExpiryError: () => '', publicationExpiryTimestamp: () => 1,
        setFieldErrors() {}, setExpanded() {}, dateRangeError: '', SETTLEMENT_CURRENCIES: ['USDT'],
        getSettlementCurrencyError: () => '', validateMarginFieldErrors: () => ({}), getFirstMarginValidationError: () => '',
        validateFieldErrors: () => ({}), getAssetRequiredError: () => '', validateSellerOrderDraft: () => '',
      });
      assert.equal(Boolean(validate()), !agreed);
    });
  }
  test(name + ' both pre-confirmation and final submit block unchecked agreement before side effects', async () => {
    let opened = false, submitted = 0, error = '';
    const validate = () => '请勾选“分红不调整（确认同意）”后继续。';
    const vars = {
      validate, setSubmitError: value => { error = value; }, setPublishConfirmOpen: value => { opened = value; },
      validateAssetRequiredFields: () => true, setExpanded() {}, setOpenSections() {}, getValidationSectionKey: () => '4',
      submitLock: { current: false }, createBuyerRFQ: () => submitted++, createSellerOrder: () => submitted++,
    };
    compile('return ' + variable(tree, 'requestPublishConfirmation'), vars)();
    assert.equal(opened, false);
    opened = true;
    await compile('return ' + variable(tree, 'handleSubmit'), vars)();
    assert.equal(opened, false);
    assert.equal(submitted, 0);
    assert.match(error, /分红不调整/);
  });
  test(name + ' submission explicitly sends no-adjustment despite old draft data', () => {
    const fn = variable(tree, 'handleSubmit');
    if (name === 'CreateBuyerRFQ') assert.match(fn, /dividendAdjustment: false/);
    else assert.match(fn, /form: \{ \.\.\.form, dividendAdjustment: false \}/);
    const draft = find(tree, n => ts.isCallExpression(n) && n.expression.getText(tree) === 'useAlertDraft');
    assert.match(draft.arguments[4].getText(tree), /dividendAdjustment: false/);
    if (name === 'CreateSellerOrder') assert.match(text, /\.\.\.draft.form, dividendAdjustment: false/);
  });
}

test('shared checkbox renders exact label and follows agreement state', () => {
  const exports = {};
  compile(read('frontend/src/components/DividendNoAdjustmentConsent.tsx') + ';return exports;', { React, exports });
  let changed;
  const C = exports.default;
  for (const checked of [false, true]) {
    const element = C({ checked, onChange: value => { changed = value; } });
    const html = renderToStaticMarkup(element);
    assert.match(html, /分红不调整（确认同意）/);
    assert.equal(html.includes('checked=""'), checked);
    element.props.children[1].props.onChange({ target: { checked: !checked } });
    assert.equal(changed, !checked);
  }
});
