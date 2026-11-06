const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const React = require('../frontend/node_modules/react');
const { renderToStaticMarkup } = require('../frontend/node_modules/react-dom/server');
const ts = require('../frontend/node_modules/typescript');

const read = (file) => readFileSync(resolve(process.env.NST_TEST_ROOT || '.', 'frontend/src', file), 'utf8');
for (const [side, callback, fields] of [
  ['BuyerHall', 'openQuote(rfq)', ['报价容量', '买方最高可接受隔夜利率', '买方最高可接受分成比例', '卖方最低保证金率']],
  ['SellerHall', 'handleAcceptSellerOrder(order)', ['卖方挂单', '卖方隔夜利率', '卖方要求分成比例', '卖方初始保证金率']],
]) {
  test(side + ' renders compact card and retains side-specific fields and actions', () => {
    const source = read('pages/' + side + '.tsx');
    const listing = source.slice(source.indexOf('<HallOrderCard'), source.indexOf('actions={', source.indexOf('<HallOrderCard')));
    assert.match(listing, /^<HallOrderCard/);
    for (const field of fields) assert.ok(listing.includes(field), field);
    assert.ok(source.includes(callback));
    assert.doesNotMatch(source, /function MobileField/);
  });
}

test('shared card exposes metadata, field semantics and action state', () => {
  const code = ts.transpileModule(read('components/HallOrderCard.tsx').replace("import './HallOrderCard.css';", ''), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
  }).outputText;
  const exports = {};
  new Function('exports', 'React', code)(exports, React);
  const result = renderToStaticMarkup(React.createElement(exports.default, {
    title: '订单 240', structure: '期权结构', direction: '买入看跌', status: '等待报价', quoted: true,
    metadata: '987063 · #240', createdAt: '2026/11/06 00:08:58', summary: '报价容量 0/5', countdown: '57分43秒',
    fields: [null, { label: '卖方最低保证金率', value: '20.00%', highlight: true }], requirement: '开放 + 席位卖方',
    actions: React.createElement('button', { disabled: true }, '自己的订单'),
  }));
  assert.match(result, /<article.*?<\/article>/);
  assert.match(result, /报价容量 0\/5.*倒计时 57分43秒/);
  assert.match(result, /我已报价/);
  assert.match(result, /<dt>卖方最低保证金率<\/dt><dd>20.00%<\/dd>/);
  assert.match(result, /<button disabled="">自己的订单<\/button>/);
});
