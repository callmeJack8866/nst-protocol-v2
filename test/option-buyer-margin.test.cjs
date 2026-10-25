const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json'));
const React = req('react');
const ts = req('typescript');
const { renderToStaticMarkup } = req('react-dom/server');
const sourcePath = process.argv[2] || 'frontend/src/pages/MyOrders.tsx';
const baseline = process.argv.includes('--baseline');
const ast = ts.createSourceFile(sourcePath, fs.readFileSync(sourcePath, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['SnapshotLine', 'MarginRiskScale', 'HoldingMarginColumn', 'MarginCallProgress'];
const raw = names.map(name => {
  const node = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert.ok(node, name);
  return node.getText(ast);
}).join('\n');
const js = ts.transpileModule(raw, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const dependencies = {
  React,
  hasMarginAccount: (structure, side) => side === 'seller' || structure !== 0,
  formatUsdtAmount: amount => `${amount.toFixed(2)} USDT`,
  formatPercentFromBp: bp => `${(bp / 100).toFixed(2)}%`,
  getMarginCountdown: (risk, deadline, now) => ({ active: risk === 'margin_call', expired: deadline > 0 && deadline <= now, text: risk === 'margin_call' ? '09:30' : '未触发追保' }),
  formatFullDateTime: () => '2026/10/03 20:00:00',
};
const components = new Function(...Object.keys(dependencies), `${js};return {HoldingMarginColumn, MarginCallProgress};`)(...Object.values(dependencies));
const side = (who, identityLabel) => ({
  side: who, identityLabel, roleLabel: who === 'buyer' ? '买方' : '卖方', riskStatus: 'normal', riskStatusText: '正常',
  currentMarginAmount: who === 'buyer' ? 0 : 10, currentMarginRateBp: who === 'buyer' ? 0 : 1000,
  initialMarginRateBp: who === 'buyer' ? 0 : 1000, marginCallRateBp: 500, liquidationRateBp: 100,
  initialMargin: who === 'buyer' ? '0 USDT' : '10 USDT', notionalAmount: 100,
  addedMarginAmount: 0, withdrawnMarginAmount: 0, marginCallAmount: 5, marginCallRate: '5.00%',
  requiredToMarginCallLine: '--', liquidationAmount: 1, liquidationRate: '1.00%',
  distanceToLiquidationAmount: 9, withdrawableMargin: '0 USDT', withdrawableMarginAmount: 0, deadline: 0,
});
const render = (name, props) => renderToStaticMarkup(React.createElement(components[name], props));
const results = [];
for (const viewer of ['buyer', 'seller']) {
  const mySide = side(viewer, '我方'), counterSide = side(viewer === 'buyer' ? 'seller' : 'buyer', '对方');
  for (const structure of [0, 1, 2]) {
    const buyer = [mySide, counterSide].find(s => s.side === 'buyer');
    const seller = [mySide, counterSide].find(s => s.side === 'seller');
    const buyerHtml = render('HoldingMarginColumn', { snapshot: buyer, contractStructure: structure });
    const sellerHtml = render('HoldingMarginColumn', { snapshot: seller, contractStructure: structure });
    const timers = render('MarginCallProgress', { snapshot: { mySide, counterSide }, currentTime: 100, contractStructure: structure });
    const buyerNotice = buyerHtml.includes('期权买方无需缴纳保证金');
    const timerCount = (timers.match(/role="timer"/g) || []).length;
    if (!baseline) {
      assert.equal(buyerNotice, structure === 0);
      assert.equal(buyerHtml.includes('已锁定保证金'), structure !== 0);
      assert.equal(buyerHtml.includes('当前点'), structure !== 0);
      assert.equal(buyerHtml.includes('追保线'), structure !== 0);
      assert.ok(sellerHtml.includes('10.00 USDT') && sellerHtml.includes('已锁定保证金') && sellerHtml.includes('当前点'));
      assert.equal(timerCount, structure === 0 ? 1 : 2);
      if (structure === 0) assert.ok(!timers.includes('（买方）追保倒计时'));
      const calledSeller = { ...seller, riskStatus: 'margin_call', riskStatusText: '追保中', deadline: 670 };
      const active = render('MarginCallProgress', { snapshot: { mySide: buyer, counterSide: calledSeller }, currentTime: 100, contractStructure: structure });
      assert.ok(active.includes('09:30') && active.includes('请在期限内补足保证金'));
    }
    results.push({ viewer, structure, buyerNotice, buyerMarginRows: buyerHtml.includes('已锁定保证金') || buyerHtml.includes('当前保证金'), timerCount });
  }
}
if (!baseline) {
  const pageText = fs.readFileSync(sourcePath, 'utf8');
  assert.equal((pageText.match(/<HoldingMarginColumn snapshot=\{snapshot\.(mySide|counterSide)\} contractStructure=\{Number\(order.contractStructure \|\| 0\)\} \/>/g) || []).length, 4);
  assert.equal((pageText.match(/<MarginCallProgress snapshot=\{snapshot\} currentTime=\{currentTime\} contractStructure=\{Number\(order.contractStructure \|\| 0\)\} \/>/g) || []).length, 2);
}
console.log(JSON.stringify({ sourcePath, mode: baseline ? 'baseline' : 'verified', results }, null, 2));
console.log(baseline ? 'BASELINE_RENDER_RECORDED' : 'MARGIN_UI_OK: 6 viewer/structure cases; seller countdown retained; both overview/detail paths wired');
if (process.env.MARGIN_PREVIEW_PATH) {
  const columns = ['buyer', 'seller'].map(who => render('HoldingMarginColumn', { snapshot: side(who, who === 'buyer' ? '我方' : '对方'), contractStructure: 0 })).join('');
  const timers = render('MarginCallProgress', { snapshot: { mySide: side('buyer', '我方'), counterSide: { ...side('seller', '对方'), riskStatus: 'margin_call', riskStatusText: '追保中', deadline: 670 } }, currentTime: 100, contractStructure: 0 });
  const assets = '.tmp-deploy/option-buyer-margin-20261003/stage/frontend/dist/assets';
  const css = fs.readdirSync(assets).filter(file => file.endsWith('.css')).map(file => fs.readFileSync(path.join(assets, file), 'utf8')).join('\n');
  fs.writeFileSync(process.env.MARGIN_PREVIEW_PATH, `<!DOCTYPE html><html class="dark" lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>期权保证金组件验证</title><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-5xl space-y-4 p-4"><h1 class="text-xl font-semibold">保证金总览 · 组件测试数据</h1><div class="grid grid-cols-1 gap-3 sm:grid-cols-2">${columns}</div>${timers}</main></body></html>`);
}
