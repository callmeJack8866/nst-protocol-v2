const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { test } = require('node:test');
const req = createRequire(path.resolve('frontend/package.json'));
const ts = req('typescript');
const sourceRoot = process.env.WALLET_CANCEL_SOURCE_ROOT || '.';
const read = file => fs.readFileSync(path.join(sourceRoot, 'frontend/src', file), 'utf8');
const baseline = process.argv.includes('--baseline');
const expected = '你已取消签名，本次操作未提交';
const raw = { code: 4001, message: 'MetaMask Tx Signature: User denied transaction signature.', data: { location: 'confirmation', cause: null } };
const account = '0x000000000000000000000000000000000000b036';
const txHash = '0x' + 'a'.repeat(64), receipt = { status: 1, hash: txHash };
const noop = () => {};
const optionsNames = ['cancelBuyerRFQ', 'cancelSellerOrder', 'cancelQuote', 'cancelOrderDueToFeedTimeout'];
const transpile = text => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
function compile(text, deps) {
  return new Function(...Object.keys(deps), transpile(text))(...Object.values(deps));
}
function pick(file, names) {
  const tree = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = new Map();
  function walk(n) {
    if (ts.isFunctionDeclaration(n) && names.includes(n.name?.text)) found.set(n.name.text, n.getText(tree));
    if (ts.isVariableDeclaration(n) && names.includes(n.name.getText(tree))) found.set(n.name.getText(tree), 'const ' + n.getText(tree) + ';');
    ts.forEachChild(n, walk);
  }
  walk(tree);
  return names.map(n => { assert.ok(found.has(n), n); return found.get(n); }).join('\n');
}
const wallet = baseline ? {} : compile(read('utils/walletSignature.ts') + '\nreturn exports;', { exports: {} });

function harness({ rejected, waitError, preflightError, quote = false, seller = false } = {}) {
  const calls = [], toasts = [], errors = [], working = [], result = [], targets = [], submissions = [];
  const order = { orderId: 268, buyer: account, status: 1, createdAt: 100, sellerQuotePending: quote, quoteId: 169 };
  const activeQuote = { quoteId: 169, status: 0, expiresAt: 10_000, createdAt: 110, seller: account };
  const send = action => async id => {
    calls.push(['wallet', action, id]);
    if (rejected !== undefined) throw rejected;
    return { hash: txHash, wait: async () => {
      calls.push(['wait', action]);
      if (waitError !== undefined) throw waitError;
      return receipt;
    } };
  };
  const optionsCore = {
    cancelRFQ: send('rfq'), cancelSellerOrder: send('seller-order'), cancelQuote: send('quote'),
    getOrder: async () => ({ status: 2 }),
  };
  const opts = compile(pick('hooks/useContracts.ts', optionsNames) + '\nreturn {' + optionsNames.join(',') + '};', {
    ...wallet, useCallback: callback => callback, optionsCore, setLoading: noop, setError: v => errors.push(v),
    getRuntimeContracts: async () => ({
      optionsCore, optionsSettlement: { cancelOrderDueToFeedTimeout: send('timeout-refund') },
    }),
    readResultNumber: (o, key) => Number(o[key]),
    errorText: err => err?.message || '',
    getReadableContractError: err => err?.message || '读取交易结果失败',
  });
  const state = { current: false };
  const refresh = () => calls.push(['refresh-orders']);
  const deps = {
    ...wallet, ...opts, account, chainId: 97, TARGET_CHAIN_ID: 97,
    cancelTarget: { order, isSellerOrder: seller }, cancelSubmitInFlight: state, currentTime: 120,
    setCancelTarget: t => targets.push(t), setWorkingOrderId: id => working.push(id),
    getOrder: async () => { if (preflightError) throw preflightError; return order; },
    getQuotesForOrder: async () => [activeQuote], isSellerQuoteExpired: () => false,
    isOpenOrderExpired: () => false, isCancelStillAvailable: () => true,
    showToast: (...args) => toasts.push(args), showCancellationResult: (...args) => result.push(args),
    refreshOrders: refresh, navigate: () => calls.push(['navigate']), serializeOrderForRepublish: o => o, getReissuedExpiry: () => 1000,
    window: { confirm: () => true }, getContractAddresses: () => ({}),
    readProvider: { getBlock: async () => ({ timestamp: 500 }) },
    readInitialFeedFinancialRules: async () => ({ deadlineSeconds: 100 }),
    isInitialFeedTimeoutEligible: () => true,
  };
  const mineNames = ['getCancelErrorMessage', 'handleCancelOrder', 'republishBuyerRFQ', 'republishSellerOrder', 'handleCancelInitialFeedTimeout'];
  const mine = compile(pick('pages/MyOrders.tsx', mineNames) + '\nreturn {' + mineNames.join(',') + '};', deps);
  const hallNames = ['getQuoteSubmitErrorMessage', 'cancelCurrentQuote', 'submitSelectedQuote'];
  const hall = compile(pick('pages/BuyerHall.tsx', hallNames) + '\nreturn {' + hallNames.join(',') + '};', {
    ...deps, selectedRFQ: { ...order, buyer: '0x00000000000000000000000000000000000010f4', maxPremiumRate: 500 },
    quoteForm: { premiumRate: '4.95', marginRate: '10', overnightRateBp: '0', profitShareRate: '0', liquidationRule: 0 },
    provider: {}, nowTimestamp: 120, setQuoteConfirmOpen: noop, setReplacementCancelled: noop, setSubmitting: noop, setCancellingQuoteId: noop,
    replacementTarget: null, replacementCancelled: false, replacementSubmitting: { current: false },
    isMarketListingExpired: () => false, getPremiumRateLimitError: () => '', minAllowedMarginRateBp: 1000, quoteConfirmed: true,
    getActiveQuoteFromAccount: () => activeQuote,
    setSubmitError: error => submissions.push(error), setDetailQuotesRefreshKey: () => calls.push(['refresh-detail']),
    loadRFQs: async () => calls.push(['refresh-hall']),
    requireTradingChannel: async () => calls.push(['binding-preflight']),
    getQuoteSubmissionRoute: () => { throw Error('The replacement quote must not start after a declined cancellation'); },
  });
  return { order, opts, mine, hall, toasts, errors, result, state, targets, working, calls, submissions };
}

if (baseline) {
  (async () => {
    const direct = harness({ rejected: raw });
    await direct.mine.handleCancelOrder();
    assert.deepEqual(direct.toasts, [['error', raw.message]]);
    assert.deepEqual(direct.calls, [['wallet', 'rfq', 268], ['refresh-orders']]);
    const bare = harness({ quote: true, rejected: new Error('rejected') });
    await bare.mine.handleCancelOrder();
    assert.deepEqual(bare.toasts, [['error', 'rejected']]);
    const hall = harness({ rejected: raw });
    assert.equal(await hall.hall.cancelCurrentQuote(hall.order), false);
    assert.deepEqual(hall.toasts, [['error', '取消报价失败，请稍后重试。']]);
    console.log('BASELINE raw 4001 leaks MetaMask English; bare rejected leaks "rejected"; Buyer Hall does not share the same message.');
  })().catch(error => { console.error(error); process.exitCode = 1; });
} else {
  const { requestWalletSignature, WalletSignatureCancelledError } = wallet;
  test('normalizes direct and wrapped MetaMask/ethers wallet rejection exactly once and preserves the original cause', async () => {
    const { BrowserProvider } = req('ethers');
    const localOnly = new BrowserProvider({ request: async () => { throw Error('Unexpected external request'); } });
    const parsed = localOnly.getRpcError(
      { id: 1, jsonrpc: '2.0', method: 'eth_sendTransaction', params: [{ from: account }] },
      { id: 1, error: raw },
    );
    assert.equal(parsed.code, 'ACTION_REJECTED');
    localOnly.destroy();
    const cyclic = { error: raw }; cyclic.cause = cyclic;
    for (const e of [
      raw, { code: '4001', message: '拒绝' }, parsed, cyclic, new Error('rejected'),
      { code: 'ACTION_REJECTED', reason: 'rejected' }, { shortMessage: 'User denied transaction signature.' },
      { code: 'UNKNOWN_ERROR', info: { error: { data: { originalError: raw } } } },
      new Error('wallet returned an error', { cause: raw }),
    ]) {
      let sends = 0;
      await assert.rejects(requestWalletSignature(async () => { sends++; throw e; }), err => {
        assert.ok(err instanceof WalletSignatureCancelledError);
        assert.equal(err.message, expected);
        assert.equal(err.cause, e);
        return true;
      });
      assert.equal(sends, 1);
    }
  });
  test('network, pending, contract reverts, and transaction replacements are never shown as unsent wallet denials', async () => {
    for (const e of [
      Error('could not coalesce error (limit exceeded) for block 4001'),
      { code: -32005, message: 'request rejected by RPC rate limiter' },
      { code: 'ACTION_REJECTED', reason: 'pending' }, { code: 'ACTION_REJECTED', reason: 'expired' },
      { code: 'CALL_EXCEPTION', message: 'execution reverted: user rejected action', info: { error: raw } },
      { code: 'TRANSACTION_REPLACED', reason: 'cancelled', receipt }, { ...raw, transactionHash: txHash },
    ]) {
      await assert.rejects(requestWalletSignature(async () => { throw e; }), actual => actual === e);
    }
  });
  for (const [label, flags, action, id] of [
    ['buyer RFQ', {}, 'rfq', 268], ['public seller order', { seller: true }, 'seller-order', 268],
    ['seller quote', { quote: true }, 'quote', 169],
  ]) {
    test('My Orders ' + label + ': rejected signature closes pending UI with no receipt, refund view or refresh', async () => {
      const h = harness({ ...flags, rejected: raw });
      await h.mine.handleCancelOrder();
      assert.deepEqual(h.toasts, [['info', expected]]);
      assert.deepEqual(h.calls, [['wallet', action, id]]);
      assert.deepEqual(h.result, []);
      assert.deepEqual(h.targets, [null]);
      assert.deepEqual(h.working, [268, null]);
      assert.equal(h.state.current, false);
      assert.equal(h.errors.at(-1), expected);
    });
  }
  test('Buyer Hall standalone cancellation and re-quote cancellation use the same denial message, no new quote or refresh', async () => {
    const h = harness({ rejected: raw });
    assert.equal(await h.hall.cancelCurrentQuote(h.order), false);
    assert.deepEqual(h.toasts, [['info', expected]]);
    assert.deepEqual(h.calls, [['wallet', 'quote', 169]]);
    assert.deepEqual(h.submissions, ['']);
    const replacement = harness({ rejected: raw });
    await replacement.hall.submitSelectedQuote(true);
    assert.deepEqual(replacement.toasts, [['info', expected]]);
    assert.deepEqual(replacement.calls, [['binding-preflight'], ['wallet', 'quote', 169]]);
  });
  test('republish and initial-feed timeout cancellation stop cleanly with the shared wallet message', async () => {
    for (const [handler, action] of [
      ['republishBuyerRFQ', 'rfq'], ['republishSellerOrder', 'seller-order'], ['handleCancelInitialFeedTimeout', 'timeout-refund'],
    ]) {
      const h = harness({ rejected: raw });
      await h.mine[handler](h.order);
      assert.deepEqual(h.toasts, [['info', expected]]);
      assert.deepEqual(h.calls, [['wallet', action, 268]]);
      assert.deepEqual(h.working, [268, null]);
    }
  });
  test('confirmed cancellation still opens the receipt-based result and refreshes; preflight and receipt failures do not show denial', async () => {
    const success = harness({ quote: true });
    await success.mine.handleCancelOrder();
    assert.deepEqual(success.calls, [['wallet', 'quote', 169], ['wait', 'quote'], ['refresh-orders']]);
    assert.deepEqual(success.toasts, [['success', '报价已取消']]);
    assert.equal(success.result[0][0], receipt);
    for (const [scenario, calls] of [
      [{ preflightError: Error('RPC 429') }, [['refresh-orders']]],
      [{ waitError: Object.assign(Error('wallet returned 4001 while reading receipt'), raw) }, [['wallet', 'rfq', 268], ['wait', 'rfq'], ['refresh-orders']]],
    ]) {
      const failure = harness(scenario);
      await failure.mine.handleCancelOrder();
      assert.equal(failure.toasts[0][0], 'error');
      assert.notEqual(failure.toasts[0][1], expected);
      assert.deepEqual(failure.calls, calls);
      assert.deepEqual(failure.result, []);
    }
  });
}
