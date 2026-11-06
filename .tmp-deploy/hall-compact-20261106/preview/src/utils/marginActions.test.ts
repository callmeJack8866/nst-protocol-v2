import test from 'node:test';
import assert from 'node:assert/strict';
import { canAddPositionMargin, hasMarginAccount, minimumAdditionalMargin } from './marginActions.ts';

test('normal and margin-call sellers can add without waiting for the reader', () => {
  for (const risk of ['normal', 'margin_call', 'pending_feed_confirm']) {
    assert.equal(canAddPositionMargin(4, 0, 'seller', risk), true);
  }
});
test('option buyers have no margin account, including stale reader allowances', () => {
  assert.equal(hasMarginAccount(0, 'buyer'), false);
  assert.equal(canAddPositionMargin(4, 0, 'buyer', 'normal'), false);
  assert.equal(hasMarginAccount(1, 'buyer'), true);
  assert.equal(canAddPositionMargin(4, 1, 'buyer', 'normal'), true);
});
test('only LIVE seller orders can add; risk reader does not add contract permissions', () => {
  for (const status of [0, 1, 2, 3, 5, 6, 7, 8, 9]) {
    assert.equal(canAddPositionMargin(status, 0, 'seller', 'normal'), false);
  }
  for (const risk of ['unknown', 'locked', 'margin_call_timeout', 'liquidation']) {
    assert.equal(canAddPositionMargin(4, 0, 'seller', risk), true);
  }
});
test('minimum uses the negotiated rate, rounds up at token precision, and has no remainder exception', () => {
  assert.equal(minimumAdditionalMargin(10000n * 10n ** 18n, 300n), 300n * 10n ** 18n);
  assert.equal(minimumAdditionalMargin(1n, 1n), 1n);
  assert.equal(minimumAdditionalMargin(10000n, 0n), 0n);
  assert.equal(50n < minimumAdditionalMargin(10000n, 100n), true);
});
