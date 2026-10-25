import test from 'node:test';
import assert from 'node:assert/strict';
import { isInitialFeedTimeoutEligible } from '../shared/initialFeedTimeout.ts';

test('new independent windows expire at their own exact deadline', () => {
  const feed = { status: 3, matchedAt: 900, strikePrice: 0n, initialFeedExpiresAt: 1600, sellerConfirmationExpiresAt: 0 };
  assert.equal(isInitialFeedTimeoutEligible(feed, 1599, 600), false);
  assert.equal(isInitialFeedTimeoutEligible(feed, 1600, 600), true);
  const ready = { ...feed, status: 2, strikePrice: 1n, sellerConfirmationExpiresAt: 2199 };
  assert.equal(isInitialFeedTimeoutEligible(ready, 1600, 600), false);
  assert.equal(isInitialFeedTimeoutEligible(ready, 2198, 600), false);
  assert.equal(isInitialFeedTimeoutEligible(ready, 2199, 600), true);
  assert.equal(isInitialFeedTimeoutEligible({ ...ready, status: 4 }, 2200, 600), false);
  assert.equal(isInitialFeedTimeoutEligible({ ...ready, status: 10 }, 2200, 600), false);
});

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
