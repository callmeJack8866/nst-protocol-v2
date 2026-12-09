/* Read-only: compare the two deployed NST quote-entry paths against one historical quote. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../..');
const release = path.join(root, '.tmp-deploy/buyer-quote-read-20261208');
const baseline = JSON.parse(fs.readFileSync(path.join(release, 'verification.json'), 'utf8'));
const frontRequire = createRequire(path.join(root, 'frontend/package.json'));
const ts = frontRequire('typescript');
const { Contract, FetchRequest, JsonRpcProvider } = frontRequire('ethers');
const chainId = 97, orderId = 268, quoteId = 169, createdAt = 1796421123;
const primary = 'https://data-seed-prebsc-1-s1.bnbchain.org:8545/';
const secondary = 'https://bsc-testnet-rpc.publicnode.com';
const submitHash = '0xf3162754df2e58e34b480b4b2ff93a64f1bcf9fe81c4f3a2e69802602230d09a';
const pinned = baseline.order268HistoricalEvidence.block;
const origin = 'https://165.154.40.91/nst/';
const report = {
  scope: 'Same RFQ in Buyer Hall detail vs My Orders with controlled RPC failure, historical state and local transaction spies.',
  command: [process.execPath, ...process.argv.slice(1)], cwd: process.cwd(), chainId, orderId, quoteId,
  writeMethods: [], actualWalletRequests: 0, actualTransactions: 0, calls: [], commands: [],
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const source = file => fs.readFileSync(path.join(release, 'modified', 'frontend', 'src', file), 'utf8');
const transpile = code => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
function compile(code, vars) {
  return new Function(...Object.keys(vars), transpile(code))(...Object.values(vars));
}
function pick(code, names) {
  const tree = ts.createSourceFile('source.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const picked = new Map();
  function visit(node) {
    if (ts.isVariableDeclaration(node) && names.includes(node.name.getText(tree))) {
      picked.set(node.name.getText(tree), 'const ' + node.getText(tree) + ';');
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return names.map(name => {
    assert.ok(picked.has(name), name);
    return picked.get(name);
  }).join('\n');
}
function load(file) {
  const exports = {};
  compile(source(file), { exports, require: frontRequire });
  return exports;
}
const moneyQuote = q => ({
  quoteId: Number(q.quoteId), status: Number(q.status), premiumRateBp: Number(q.premiumRate),
  marginRateBp: Number(q.marginRate), createdAt: Number(q.createdAt), expiresAt: Number(q.expiresAt),
});
function run(label, command, args) {
  const p = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 45000, maxBuffer: 4 * 1024 * 1024 });
  report.commands.push({ label, command, args, status: p.status, stdout: p.stdout || '', stderr: p.stderr || '' });
  assert.equal(p.status, 0, p.error?.message || p.stderr);
  return p.stdout;
}
function verifyPublicRelease() {
  const expected = baseline.manifest.find(f => /^assets\/index-.*\.js$/.test(f.file));
  assert.ok(baseline.verified && expected);
  const files = ['buyer-hall', 'orders'].map(route => ({
    route,
    body: run('GET ' + route, 'curl.exe', ['--noproxy', '*', '-fsS', '--compressed', '--max-time', '15', origin + route]),
  }));
  for (const { body } of files) assert.ok(body.includes(expected.file));
  const asset = path.join(__dirname, path.basename(expected.file));
  run('GET deployed JS', 'curl.exe', ['--noproxy', '*', '-fsS', '--compressed', '--max-time', '30', '-o', asset, origin + expected.file]);
  assert.equal(sha(fs.readFileSync(asset)), expected.sha256);
  report.publicRelease = { routes: files.map(x => x.route), ...expected };
}
async function historicalProof() {
  const coreAddress = require('../../deployed-addresses.bscTestnet.uups.json').OptionsCore;
  const abi = require('../../services/trade-alerts/src/generated/abi.json').core;
  const createProvider = endpoint => {
    const fetch = new FetchRequest(endpoint);
    fetch.timeout = 6500;
    fetch.setThrottleParams({ maxAttempts: 1 });
    return new JsonRpcProvider(fetch, chainId, { staticNetwork: true, batchMaxCount: 1 });
  };
  const provider = createProvider(primary), endProvider = createProvider(secondary);
  const core = new Contract(coreAddress, abi, provider), endCore = core.connect(endProvider);
  const read = async (endpoint, method, input, work) => {
    assert.ok(report.calls.length < 8, 'RPC_READ_BUDGET');
    const start = Date.now(), row = { endpoint, method, input };
    report.calls.push(row);
    try {
      const output = await work();
      row.output = output;
      row.ok = true;
      return output;
    } catch (error) {
      row.ok = false;
      row.error = error.info?.error?.message || error.shortMessage || error.message;
      throw error;
    } finally {
      row.elapsedMs = Date.now() - start;
    }
  };
  try {
    const networks = await Promise.all([
      read(primary, 'eth_chainId', [], () => provider.send('eth_chainId', [])),
      read(secondary, 'eth_chainId', [], () => endProvider.send('eth_chainId', [])),
    ]);
    assert.deepEqual(networks.map(Number), [chainId, chainId]);
    const event = await read(primary, 'eth_getTransactionReceipt', [submitHash], async () => {
      const receipt = await provider.getTransactionReceipt(submitHash);
      assert.equal(receipt?.status, 1);
      assert.equal(receipt?.to.toLowerCase(), coreAddress.toLowerCase());
      const hits = receipt.logs.filter(l => l.address.toLowerCase() === coreAddress.toLowerCase())
        .map(l => core.interface.parseLog(l))
        .filter(l => l?.name === 'QuoteSubmitted' && Number(l.args.orderId) === orderId && Number(l.args.quoteId) === quoteId);
      assert.equal(hits.length, 1);
      return { hash: receipt.hash, block: receipt.blockNumber, receiptStatus: receipt.status,
        timestamp: Number(hits[0].args.timestamp), premiumRateBp: Number(hits[0].args.premiumRate) };
    });
    assert.equal(event.timestamp, createdAt);
    assert.equal(event.premiumRateBp, 495);
    let rawOrder, rawQuotes;
    const [endOrder, endQuotes, latestQuotes] = await Promise.all([
      read(secondary, 'eth_call: getOrder', [orderId, pinned], async () => {
        rawOrder = await endCore.getOrder(orderId, { blockTag: pinned });
        return { orderId: Number(rawOrder.orderId), status: Number(rawOrder.status) };
      }),
      read(secondary, 'eth_call: getQuotes', [orderId, pinned], async () => {
        rawQuotes = await endCore.getQuotes(orderId, { blockTag: pinned });
        return rawQuotes.map(moneyQuote);
      }),
      read(primary, 'eth_call: getQuotes', [orderId, 'latest'], async () => (await core.getQuotes(orderId)).map(moneyQuote)),
    ]);
    assert.deepEqual(endOrder, { orderId, status: 10 });
    assert.deepEqual(endQuotes.map(q => [q.quoteId, q.status]), [[168, 4], [169, 2]]);
    assert.deepEqual(endQuotes, latestQuotes);
    report.history = { event, laterBlock: pinned, endOrder, endQuotes, coreAddress, latestMatched: true,
      historicalStateNote: 'Historical receipt verified; the active quote in the replay is a controlled fixture reconstructed from the mined quote fields, not an archive state read.' };
    const historicalQuotes = rawQuotes.map(q => ({ ...q.toObject(), status: Number(q.quoteId) === quoteId ? 0n : q.status }));
    const historicalOrder = { ...rawOrder.toObject(), status: 1n };
    return { historicalQuotes, historicalOrder };
  } finally {
    provider.destroy();
    endProvider.destroy();
  }
}

async function compareReadPaths(rawQuotes) {
  const useContracts = source('hooks/useContracts.ts');
  const hall = source('pages/BuyerHall.tsx');
  const mine = source('pages/MyOrders.tsx');
  assert.match(hall, /withTimeout\(getQuotesForOrder\(orderId\), '订单报价读取'\)/);
  assert.match(mine, /quotes: await getQuotesForOrder\(orderId, true\)/);
  assert.match(useContracts, /const readOptionsCore = listRead \? orderListCore : readCore/);
  assert.match(useContracts, /getOrder = useCallback[\s\S]*?listRead \? orderListCore : readCore/);
  const { createOrderListRunner } = load('services/orderListRpc.ts');
  const { createBuyerQuoteScheduler, BUYER_QUOTE_REFRESH_MS } = load('utils/buyerQuoteScheduler.ts');
  const { getBuyerQuoteRead } = load('utils/buyerQuoteRead.ts');
  const tried = [];
  const sharedPool = createOrderListRunner(chainId, ['primary', 'fallback'].map(node => ({
    chainId: async () => chainId,
    call: async tx => {
      tried.push([node, tx.data]);
      throw Object.assign(Error('mock only: 429 Too Many Requests'), { code: 429 });
    },
  })));
  // The same runner is used by getOrder(..., true) and getQuotesForOrder(..., true).
  await assert.rejects(sharedPool.call({ data: '0x01' }), /ORDER_LIST_RPC_UNAVAILABLE/);
  assert.deepEqual(tried, [['primary', '0x01'], ['fallback', '0x01']]);
  let directReads = 0;
  const getQuotes = compile(pick(useContracts, [
    'readResultField', 'readResultNumber', 'readResultBigInt', 'readResultAddress', 'errorText',
    'LEGACY_QUOTE_ENUM_PANIC_DATA', 'QUOTE_TIMESTAMP_MIN', 'QUOTE_TIMESTAMP_MAX', 'QUOTE_RATE_MAX',
    'QUOTE_MARGIN_CALL_DEADLINE_MAX', 'isLegacyQuoteDecodeError', 'isTransientRpcReadError',
    'isSaneQuoteResult', 'readQuotesSafely', 'getQuotesForOrder',
  ]) + '\nreturn getQuotesForOrder;', {
    useCallback: fn => fn, ZERO_ADDRESS: '0x0000000000000000000000000000000000000000',
    readCore: { getQuotes: async () => { directReads++; return rawQuotes; } },
    orderListCore: { getQuotes: async () => sharedPool.call({ data: '0x02' }) },
    readQuoteMeta: async () => ({}), window: { setTimeout }, console: { error() {} },
  });
  let result;
  const ready = new Promise(resolve => { result = resolve; });
  const scheduler = createBuyerQuoteScheduler({
    now: () => createdAt * 1000, isVisible: () => true,
    read: id => getQuotes(id, true),
    onRead: (_, data) => result({ data }), onError: (_, error) => result({ error: error.message }),
  });
  scheduler.update([{ orderId, cycle: 'inquiry', expiresAt: (createdAt + 900) * 1000 }]);
  const [mineResult, hallQuotes] = await Promise.all([ready, getQuotes(orderId)]);
  scheduler.stop();
  assert.deepEqual(mineResult, { error: 'ORDER_LIST_RPC_UNAVAILABLE' });
  assert.equal(tried.filter(([, selector]) => selector === '0x02').length, 0);
  assert.equal(directReads, 1);
  const valid = hallQuotes.filter(q => q.status === 0 && q.expiresAt > createdAt);
  assert.deepEqual(valid.map(q => q.quoteId), [quoteId]);
  report.controlledRead = {
    injectedCondition: 'Two order-list RPC sources returned controlled 429 on a different base order read; direct provider healthy.',
    sharedPoolCalls: tried, mineFreshSnapshot: getBuyerQuoteRead('error', false, 0),
    mineCachedSnapshot: getBuyerQuoteRead('error', true, 1), hallCapacity: `${valid.length}/5`,
    hallQuote: moneyQuote(valid[0]), hallDirectReads: directReads, buyerListFreshIntervalMs: BUYER_QUOTE_REFRESH_MS,
  };
  return valid[0];
}

async function comparePreflight(orderRaw, activeQuote) {
  const hall = source('pages/BuyerHall.tsx'), mine = source('pages/MyOrders.tsx');
  const order = { orderId, buyer: orderRaw.buyer, status: Number(orderRaw.status), notionalUSDT: orderRaw.notionalUSDT, buyerPremiumReserve: orderRaw.buyerPremiumReserve };
  const clock = { now: () => createdAt * 1000 }, out = [];
  const noop = () => {};
  for (const [entry, file, handler] of [
    ['买方大厅', hall, 'acceptQuoteFromDetail'],
    ['我的订单', mine, 'handleAcceptQuote'],
  ]) {
    for (const scenario of ['active', 'cancelledQuote', 'quoteMissing', 'quoteExpired', 'orderCancelled', 'readFailure']) {
      const rpc = [], stages = [];
      const isActive = (q, now) => q.status === 0 && now < q.expiresAt;
      const vars = {
        Date: clock, setTimeout, clearTimeout, detailRFQ: order, account: order.buyer, chainId, targetChain: { chainId },
        activeOrdersAccountRef: { current: `${chainId}:${order.buyer.toLowerCase()}` }, acceptInFlight: { current: false },
        isSameAddress: (a, b) => a.toLowerCase() === b.toLowerCase(), isMarketListingExpired: () => false,
        getStatusValue: o => o.status, isOpenBuyerQuotePhase: s => s === 0 || s === 1, isOpenOrderExpired: () => false,
        isActiveQuote: isActive, currentTime: createdAt, ORDER_STATUS: { RFQ_CREATED: 0, QUOTING: 1 },
        lockQuoteOperation: () => true, unlockQuoteOperation: noop, setAcceptProgress: noop, setAcceptRetry: noop,
        setDetailQuotesError: noop, setAcceptingQuoteId: noop, setWorkingOrderId: noop, setBuyerOrders: noop,
        setDetailQuotesRefreshKey: noop, closeDetailDialog: noop, loadRFQs: noop, refreshOrders: noop, showToast: noop,
        prepareQuoteStep: work => work, withTimeout: work => work, readBuyerQuoteAcceptance: () => null,
        getContractAddresses: () => ({ OptionsCore: report.history.coreAddress }), acceptedBuyerBlocks: { current: new Map() },
        getOrder: async (...args) => {
          rpc.push(['getOrder', ...args]);
          return { ...order, status: scenario === 'orderCancelled' ? 10 : order.status };
        },
        getQuotesForOrder: async (...args) => {
          rpc.push(['getQuotesForOrder', ...args]);
          if (scenario === 'readFailure') throw Error('READ_FAILED');
          if (scenario === 'quoteMissing') return [];
          return [{ ...activeQuote, status: scenario === 'cancelledQuote' ? 4 : 0,
            expiresAt: scenario === 'quoteExpired' ? createdAt : activeQuote.expiresAt }];
        },
        acceptQuote: async id => { stages.push(['mockAcceptQuote', id]); return { status: 1 }; },
      };
      const invoke = compile(pick(file, [handler]) + '\nreturn ' + handler + ';', vars);
      await (handler === 'acceptQuoteFromDetail' ? invoke(activeQuote) : invoke(order, activeQuote));
      assert.deepEqual(rpc, [['getOrder', orderId], ['getQuotesForOrder', orderId]]);
      assert.deepEqual(stages, scenario === 'active' ? [['mockAcceptQuote', quoteId]] : [], entry + ' ' + scenario);
      out.push({ entry, scenario, rpc, spyCalls: stages });
    }
  }
  report.acceptancePreflight = out;
}

(async () => {
  verifyPublicRelease();
  const { historicalQuotes, historicalOrder } = await historicalProof();
  const quote = await compareReadPaths(historicalQuotes);
  await comparePreflight(historicalOrder, quote);
  run('Existing entry regressions', process.execPath, ['--test', 'test/buyer-hall-quotes.test.cjs', 'test/buyer-quote-sync.test.cjs', 'test/buyer-accepted-phase.test.cjs', 'test/order-list-rpc.test.cjs']);
  report.exitStatus = 0;
  console.log(JSON.stringify({
    publicRelease: report.publicRelease.file, historical: report.history, controlled: report.controlledRead,
    preflightScenarios: report.acceptancePreflight.length, readRequests: report.calls.length, actualTransactions: 0,
  }, null, 2));
})().catch(e => {
  report.exitStatus = 1;
  report.error = e.message;
  console.error(e);
  process.exitCode = 1;
}).finally(() => fs.writeFileSync(path.join(__dirname, 'verification.json'), JSON.stringify(report, null, 2) + '\n'));
