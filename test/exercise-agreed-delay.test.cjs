const { readFileSync } = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createRequire } = require('node:module'), { test } = require('node:test');
const req = createRequire(path.resolve('frontend/package.json'));
const ts = req('typescript'), React = req('react'), { renderToStaticMarkup } = req('react-dom/server');
const page = readFileSync(path.join(process.env.EXERCISE_DELAY_ROOT || '.', 'frontend/src/pages/MyOrders.tsx'), 'utf8');
const tree = ts.createSourceFile('MyOrders.tsx', page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function declaration(name) {
  const found = tree.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert.ok(found, name);
  return found.getText(tree);
}
function evaluate(source, vars) {
  const js = ts.transpileModule('return (' + source + ');', { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
  return new Function(...Object.keys(vars), js)(...Object.values(vars));
}
const reasons = tree.statements.flatMap(n => ts.isVariableStatement(n) ? [...n.declarationList.declarations] : []).find(n => n.name.getText(tree) === 'buyerExerciseReasons');
const buyerExerciseReasons = evaluate(reasons.initializer.getText(tree), {});
const ExercisePerspectiveCard = evaluate(declaration('ExercisePerspectiveCard'), {
  React,
  formatFullDateTime: n => String(n), formatCountdownToTimestamp: () => '01分00秒',
  NstSelect: ({ value, options }) => React.createElement('select', { defaultValue: value }, options.map(option => React.createElement('option', { key: option.value, value: option.value }, option.label))),
  ActionButton: ({ children, disabled }) => React.createElement('button', { disabled }, children),
});
const ExerciseStatusPerspectives = evaluate(declaration('ExerciseStatusPerspectives'), {
  React, ExercisePerspectiveCard, buyerExerciseReasons, getStatusValue: o => o.status,
  ORDER_STATUS: { LIVE: 4, WAITING_FINAL_FEED: 5, PENDING_SETTLEMENT: 6 }, findExerciseReason: (list, key) => list.find(o => o.value === key) ?? list[0],
});
const noop = () => {};
function render(exerciseDelay, viewerSide, { buyerReason = 0, buyerReady = false, marginSide = 0, marginDeadline = 0 } = {}) {
  const el = ExerciseStatusPerspectives({
    order: { orderId: 260, status: 4, exerciseDelay, marginCallSide: marginSide, marginCallDeadline: marginDeadline },
    snapshot: { mySide: { riskStatus: 'normal' }, counterSide: { riskStatus: 'normal' } }, viewerSide,
    selectedBuyerReason: buyerExerciseReasons[buyerReason], selectedSellerReason: { value: 'buyer_margin_timeout' },
    busy: false, exerciseLockedByMargin: false, buyerExerciseReady: buyerReady, counterpartyDefaultExercise: false,
    onBuyerReasonChange: noop, onSellerReasonChange: noop, onExercise: noop, onSellerExerciseRequest: noop, onSellerExerciseFeed: noop, onTimeoutFinalFeed: noop, currentTime: 100,
  });
  const visible = React.Children.toArray(el.props.children).slice(1).find(child => child.props.className !== 'hidden');
  assert.ok(visible);
  return renderToStaticMarkup(visible);
}

if (process.argv.includes('--baseline')) {
  const buyer = render(1n, 'buyer'), seller = render(1n, 'seller');
  assert.match(buyer, /满足 T\+N 提前 \/ 到期行权条件/);
  assert.doesNotMatch(buyer + seller, /T\+1/);
  console.log('BASELINE_CONFIRMED: on-chain exerciseDelay=1 still renders a T+N buyer option and no agreed day count for the seller');
} else {
  test('#260 shows the agreed T+1 on both cards and the actual buyer condition in the selector and footer', () => {
    const buyer = render(1n, 'buyer'), seller = render(1n, 'seller');
    for (const html of [buyer, seller]) {
      assert.match(html, /成交约定（买方提前行权）<\/span><strong[^>]*>T\+1<\/strong>/);
      assert.doesNotMatch(html, /T\+N/);
    }
    assert.match(buyer, /<option value="buyer_tn_or_expiry" selected="">满足 T\+1 提前 \/ 到期行权条件<\/option>/);
    assert.match(buyer, /当前条件：满足 T\+1 提前 \/ 到期行权条件/);
    assert.match(seller, /当前条件：对方追保超时/);
  });
  test('preserves real zero and shows other agreed terms across both roles', () => {
    for (const [input, text] of [[0n, 'T+0'], ['3', 'T+3'], [5, 'T+5']]) {
      for (const side of ['buyer', 'seller']) assert.ok(render(input, side).includes(text));
    }
    const buyer = render(3, 'buyer', { buyerReason: 1 });
    assert.match(buyer, /当前条件：满足连续 N 天浮动 X% 条件/);
    assert.match(buyer, /满足 T\+3 提前 \/ 到期行权条件/);
  });
  test('unknown and malformed values have no fabricated day count', () => {
    for (const input of [undefined, null, '', ' ', false, -1, 1.5, 'T+1', NaN]) {
      for (const side of ['buyer', 'seller']) {
        const html = render(input, side);
        assert.match(html, /成交约定（买方提前行权）<\/span><strong[^>]*>待核验<\/strong>/);
        assert.doesNotMatch(html, /T\+(?:N|\d)/);
      }
    }
  });
  test('a displayed T+1 does not grant a buyer or seller permission to exercise', () => {
    assert.match(render(1n, 'buyer'), /<button disabled="">申请行权<\/button>/);
    assert.match(render(1n, 'buyer', { buyerReady: true }), /<button>申请行权<\/button>/);
    assert.match(render(1n, 'seller', { buyerReady: true }), /<button disabled="">申请行权<\/button>/);
    assert.match(render(1n, 'seller', { marginSide: 2, marginDeadline: 90 }), /<button>申请行权<\/button>/);
  });
}
