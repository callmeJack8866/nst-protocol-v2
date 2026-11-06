import test from 'node:test';
import assert from 'node:assert/strict';
import { isExpiredUnmatchedMarketOrder } from './expiredMarketWindow.ts';

test('order 199 LIVE stays out of expired-market history even after old quote deadline', () => {
  const status = 4;
  const expired = isExpiredUnmatchedMarketOrder(status, true, true);
  assert.equal(expired, false);
  assert.equal(status === 4 && !expired, true);
});
test('post-match states are never classified by quote or listing expiry', () => {
  for (const status of [2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    assert.equal(isExpiredUnmatchedMarketOrder(status, true, true), false);
  }
});
test('unmatched orders retain quote expiry handling', () => {
  for (const status of [0, 1]) {
    assert.equal(isExpiredUnmatchedMarketOrder(status, true, false), true);
    assert.equal(isExpiredUnmatchedMarketOrder(status, false, true), true);
    assert.equal(isExpiredUnmatchedMarketOrder(status, false, false), false);
  }
});
