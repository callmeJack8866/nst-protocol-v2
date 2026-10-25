require('ts-node/register');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const utils = require('../scripts/keeper/utils.ts');
const { runInitialFeedKeeper } = require('../scripts/keeper/initialFeedKeeper.ts');

test('actual keeper: price-ready, scan/send race, repeats, configured deadline, dry run and overlap', async () => {
  const original = { ...utils };
  const oldDryRun = process.env.KEEPER_DRY_RUN;
  const logs = [];
  let order, reads, sends, simulations, deadline, callbackOnRecheck, chainId, penalty;
  const reset = () => { order = { status: 3n, matchedAt: 1000n, strikePrice: 0n, seller: 'SELLER', buyer: 'BUYER', notionalUSDT: 100n }; reads = 0; sends = 0; simulations = 0; deadline = 600n; callbackOnRecheck = false; chainId = 97n; penalty = 0n; delete process.env.KEEPER_DRY_RUN; };
  const cancel = async () => { sends++; order = { ...order, status: 10n }; return { wait: async () => ({ status: 1, hash: 'fixture-cancellation' }) }; };
  cancel.staticCall = async () => { simulations++; };
  try {
    utils.getProvider = () => ({ getNetwork: async () => ({ chainId }), getBlock: async () => ({ number: 10, timestamp: 1700 }) });
    utils.getConfig = () => ({ initialFeedDeadline: async () => deadline, initialFeedPenaltyRate: async () => 500n });
    utils.getOptionsCore = () => ({ nextOrderId: async () => 2n, getInitialWindowDeadlines: async () => [order.initialFeedExpiresAt || 0n, order.sellerConfirmationExpiresAt || 0n], getOrder: async () => { reads++; if (callbackOnRecheck && reads > 1) order = { ...order, status: 2n, strikePrice: 680n }; return { ...order, toObject: () => ({ ...order }) }; } });
    utils.getOptionsSettlement = () => ({ cancelOrderDueToFeedTimeout: cancel, initialFeedTimeoutPenaltyRateBp: async () => penalty });
    utils.log = (...args) => logs.push(args);
    reset(); order = { ...order, status: 2n, strikePrice: 680n };
    await runInitialFeedKeeper(); assert.equal(sends, 0); assert.equal(simulations, 0);
    reset(); callbackOnRecheck = true;
    await runInitialFeedKeeper(); assert.equal(reads, 2); assert.equal(sends, 0); assert.equal(simulations, 0);
    reset(); await runInitialFeedKeeper(); await runInitialFeedKeeper();
    assert.equal(sends, 1); assert.equal(simulations, 1);
    reset(); deadline = 900n;
    await runInitialFeedKeeper(); assert.equal(sends, 0);
    reset(); process.env.KEEPER_DRY_RUN = 'true';
    await runInitialFeedKeeper(); assert.equal(sends, 0); assert.equal(simulations, 1);
    reset(); chainId = 56n;
    await runInitialFeedKeeper(); assert.equal(sends, 0); assert.equal(reads, 0);
    reset(); await Promise.all([runInitialFeedKeeper(), runInitialFeedKeeper()]);
    assert.equal(sends, 1); assert.ok(logs.some(args => String(args[1]).includes('already in progress')));
    reset(); penalty = 500n;
    await runInitialFeedKeeper(); assert.equal(sends, 0); assert.equal(simulations, 0);
    reset(); order = { ...order, status: 2n, strikePrice: 680n, initialFeedExpiresAt: 1600n, sellerConfirmationExpiresAt: 1700n };
    await runInitialFeedKeeper(); await runInitialFeedKeeper(); assert.equal(sends, 1); assert.equal(simulations, 1);
    reset(); order = { ...order, status: 2n, strikePrice: 680n, initialFeedExpiresAt: 1600n, sellerConfirmationExpiresAt: 2200n };
    await runInitialFeedKeeper(); assert.equal(sends, 0);
  } finally {
    Object.assign(utils, original);
    if (oldDryRun === undefined) delete process.env.KEEPER_DRY_RUN; else process.env.KEEPER_DRY_RUN = oldDryRun;
  }
});
