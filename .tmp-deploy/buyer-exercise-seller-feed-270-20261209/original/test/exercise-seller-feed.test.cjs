const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { test } = require('node:test');

const root = process.cwd();
const repo = path.resolve(process.env.EXERCISE_SELLER_FEED_ROOT || root);
const req = createRequire(path.join(root, 'frontend/package.json'));
const ts = req('typescript'), React = req('react'), { renderToStaticMarkup } = req('react-dom/server');
const { Interface } = req('ethers');
const options = { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS };
const read = file => fs.readFileSync(fs.existsSync(path.join(repo, file)) ? path.join(repo, file) : path.join(root, file), 'utf8');
const loaded = new Map();
function load(file) {
  if (loaded.has(file)) return loaded.get(file);
  const m = { exports: {} };
  const js = ts.transpileModule(read(file), { compilerOptions: options }).outputText;
  new Function('require', 'module', 'exports', js)(name => name.startsWith('.') ? load(path.join(path.dirname(file), name + '.ts')) : req(name), m, m.exports);
  loaded.set(file, m.exports);
  return m.exports;
}
const tree = ts.createSourceFile('MyOrders.tsx', read('frontend/src/pages/MyOrders.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const declaration = name => tree.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name).getText(tree);
function initializer(name) {
  let node;
  function visit(n) {
    if (ts.isVariableDeclaration(n) && n.name.getText(tree) === name) node = n;
    if (!node) ts.forEachChild(n, visit);
  }
  visit(tree);
  assert.ok(node?.initializer, name);
  return node.initializer.getText(tree);
}
function evaluate(src, vars) {
  const js = ts.transpileModule(`return (${src});`, { compilerOptions: options }).outputText;
  return new Function(...Object.keys(vars), js)(...Object.values(vars));
}
const { ORDER_STATUS, FEED_TYPE } = load('frontend/src/constants/orderStatus.ts');
const { formatCountdownToTimestamp } = load('frontend/src/utils/countdown.ts');
const { formatBeijingDateTime } = load('frontend/src/utils/beijingTime.ts');
const button = ({ children, disabled, onClick }) => React.createElement('button', { disabled, onClick }, children);
const noop = () => {};
const ExercisePerspectiveCard = evaluate(declaration('ExercisePerspectiveCard'), {
  React, formatFullDateTime: formatBeijingDateTime, formatCountdownToTimestamp, ActionButton: button,
  NstSelect: ({ value }) => React.createElement('span', null, value),
});
const reasons = evaluate(initializer('buyerExerciseReasons'), {});
const ExerciseStatusPerspectives = evaluate(declaration('ExerciseStatusPerspectives'), {
  React, ExercisePerspectiveCard, ORDER_STATUS, buyerExerciseReasons: reasons,
  getStatusValue: evaluate(declaration('getStatusValue'), {}), isMarginCallActive: evaluate(declaration('isMarginCallActive'), {}),
  findExerciseReason: (list, key) => list.find(item => item.value === key) ?? list[0],
});
const requestedAt = Date.parse('2026-12-04T05:23:07+08:00') / 1000;
const deadline = requestedAt + 600;
const currentTime = requestedAt + 180;
const seller = '0x000000000000000000000000000000000000b036';
const buyer = '0x00000000000000000000000000000000000010f4';
const order = { orderId: 267, buyer, seller, status: 5, contractStructure: 0, finalFeedRequestedAt: requestedAt,
  marginCallSide: 0, marginCallDeadline: 0, buyerCurrentMargin: 0n, feedRule: 0, exerciseDelay: 0 };
function fixture({ data = {}, holding = {}, ...props } = {}) {
  const el = ExerciseStatusPerspectives({ order: { ...order, ...data }, snapshot: { exerciseInitiator: 'buyer',
    finalFeedDeadline: deadline, mySide: { riskStatus: 'unknown' }, counterSide: { riskStatus: 'locked' }, ...holding },
  viewerSide: 'seller', selectedBuyerReason: reasons[0], selectedSellerReason: { value: 'buyer_margin_timeout' },
  busy: false, exerciseLockedByMargin: true, buyerExerciseReady: false, counterpartyDefaultExercise: false,
  onBuyerReasonChange: noop, onSellerReasonChange: noop, onExercise: noop, onSellerExerciseRequest: noop,
  onSellerExerciseFeed: noop, onTimeoutFinalFeed: noop, currentTime, ...props });
  const visible = React.Children.toArray(el.props.children).slice(1).find(child => child.props.className !== 'hidden');
  return { visible, html: renderToStaticMarkup(visible) };
}

if (process.argv.includes('--baseline')) {
  const { html } = fixture();
  assert.match(html, /场景 B：卖方发起行权/);
  assert.match(html, /待申请/);
  assert.match(html, /<button disabled="">提交行权喂价<\/button>/);
  assert.doesNotMatch(html, /买方已申请行权，请卖方/);
  console.log('BASELINE #267 seller sees scenario B, pending application, and disabled feed');
} else {
  test('buyer application: the seller sees the real clock and its enabled action, independent of the proactive exercise reason', () => {
    let clicks = 0;
    const { html, visible } = fixture({ onSellerExerciseFeed: () => clicks++ });
    assert.match(html, /买方已申请行权，请卖方在倒计时内发起行权喂价/);
    assert.match(html, /07分00秒/);
    assert.match(html, /2026[/-]12[/-]04 05:33:07/);
    assert.match(html, /<button>发起行权喂价<\/button>/);
    assert.doesNotMatch(html, /对方追保超时|场景 B|待申请|风险状态待核验/);
    const card = React.Children.toArray(visible.props.children).find(e => e.type === ExercisePerspectiveCard);
    card.props.onSubmitQuote();
    assert.equal(clicks, 1);
    const buyerView = fixture({ viewerSide: 'buyer' }).html;
    assert.doesNotMatch(buyerView, /<button[^>]*>发起行权喂价/);
    assert.match(buyerView, /<button disabled="">超时补喂价/);
  });
  test('option seller before a buyer application sees no buyer margin-timeout action', () => {
    const { html } = fixture({ data: { status: 4, finalFeedRequestedAt: 0 } });
    assert.match(html, /期权买方无需缴纳保证金/);
    assert.doesNotMatch(html, /对方追保超时|<button/);
  });
  test('unknown deadline, active on-chain margin call, deadline, existing Feed and settlement cannot open a seller request', () => {
    for (const args of [
      { holding: { finalFeedDeadline: 0 } }, { currentTime: deadline },
      { data: { marginCallDeadline: deadline } },
      { holding: { currentFinalFeed: { source: 'normal', requestId: 1889, createdAt: currentTime, deadline, finalized: false } } },
      { busy: true },
    ]) assert.doesNotMatch(fixture(args).html, /<button>发起行权喂价/);
    assert.match(fixture({ currentTime: deadline }).html, /卖方发起行权喂价的期限已过/);
    const pending = fixture({ holding: { currentFinalFeed: { source: 'normal', requestId: 1889, createdAt: currentTime, deadline, finalized: false } } }).html;
    assert.match(pending, /#1889 已发起，等待 Feed 回传/);
    assert.doesNotMatch(pending, /卖方发起行权喂价截止时间/);
    const completed = fixture({ data: { status: 6 } }).html;
    assert.match(completed, /订单已进入待结算/);
    assert.doesNotMatch(completed, /<button/);
    assert.match(fixture({ viewerSide: 'buyer', currentTime: deadline + 1, holding: { finalFeedTimeoutExpired: true } }).html, /<button>超时补喂价/);
  });

  test('the actual seller click uses FINAL standard Feed or opens FINAL volume, without a new exercise application', async () => {
    const events = [];
    let valid = true;
    class SellerExerciseFeedError extends Error {}
    const verifySellerExerciseFeed = target => {
      events.push(['verify', target]);
      if (!valid) throw new SellerExerciseFeedError('deadline changed');
    };
    const click = evaluate(initializer('handleSellerExerciseFeed'), {
      ORDER_STATUS, FEED_TYPE, getStatusValue: o => o.status, sellerExerciseFeedInFlight: { current: false },
      setWorkingOrderId: noop, verifySellerExerciseFeed, SellerExerciseFeedError,
      openVbfModal: (...args) => events.push(['volume', ...args]), setVbfSellerExerciseTarget: target => events.push(['modalTarget', target]),
      handleStandardFeed: async (id, type, _, guard) => { assert.equal(guard.payer, seller); events.push(['standard', id, type]); await guard.beforeSubmit(); },
      getSellerExerciseReasons: () => assert.fail('the active round is not a new exercise action'),
      showToast: (...args) => events.push(['toast', ...args]), refreshOrders: () => events.push(['refresh']),
    });
    await click(order);
    assert.deepEqual(events.map(e => e[0]), ['verify', 'standard', 'verify']);
    assert.deepEqual(events[1], ['standard', 267, 2]);
    events.length = 0;
    await click({ ...order, feedRule: 1 });
    assert.deepEqual(events.map(e => e[0]), ['verify', 'volume', 'modalTarget']);
    assert.deepEqual(events[1], ['volume', 267, 2]);
    assert.equal(events[2][1].requestedAt, requestedAt);
    valid = false;
    events.length = 0;
    await click(order);
    assert.deepEqual(events.map(e => e[0]), ['verify', 'toast', 'refresh']);
  });

  const { readSellerExerciseFeed } = load('frontend/src/utils/exerciseSellerFeed.ts');
  const abis = load('frontend/src/contracts/abis.ts');
  const addresses = Object.fromEntries(['OptionsCore', 'Config', 'FeedProtocol', 'VolumeBasedFeed'].map((n, i) => [n, '0x' + String(i + 1).padStart(40, '0')]));
  const tuples = (frag, values) => [frag.outputs[0].components.map(c => values[c.name] ?? (c.type === 'address' ? buyer : c.type === 'string' ? '' : c.type === 'bool' ? false : 0))];
  function simulate({ data = {}, rows = [], timestamp = currentTime, duration = 600, volume = false, payer = seller } = {}) {
    const calls = [];
    const provider = { getBlock: async tag => { assert.equal(tag, 'latest'); return { timestamp, number: 12345 }; },
      call: async tx => {
        assert.equal(tx.blockTag, 12345);
        const contract = Object.keys(addresses).find(k => addresses[k] === tx.to);
        const iface = new Interface(abis[`${contract}ABI`]);
        const parsed = iface.parseTransaction({ data: tx.data }), f = parsed.fragment;
        calls.push(f.name);
        const result = f.name === 'getOrder' ? tuples(f, { ...order, feedRule: volume ? 1 : 0, ...data })
          : f.name === 'closingFeedDeadline' ? [duration]
            : ['getOrderFeedRequests', 'getOrderVolumeRequests'].includes(f.name) ? [rows.map(x => x.requestId)]
              : tuples(f, rows.find(row => BigInt(row.requestId) === parsed.args[0]));
        return iface.encodeFunctionResult(f, result);
      } };
    return { calls, check: () => readSellerExerciseFeed(provider, addresses, { orderId: 267, seller: payer, requestedAt, volume }) };
  }
  test('read-only preflight is pinned, checks the correct seller and reads the configured ten-minute window', async () => {
    const sim = simulate({ rows: [{ requestId: 1888, orderId: 267, createdAt: requestedAt - 30, feedType: 1, finalized: true }] });
    await sim.check();
    assert.deepEqual(sim.calls.slice(0, 2).sort(), ['closingFeedDeadline', 'getOrder']);
    assert.deepEqual(sim.calls.slice(2), ['getOrderFeedRequests', 'getFeedRequest']);
    for (const [args, error] of [
      [{ payer: buyer }, /卖方钱包/], [{ data: { status: 6 } }, /不在待行权喂价/],
      [{ timestamp: deadline }, /期限已过/], [{ duration: 0 }, /待核验/],
      [{ data: { finalFeedRequestedAt: requestedAt + 2 } }, /状态已变化/],
      [{ data: { marginCallDeadline: deadline } }, /有效的追保期限/],
    ]) await assert.rejects(simulate(args).check(), error);
  });
  test('a current normal or volume final task blocks a second request; different types do not', async () => {
    const existing = { requestId: 1889, orderId: 267, createdAt: requestedAt, submittedAt: requestedAt, feedType: 2, deadline, finalized: false };
    await assert.rejects(simulate({ rows: [existing] }).check(), /已有行权喂价 #1889/);
    await assert.rejects(simulate({ volume: true, rows: [{ ...existing, status: 0 }] }).check(), /已有行权喂价 #1889/);
    await simulate({ volume: true, rows: [{ ...existing, status: 4 }] }).check();
    await simulate({ rows: [{ ...existing, feedType: 1 }] }).check();
    await assert.rejects(simulate({ rows: [{ ...existing, orderId: 268 }] }).check(), /记录待核验/);
  });
}
