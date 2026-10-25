import test from 'node:test';
import assert from 'node:assert/strict';
import { isInitialFeedTimeoutEligible } from '../shared/initialFeedTimeout.ts';

test('chain deadline boundary and configured duration', () => {
  const order = { status: 3, matchedAt: 1000, strikePrice: 0n };
  assert.equal(isInitialFeedTimeoutEligible(order, 1599, 600), false);
  assert.equal(isInitialFeedTimeoutEligible(order, 1600, 600), false);
  assert.equal(isInitialFeedTimeoutEligible(order, 1601, 600), true);
  assert.equal(isInitialFeedTimeoutEligible(order, 1601, 900), false);
});
test('#213: price at +572 protects MATCHED at +666 and later', () => {
  const order = { status: 2n, matchedAt: 1790457439n, strikePrice: 6800000000000000000n };
  assert.equal(isInitialFeedTimeoutEligible(order, 1790458105, 600), false);
  assert.equal(isInitialFeedTimeoutEligible(order, 1791458105, 600), false);
});
test('recheck drops callback, seller-confirmed and already-cancelled candidates', () => {
  const order = { status: 2, matchedAt: 1000, strikePrice: 0n };
  assert.equal(isInitialFeedTimeoutEligible(order, 1601, 600), true);
  for (const changed of [{ ...order, strikePrice: 1n }, { ...order, status: 4 }, { ...order, status: 10 }]) {
    assert.equal(isInitialFeedTimeoutEligible(changed, 1602, 600), false);
  }
  assert.equal(isInitialFeedTimeoutEligible({ ...order, matchedAt: 0 }, 1602, 600), false);
  assert.equal(isInitialFeedTimeoutEligible(order, 1602, Number.NaN), false);
});
