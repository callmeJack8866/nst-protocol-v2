const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json'));
const React = req('react');
const ts = req('typescript');
const { parseUnits, formatUnits } = req('ethers');
const { renderToStaticMarkup } = req('react-dom/server');

function modalSource(file = path.resolve('frontend/src/pages/MyOrders.tsx')) {
  const page = fs.readFileSync(file, 'utf8');
  const before = page.indexOf('  const marginOrder =');
  const after = page.indexOf('  const handleMarginSubmit =', before);
  const start = page.indexOf('<Modal open={marginModalOpen}', after);
  const end = page.indexOf('</Modal>', start) + '</Modal>'.length;
  assert.ok(before >= 0 && after > before && start > after && end > start);
  return `${page.slice(before, after)}\nreturn (${page.slice(start, end)});`;
}

const fixture = `
  const marginAction = 'add', marginSide = 'seller', marginModalOpen = true, marginOrderId = 254, workingOrderId = null;
  const buyerOrders = [], sellerOrders = [{orderId:254, notionalUSDT:100, sellerAdditionalMarginRate:300}];
  const marginTarget = {notional:parseUnits('100',18), initial:parseUnits('40',18), required:parseUnits(required,18)};
  const marginTargetError = '', toNumber = Number, formatPercentFromBp = value => (value / 100).toFixed(2) + '%';
  const setMarginModalOpen = () => {}, openMarginModal = () => {};
  const Modal = ({title,children}) => <section aria-label={title}>{children}</section>;
  const ActionButton = ({children,disabled,onClick}) => <button disabled={disabled} onClick={onClick}>{children}</button>;
`;

function makeRender(file) {
  const body = ts.transpileModule(`${fixture}\n${modalSource(file)}`, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText;
  const render = new Function('React', 'parseUnits', 'formatUnits', 'marginAmount', 'required', 'marginTargetLoading', 'setMarginAmount', 'handleMarginSubmit', body);
  return (value, required = '3', loading = false) => renderToStaticMarkup(render(React, parseUnits, formatUnits, value, required, loading, () => {}, () => assert.fail('render should not submit')));
}

const hasWarning = html => /role="alert">当前金额不足以满足本次补足要求/.test(html);
const submitDisabled = html => {
  const button = html.match(/<button([^>]*)>确认提交<\/button>/);
  assert.ok(button, 'confirm button rendered');
  return /disabled/.test(button[1]);
};

if (require.main === module) {
  const { test } = require('node:test');
  const render = makeRender(process.env.MARGIN_ZERO_SOURCE);
  if (process.argv.includes('--baseline')) {
    assert.equal(hasWarning(render('0')), false);
    assert.equal(submitDisabled(render('0')), true);
    assert.equal(hasWarning(render('1')), true);
    console.log('BASELINE_CONFIRMED: amount 1 shows the existing warning; amount 0 is disabled but has no warning');
  } else {
    test('all parseable amounts below 3, including explicit zero, display the warning and block submit', () => {
      for (const value of ['0', '0.0', '0.00', '00', '-1', '.5', '1', '2.999999999999999999']) {
        const html = render(value);
        assert.equal(hasWarning(html), true, value);
        assert.match(html, /请至少追加 3\.0 USDT/);
        assert.equal(submitDisabled(html), true, value);
      }
    });
    test('empty or unparseable input is not mistaken for zero and the button stays disabled', () => {
      for (const value of ['', '-', '.', 'abc', '1e-2']) {
        assert.equal(hasWarning(render(value)), false, value);
        assert.equal(submitDisabled(render(value)), true, value);
      }
      assert.equal(hasWarning(render('0', '3', true)), false);
      assert.equal(submitDisabled(render('3', '3', true)), true);
    });
    test('the exact minimum clears the warning; limits come from the real order target, not a constant 3', () => {
      for (const [value, required, allowed] of [['3', '3', true], ['3.01', '3', true], ['3', '4.5', false], ['4.5', '4.5', true]]) {
        const html = render(value, required);
        assert.equal(hasWarning(html), !allowed);
        assert.equal(submitDisabled(html), !allowed);
        if (!allowed) assert.ok(html.includes(`请至少追加 ${required} USDT`));
      }
    });
  }
}

module.exports = { modalSource, fixture };
