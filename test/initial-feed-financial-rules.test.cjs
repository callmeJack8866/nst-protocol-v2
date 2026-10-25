require('ts-node/register');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Interface, parseEther } = require('ethers');
// The frontend is ESM; bundle this utility without changing its package boundary.
const path = require('path');
const Module = require('module');
const utilityFile = path.resolve(__dirname, '../frontend/src/utils/initialFeedFinancialRules.ts');
const built = require('../frontend/node_modules/esbuild').buildSync({
  entryPoints: [utilityFile], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['ethers'],
});
const utility = new Module(utilityFile, module);
utility.filename = utilityFile; utility.paths = Module._nodeModulePaths(path.dirname(utilityFile));
utility._compile(built.outputFiles[0].text, utilityFile);
const { calculateInitialPriceRejection, readInitialFeedFinancialRules } = utility.exports;
const { parseFundingReceipt } = require('../.tmp-deploy/initial-price-refusal-20261005/backend/src/services/nst-funding-parser.ts');
const definition = require('../.tmp-deploy/funding-ledger-20261003/backend/src/services/nst-funding-abi.json');

test('seller guarantee 10 USDT produces 0.15 fee and 9.85 refund, not 1.5% of notional', () => {
  assert.deepEqual(calculateInitialPriceRejection(parseEther('10'), 150n), {
    margin: parseEther('10'), fee: parseEther('.15'), refund: parseEther('9.85'),
  });
  assert.deepEqual(calculateInitialPriceRejection(0n, 150n), { margin: 0n, fee: 0n, refund: 0n });
  const tiny = calculateInitialPriceRejection(99n, 150n);
  assert.equal(tiny.fee, 1n); assert.equal(tiny.refund, 98n);
  assert.throws(() => calculateInitialPriceRejection(-1n, 150n));
  assert.throws(() => calculateInitialPriceRejection(1n, 10001n));
});

const addresses = {
  OptionsCore: '0x0000000000000000000000000000000000000001',
  OptionsSettlement: '0x0000000000000000000000000000000000000002',
  Config: '0x0000000000000000000000000000000000000003',
};
function fixtureProvider(timeoutRate = 0n, oldQuote = false) {
  const core = new Interface(['function quoteModule() view returns(address)']);
  const settlement = new Interface(['function initialFeedTimeoutPenaltyRateBp() view returns(uint256)']);
  const config = new Interface(['function initialFeedDeadline() view returns(uint256)']);
  const quote = new Interface(['function initialPriceRejectionPenaltyRateBp() view returns(uint256)']);
  const calls = [];
  return { calls, getBlock: async () => ({ number: 123 }), call: async tx => {
    calls.push(tx); assert.equal(tx.blockTag, 123);
    if (tx.to === addresses.OptionsCore) return core.encodeFunctionResult('quoteModule', ['0x0000000000000000000000000000000000000004']);
    if (tx.to === addresses.OptionsSettlement) return settlement.encodeFunctionResult('initialFeedTimeoutPenaltyRateBp', [timeoutRate]);
    if (tx.to === addresses.Config) return config.encodeFunctionResult('initialFeedDeadline', [600]);
    if (oldQuote) return '0x';
    return quote.encodeFunctionResult('initialPriceRejectionPenaltyRateBp', [150]);
  } };
}
test('financial rules come from deployed modules at one block, not obsolete Config 500bp', async () => {
  const provider = fixtureProvider();
  assert.deepEqual(await readInitialFeedFinancialRules(addresses, provider), {
    deadlineSeconds: 600, timeoutPenaltyRateBp: 0, rejectionPenaltyRateBp: 150,
  });
  assert.equal(provider.calls.length, 4);
});
test('old timeout or quote implementations fail explicitly without guessing a charge', async () => {
  await assert.rejects(readInitialFeedFinancialRules(addresses, fixtureProvider(500n)), /旧超时扣罚/);
  await assert.rejects(readInitialFeedFinancialRules(addresses, fixtureProvider(0n, true)));
});

function refusalReceipt(fromSeller = true) {
  const a = definition.addresses;
  const interfaces = Object.fromEntries(Object.entries(definition.abi).map(([name, abi]) => [name, new Interface(abi)]));
  const buyer = '0x0000000000000000000000000000000000000005';
  const seller = '0x0000000000000000000000000000000000000006';
  const coreLog = interfaces.core.encodeEventLog(interfaces.core.getEvent('TradeRejectedAfterInitialFeed'), [216, buyer, seller, 0, parseEther('9.85'), 1000]);
  const feeLog = interfaces.vault.encodeEventLog(interfaces.vault.getEvent('FeeCollected'), [a.token, parseEther('.15'), 'penalty', 1000]);
  const receipt = { status: 1, hash: '0xfixture', blockNumber: 1, logs: [
    { ...coreLog, address: a.core, index: 0 }, { ...feeLog, address: a.vault, index: 1 },
  ] };
  const transaction = { to: a.core, from: fromSeller ? seller : buyer,
    data: new Interface(['function rejectTradeAfterInitialFeed(uint256)']).encodeFunctionData('rejectTradeAfterInitialFeed', [216]) };
  return { orderId: 216, receipt, transaction, order: { buyer, seller: '0x0000000000000000000000000000000000000000' }, interfaces, addresses: a, seller, buyer };
}
test('confirmed refusal fee is assigned to event seller even after RFQ seller has been cleared', () => {
  const fixture = refusalReceipt();
  const parsed = parseFundingReceipt(fixture);
  const fee = parsed.rows.find(row => row.feeName === 'initial_price_rejection');
  assert.ok(fee); assert.equal(fee.category, 'penalty'); assert.equal(fee.payer, fixture.seller);
  assert.equal(fee.amount, parseEther('.15').toString()); assert.equal(parsed.unresolved.length, 0);
  assert.equal(parsed.rows.filter(row => row.payer === fixture.buyer).length, 0);
});
test('receipt alone does not invent seller liability for a different sender', () => {
  const parsed = parseFundingReceipt(refusalReceipt(false));
  assert.ok(parsed.unresolved.includes('Unattributed penalty'));
  assert.equal(parsed.rows.filter(row => row.category === 'penalty').length, 0);
});
