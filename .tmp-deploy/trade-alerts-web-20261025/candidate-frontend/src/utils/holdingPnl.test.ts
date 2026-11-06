import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateHoldingFeeBreakdown, calculateHoldingNetPnl } from './holdingPnl.ts';

const buyer = '0x1111111111111111111111111111111111111111';
const seller = '0x2222222222222222222222222222222222222222';
const platform = '0x3333333333333333333333333333333333333333';
const txHash = '0x' + 'a'.repeat(64);
const input = { side: 'buyer' as const, wallet: buyer, premium: 51, escrow: 51, released: 0,
  accountingAvailable: true, recordsComplete: true, records: [] };
const fee = (payer: string, amount: number, logIndex = 1) => ({ category: 'fee' as const,
  label: '协议费', amount, payer, receiver: platform, txHash, logIndex });

test('51 premium and 2 actual fees are separate: buyer expense 53, not premium 53', () => {
  const funds = calculateHoldingFeeBreakdown({ ...input, records: [fee(buyer, 2)] });
  assert.equal(funds.premium, 51);
  assert.equal(funds.premiumStatus, '已锁定');
  assert.equal(funds.feeExpense, 2);
  assert.equal(funds.outgoing, 53);
  assert.equal(calculateHoldingNetPnl(0, funds), -53);
});
test('seller pending premium is income; buyer fees are not charged to seller', () => {
  const funds = calculateHoldingFeeBreakdown({ ...input, side: 'seller', wallet: seller,
    records: [fee(buyer, 2), fee(seller, 1, 2)] });
  assert.equal(funds.premiumStatus, '待收取');
  assert.equal(funds.feeExpense, 1);
  assert.equal(funds.incoming, 51);
  assert.equal(funds.outgoing, 1);
  assert.equal(calculateHoldingNetPnl(-0.18, funds), 49.82);
});
test('release proves buyer payment, but not seller wallet arrival', () => {
  const paid = { ...input, escrow: 0, released: 51 };
  assert.equal(calculateHoldingFeeBreakdown(paid).premiumStatus, '已支付');
  assert.equal(calculateHoldingFeeBreakdown({ ...paid, side: 'seller', wallet: seller }).premiumStatus, '已释放，到账待核验');
});
test('confirmed premium receipt, not order status, proves seller collected it', () => {
  const funds = calculateHoldingFeeBreakdown({ ...input, side: 'seller', wallet: seller, escrow: 0, released: 51,
    records: [{ category: 'premium_receipt', label: '期权费到账', amount: 51, payer: platform, receiver: seller, txHash, logIndex: 3 }] });
  assert.equal(funds.premiumStatus, '已收取');
  assert.equal(funds.premiumWalletReceived, 51);
  assert.equal(funds.incoming, 51);
});
test('partial release and collection expose actual components without double counting', () => {
  const funds = calculateHoldingFeeBreakdown({ ...input, side: 'seller', wallet: seller, escrow: 30, released: 21,
    records: [{ category: 'premium_receipt', label: '期权费到账', amount: 10, payer: platform, receiver: seller, txHash, logIndex: 3 }] });
  assert.equal(funds.premiumStatus, '部分释放，到账待核验');
  assert.equal(funds.premiumLocked, 30);
  assert.equal(funds.premiumReleased, 21);
  assert.equal(funds.premiumWalletReceived, 10);
  assert.equal(funds.incoming, 51);
});
test('feed and margin records are separate and never enter order PnL', () => {
  const funds = calculateHoldingFeeBreakdown({ ...input, records: [
    fee(buyer, 2),
    { ...fee(buyer, 1.5, 3), category: 'feed', label: '初始喂价' },
    { ...fee(buyer, 100, 4), category: 'margin', label: '保证金' },
  ] });
  assert.equal(funds.feedExpense, 1.5);
  assert.equal(funds.feeExpense, 2);
  assert.equal(funds.outgoing, 53);
});
test('missing historical fees and missing premium fields stay unverified, not fake zero/paid', () => {
  assert.equal(calculateHoldingFeeBreakdown({ ...input, recordsComplete: false }).verified, false);
  const legacy = calculateHoldingFeeBreakdown({ ...input, accountingAvailable: false, escrow: undefined, released: undefined });
  assert.equal(legacy.premiumStatus, '待核验');
  assert.equal(legacy.verified, false);
  assert.equal(legacy.premiumEffect, 0);
});
test('unconfirmed or wrong-wallet records and duplicate logs do not alter totals', () => {
  const funds = calculateHoldingFeeBreakdown({ ...input, wallet: buyer.toUpperCase(),
    records: [fee(buyer, 2), fee(buyer, 2), fee(seller, 7, 2), { ...fee(buyer, 9, 3), txHash: '' }] });
  assert.equal(funds.feeExpense, 2);
});
test('seller default uses only remaining locked plus actual released premium, not original nominal fee', () => {
  const funds = calculateHoldingFeeBreakdown({ ...input, side: 'seller', wallet: seller, escrow: 0, released: 20 });
  assert.equal(funds.premium, 51);
  assert.equal(funds.premiumEffect, 20);
  assert.equal(calculateHoldingNetPnl(0, funds), 20);
});
test('impossible premium accounting stays unverified', () => {
  const funds = calculateHoldingFeeBreakdown({ ...input, escrow: 53 });
  assert.equal(funds.premiumStatus, '账目待核验');
  assert.equal(funds.verified, false);
});

test('cancelled refund clears premium obligation while fees and penalty remain distinct', () => {
  const records = [{ ...fee(buyer, 4.8, 4), category: 'premium_refund' as const, payer: platform, receiver: buyer },
    { ...fee(seller, .5, 5), category: 'penalty' as const }];
  const funds = calculateHoldingFeeBreakdown({ ...input, side: 'seller', wallet: seller, premium: 4.8, escrow: 0, released: 0, records });
  assert.equal(funds.premiumStatus, '已退回买方'); assert.equal(funds.feeExpense, 0); assert.equal(funds.penaltyExpense, .5);
  assert.equal(calculateHoldingNetPnl(0, funds), -.5); assert.equal(funds.verified, true);
});
test('settled net uses actual wallet flows, not collateral-inclusive payout as profit', () => {
  const funds = calculateHoldingFeeBreakdown({ ...input, side: 'seller', wallet: seller, escrow: 0, released: 51,
    closed: true, vault: platform, records: [fee(seller, 1),
      { ...fee(seller, 101, 3), category: 'cash', receiver: platform },
      { ...fee(platform, 151, 4), category: 'cash', receiver: seller },
      { ...fee(platform, 51, 5), category: 'premium_receipt', receiver: seller },
      { ...fee(seller, 1.5, 6), category: 'feed' },
    ] });
  assert.equal(funds.premiumStatus, '已收取'); assert.equal(funds.settledNet, 50);
  assert.equal(calculateHoldingNetPnl(999, funds), 50); assert.equal(funds.feedExpense, 1.5);
});
