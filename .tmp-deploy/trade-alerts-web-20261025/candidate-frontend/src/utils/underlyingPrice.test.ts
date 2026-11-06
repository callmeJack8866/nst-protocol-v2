import test from 'node:test';
import assert from 'node:assert/strict';
import { getUnderlyingCurrency, formatUnderlyingPrice } from './underlyingPrice.ts';
test('A-share snapshot renders 12.88 CNY before and after Feed profile arrives', () => {
  const order = { market: '上交所', assetCategory: 'A股' };
  assert.equal(formatUnderlyingPrice(12.88, getUnderlyingCurrency(order)), '12.88 CNY');
  assert.equal(formatUnderlyingPrice(12.88, getUnderlyingCurrency(order, 'CNY')), '12.88 CNY');
});
test('Feed currency wins and unknown currency does not default to dollars', () => {
  assert.equal(getUnderlyingCurrency({market: '上交所'}, 'HKD'), 'HKD');
  assert.equal(getUnderlyingCurrency({}), '--');
  assert.equal(formatUnderlyingPrice(0.0001, 'CNY'), '0.0001 CNY');
  assert.equal(formatUnderlyingPrice(0, 'CNY'), '');
});
