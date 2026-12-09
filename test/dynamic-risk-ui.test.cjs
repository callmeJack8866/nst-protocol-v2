const fs = require('fs'), path = require('path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json'));
const React = req('react'), ts = req('typescript'), esbuild = req('esbuild');
const { renderToStaticMarkup } = req('react-dom/server');
const { Interface, parseUnits, formatUnits } = require('ethers');
const sourcePath = process.env.RISK_PAGE_PATH || 'frontend/src/pages/MyOrders.tsx';
const prefix = sourcePath.includes('/stage/') ? '.tmp-deploy/dynamic-risk-20261003/stage/' : '';
function load(entry) {
  const js = esbuild.buildSync({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react', 'react/jsx-runtime'] }).outputFiles[0].text;
  const mod = { exports: {} }; new Function('require', 'module', 'exports', js)(req, mod, mod.exports); return mod.exports;
}
const utils = load(`${prefix}frontend/src/utils/holdingRiskSnapshot.ts`);
const actions = load(`${prefix}frontend/src/utils/marginActions.ts`);
const metrics = load(`${prefix}frontend/src/utils/marginRisk.ts`);
const pnl = load(`${prefix}shared/positionPnl.mts`);
const countdown = load(`${prefix}frontend/src/utils/marginCountdown.ts`);
const exerciseFeed = load('frontend/src/utils/exerciseSellerFeed.ts');
const sellerMarginTarget = load('frontend/src/utils/sellerMarginTarget.ts');
const { ORDER_STATUS } = load(`${prefix}frontend/src/constants/orderStatus.ts`);
const { MarginRiskReaderABI } = load(`${prefix}frontend/src/contracts/abis.ts`);
const interfaceGood = new Interface(MarginRiskReaderABI);
const contractInterface = new Interface(JSON.parse(fs.readFileSync('artifacts/contracts/readers/MarginRiskReader.sol/MarginRiskReader.json', 'utf8')).abi);
const raw = JSON.parse(fs.readFileSync('.tmp-deploy/dynamic-risk-20261003/raw-risk.json', 'utf8'));
const U = number => parseUnits(String(number), 18);
const order = { orderId: 216, status: 4, contractStructure: 0, direction: 0, buyer: '0x0000000000000000000000000000000000000001', seller: '0x0000000000000000000000000000000000000002',
  notionalUSDT: U(100), strikePrice: U('6.8'), lastFeedPrice: U('7.21'), currentMargin: U(10), initialMargin: U(10), buyerCurrentMargin: 0n, buyerInitialMargin: 0n,
  sellerAdditionalMarginRate: 300n, sellerMaintenanceMarginRate: 500n, sellerLiquidationMarginRate: 100n, minMarginRate: 1000n, marginCallDeadline: 1791037200, marginCallSide: 1 };
const buyer = utils.normalizeRiskSnapshot(interfaceGood.decodeFunctionResult('getMarginRiskSnapshot', raw.buyer), true);
const decodedSeller = utils.normalizeRiskSnapshot(interfaceGood.decodeFunctionResult('getMarginRiskSnapshot', raw.seller), false);
const seller = { ...decodedSeller, riskStatus: 'margin_call', currentMarginRateBp: 397n, marginCallRateBp: 500n, marginCallDeadline: BigInt(order.marginCallDeadline),
  requiredToMarginCallLine: U(5) - (U(10) - (U('7.21') - U('6.8')) * U(100) / U('6.8')), canAddMargin: true, needDynamicFeedConfirm: false };
const read = { buyer, seller, orderKey: utils.getHoldingRiskReadKey(order), blockNumber: 134626896 };
const source = fs.readFileSync(sourcePath, 'utf8');
const ast = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['toNumber', 'formatMoney', 'formatUsdtAmount', 'getOrderSide', 'getRiskAdjustedMarginAmount', 'getHoldingRiskStatus', 'getRiskStatusText', 'buildHoldingSideSnapshot', 'buildHoldingSnapshot', 'SnapshotLine', 'MarginRiskScale', 'HoldingMarginColumn', 'MarginOverviewAlert', 'MarginCallProgress', 'HoldingOrderPanels'];
const code = names.map(name => {
  const node = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert.ok(node, `Actual source function ${name}`); return node.getText(ast);
}).join('\n');
const deps = { React, useState: React.useState, formatUnits, ...utils, ...actions, ...metrics, ...pnl, ...countdown, ...exerciseFeed, ...sellerMarginTarget, ORDER_STATUS,
  ZERO_ADDRESS: '0x0000000000000000000000000000000000000000', DEFAULT_CLOSING_FEED_DEADLINE_SECONDS: 600, AUTO_PENDING_SETTLEMENT_SECONDS: 86400, FEED_TYPE: { FINAL: 2 },
  formatPercentFromBp: bp => `${(Number(bp || 0) / 100).toFixed(2)}%`,
  formatBooleanStatus: enabled => enabled ? '可用' : '不可用',
  calcWithdrawable: () => '0', calcAddedMargin: (current, initial) => current > initial ? current - initial : 0n,
  calcWithdrawnMarginFromRecords: () => '0', calcEstimatedMarginRateAfterWithdraw: () => '--', calcRequiredToLine: () => '--',
  getLatestFeedRecord: () => undefined, getLatestSuccessfulFeedRecord: () => undefined,
  getDirectionLabel: () => '看涨 Call', formatShortAddress: value => value,
  formatFeedPrice: value => `${formatUnits(value, 18)} CNY`, getEffectiveFeedPrice: value => Number(formatUnits(value.lastFeedPrice, 18)),
  formatDate: () => '--', formatFullDateTime: () => '2026/10/03 22:20:00', getReaderFeedStatusText: () => '已完成',
  getFeedStatusText: () => '已完成', getFeedTradingSessionText: () => '是',
  getConfiguredMarginCallDuration: () => 7200, formatHoursFromSeconds: () => '2 小时',
  formatCountdownToTimestamp: () => '01:00:00', getSettlementCurrencyLabel: () => 'USDT',
  getExerciseReady: () => false, getExerciseCountdownText: () => '--',
  getFeedRuleLabel: () => '正常喂价', buildFeedRows: () => [], buildMarginRecordRows: () => [], buildFeeRows: () => [], buildSettlementRows: () => [],
  getStatusValue: value => Number(value.status), getInitialFeedLifecycle: () => ({ state: 'idle' }),
  ...load(`${prefix}frontend/src/components/UI.tsx`), ExerciseStatusPerspectives: () => null, HoldingFeeDetailsTable: () => null, HoldingValuationTable: () => null,
};
const js = ts.transpileModule(code, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const components = new Function(...Object.keys(deps), `${js};return {buildHoldingSnapshot, HoldingOrderPanels, HoldingMarginColumn, getHoldingRiskStatus};`)(...Object.values(deps));
const snapshots = {};
function build(viewer, data = read, current = order) {
  const floating = pnl.calculatePositionPnl({ side: viewer, notionalAmount: 100, strikePrice: 6.8, marketPrice: 7.21, direction: 0, premiumAmount: 0 }).floating;
  return components.buildHoldingSnapshot(current, current[viewer], 4, { floating, net: floating, verified: true }, [], [], [], data, 0, 600, 1791033600);
}
function html(snapshot, current = order, Panel = components.HoldingOrderPanels) {
  const noop = () => {};
  return renderToStaticMarkup(React.createElement(Panel, { order: current, snapshot, feedRecords: [], feeRecords: [], currentTime: 1791033600,
    busy: false, dynamicFeedPending: false, onInitialFeed: noop, onDynamicFeed: noop, onOpenMargin: noop, onRetryRisk: noop,
    onBuyerReasonChange: noop, onSellerReasonChange: noop, onExercise: noop, onSellerExerciseRequest: noop, onSellerExerciseFeed: noop, onTimeoutFinalFeed: noop }));
}
test('frontend ABI exactly matches the contract tuple and decodes real #216 response', () => {
  assert.equal(interfaceGood.getFunction('getMarginRiskSnapshot').format('full'), contractInterface.getFunction('getMarginRiskSnapshot').format('full'));
  assert.equal(decodedSeller.currentMargin, U(10)); assert.equal(decodedSeller.currentMarginRateBp, 0n); assert.equal(decodedSeller.riskStatus, 'liquidation');
  const old = fs.readFileSync('.tmp-deploy/dynamic-risk-20261003/original/abis.stage.ts', 'utf8').match(/'(function getMarginRiskSnapshot[^']+)'/)[1];
  assert.throws(() => new Interface([old]).decodeFunctionResult('getMarginRiskSnapshot', raw.seller), /BAD_DATA|invalid length|deferred error/);
});
test('malformed, unknown-code or wrong-side snapshot throws instead of defaulting to normal', () => {
  assert.throws(() => utils.normalizeRiskSnapshot({}), /字段异常/);
  assert.throws(() => utils.normalizeRiskSnapshot({ ...decodedSeller, riskStatus: 9n }), /状态码异常/);
  assert.throws(() => utils.normalizeRiskSnapshot(interfaceGood.decodeFunctionResult('getMarginRiskSnapshot', raw.seller), true), /身份不匹配/);
});
test('price, margin, status and deadline changes invalidate stale reader data', () => {
  for (const [field, value] of [['lastFeedPrice', U(8)], ['currentMargin', U(13)], ['status', 5], ['marginCallDeadline', 0]]) {
    assert.ok(utils.selectCurrentRiskRead({ ...order, [field]: value }, read).error);
  }
  assert.equal(utils.selectCurrentRiskRead(order, read), read);
  assert.equal(utils.selectCurrentRiskRead(order, { ...read, error: 'BAD_DATA' }).seller, undefined);
});
test('risk reads time out and can be retried; late completion does not become current data', async () => {
  let finish;
  const delayed = new Promise(resolve => { finish = resolve; });
  await assert.rejects(utils.withRiskReadTimeout(delayed, 2), { code: 'RISK_READ_TIMEOUT' });
  finish('stale');
  assert.equal(await utils.withRiskReadTimeout(Promise.resolve('fresh'), 100), 'fresh');
});
for (const viewer of ['buyer', 'seller']) test(`${viewer}: locked 10, risk 3.97%, zero additions, deficit and minimum distinct`, () => {
  const snapshot = build(viewer); snapshots[viewer] = snapshot;
  const sell = [snapshot.mySide, snapshot.counterSide].find(s => s.side === 'seller');
  assert.equal(sell.currentMarginAmount, 10); assert.equal(sell.currentMarginRateBp, 397); assert.equal(sell.addedMarginAmount, 0);
  assert.equal(sell.minimumAdditionalMarginAmount, 3); assert.equal(sell.riskStatus, 'margin_call');
  assert.equal(snapshot.canAddMargin, viewer === 'seller');
  const output = html(snapshot);
  assert.ok(output.includes('3.97%') && output.includes('追保中') && output.includes('1.03 USDT') && /3\.0{1,2} USDT/.test(output));
  assert.ok(!output.includes('已追加，待动态喂价确认'));
  const button = output.match(/<button[^>]*>追加保证金<\/button>/)?.[0];
  if (viewer === 'seller') assert.ok(button && !button.includes('disabled')); else assert.equal(button, undefined);
  assert.ok(output.includes('期权买方无需缴纳保证金'));
});
test('reader failure has explicit alert and retry, no guessed normal/added state, no risk percentage', () => {
  const failed = build('seller', { error: '链上风险读取失败（BAD_DATA）' });
  assert.equal(failed.mySide.riskStatus, 'unknown'); assert.equal(failed.canAddMargin, true);
  const output = html(failed);
  assert.ok(output.includes('BAD_DATA') && output.includes('重新读取风险') && output.includes('风险状态待核实'));
  assert.ok(!output.includes('已追加') && !output.includes('10.00%') && !output.includes('保证金状态正常'));
});
test('#271 at capture: reaching 5% is not the quote for recovering the initial 10% margin', () => {
  // The currently settled/closing order is not modified. Replay the locked balance
  // captured before the addition, with the same confirmed strike and latest price.
  const pictured = { ...order, orderId: 271, strikePrice: U('7.28'), lastFeedPrice: U('7.73') };
  const risk271 = { ...read, seller: { ...seller, currentMarginRateBp: 381n, requiredToMarginCallLine: U('1.181318681318681318') },
    orderKey: utils.getHoldingRiskReadKey(pictured) };
  for (const viewer of ['seller', 'buyer']) {
    const snapshot = build(viewer, risk271, pictured), output = html(snapshot, pictured);
    if (process.argv.includes('--minimum-overview-baseline')) {
      assert.match(output, /需追加 1\.18 USDT 方可恢复至追保线/);
      assert.doesNotMatch(output, /本次实际最低补足/);
      continue;
    }
    const sell = [snapshot.mySide, snapshot.counterSide].find(s => s.side === 'seller');
    assert.equal(sell.sellerTopUp.required, U('6.181318681318681318'));
    assert.equal(sell.sellerTopUp.orderMinimum, U('3'));
    assert.match(output, /距追保线差额 1\.18 USDT（非提交金额）/);
    assert.match(output, /本次实际最低补足：6\.181318681318681318 USDT/);
    assert.match(output, /恢复至初始保证金率（10\.00%）需补 6\.181318681318681318 USDT/);
    assert.doesNotMatch(output, /需追加 1\.18 USDT|本次实际最低补足：1\.18/);
  }
  if (!process.argv.includes('--minimum-overview-baseline')) {
    const changedTerms = { ...pictured, sellerAdditionalMarginRate: 700n };
    assert.notEqual(utils.getHoldingRiskReadKey(changedTerms), risk271.orderKey);
    const stale = html(build('seller', risk271, changedTerms), changedTerms);
    assert.match(stale, /本次实际最低补足<\/span><span[^>]+>待核验/);
    assert.doesNotMatch(stale, /6\.181318681318681318 USDT/);
    const current = { ...risk271, orderKey: utils.getHoldingRiskReadKey(changedTerms) };
    assert.match(html(build('seller', current, changedTerms), changedTerms), /本次实际最低补足：7\.0 USDT/);
  }
  console.log(process.argv.includes('--minimum-overview-baseline')
    ? '#271 BEFORE: 1.18 USDT advertised as restoration without actual submission minimum'
    : '#271 AFTER: reference shortfall 1.18 USDT, order floor 3 USDT, actual minimum 6.181318681318681318 USDT');
});
test('successful retry replaces error; 13 USDT pending state does not assert that a deposit occurred', () => {
  const updated = { ...order, currentMargin: U(13) };
  const freshRead = { ...read, seller: { ...seller, currentMargin: U(13), addedMargin: U(3), currentMarginRateBp: 697n, riskStatus: 'pending_feed_confirm', requiredToMarginCallLine: 0n, needDynamicFeedConfirm: true }, orderKey: utils.getHoldingRiskReadKey(updated) };
  const snapshot = build('seller', freshRead, updated);
  assert.equal(snapshot.riskReadError, undefined); assert.equal(snapshot.canAddMargin, true); assert.equal(snapshot.mySide.deadline, order.marginCallDeadline);
  assert.ok(html(snapshot, updated).includes('6.97%'));
  assert.ok(!html(snapshot, updated).includes('已追加，待动态喂价确认'));
});
test('liquidation risk stays visible while LIVE seller deposits remain contract-permitted', () => {
  const updated = { ...order, lastFeedPrice: U(8), marginCallDeadline: 0, marginCallSide: 0 };
  const snapshot = build('seller', { buyer, seller: decodedSeller, orderKey: utils.getHoldingRiskReadKey(updated) }, updated);
  assert.equal(snapshot.mySide.riskStatus, 'liquidation'); assert.equal(snapshot.canAddMargin, true);
});
for (const viewer of ['buyer', 'seller']) for (const detail of [false, true]) test(`${viewer}: seller liquidation is prominent in ${detail ? 'margin details' : 'order overview'} with original deadline`, () => {
  const updated = { ...order, lastFeedPrice: U(8), marginCallDeadline: 1791033600 + 43200 };
  const sellerRisk = { ...decodedSeller, riskStatus: 'liquidation', marginCallDeadline: BigInt(updated.marginCallDeadline) };
  const snapshot = build(viewer, { buyer, seller: sellerRisk, orderKey: utils.getHoldingRiskReadKey(updated) }, updated);
  const detailDeps = { ...deps, useState: () => [detail, () => {}] };
  const Panel = new Function(...Object.keys(detailDeps), `${js};return HoldingOrderPanels;`)(...Object.values(detailDeps));
  const output = html(snapshot, updated, Panel);
  assert.match(output, /卖方已触发强平线/);
  assert.match(output, /role="alert"/);
  assert.match(output, /border-rose-400\/70/);
  assert.match(output, /aria-label="卖方剩余补款时间"/);
  assert.match(output, /12:00:00/);
  assert.ok(!output.includes('买方已触发强平线'));
  assert.equal(snapshot.canAddMargin, viewer === 'seller');
});
test('read hook records per-order failures, pins order and both readers to one block, and wires retry', () => {
  const reader = fs.readFileSync('frontend/src/utils/holdingRiskReader.ts', 'utf8');
  assert.ok(reader.includes('source.order(orderId, blockTag)') && reader.includes('normalizeRiskSnapshot(buyer, true)'));
  assert.ok(reader.includes('orderKey: getHoldingRiskReadKey(freshOrder)') && source.includes('holdingRiskDataKey'));
  assert.ok(source.includes('onRetryRisk={() => void retryOrderRisk(orderId)}') && source.includes('error: `链上风险读取失败'));
});
if (process.env.RISK_PREVIEW_DIR) {
  const assets = '.tmp-deploy/dynamic-risk-20261003/stage/frontend/dist/assets';
  const css = fs.readdirSync(assets).filter(f => f.endsWith('.css')).map(f => fs.readFileSync(path.join(assets, f), 'utf8')).join('\n');
  for (const viewer of ['buyer', 'seller']) {
    const body = html(build(viewer));
    fs.writeFileSync(`${process.env.RISK_PREVIEW_DIR}/${viewer}-preview.html`, `<!DOCTYPE html><html class="dark" lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${viewer === 'buyer' ? '买方' : '卖方'}动态喂价风险复现</title><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-5xl space-y-4 p-4"><h1 class="text-xl font-semibold">#216 · 7.21 CNY 阶段复现（组件测试数据）</h1>${body}</main></body></html>`);
  }
}
