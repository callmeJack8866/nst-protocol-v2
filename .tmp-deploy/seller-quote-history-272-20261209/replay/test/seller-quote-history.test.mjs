import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { selectLatestSellerQuote, selectSellerQuotedOrderIds } from '../shared/sellerQuoteHistory.mts';

describe('seller quote history selection', () => {
  it('uses the latest re-quote instead of an earlier cancelled quote', () => {
    const seller = '0x00000000000000000000000000000000000000aa';
    const quotes = [
      { quoteId: 11, seller, status: 4, premiumRate: 400 },
      { quoteId: 19, seller, status: 0, premiumRate: 398 },
    ];

    const selected = selectLatestSellerQuote(quotes, seller);

    assert.equal(selected?.quoteId, 19);
    assert.equal(selected?.status, 0);
    assert.equal(selected?.premiumRate, 398);
  });

  it('supports tuple-indexed quote results returned by ethers', () => {
    const seller = '0x00000000000000000000000000000000000000bb';
    const selected = selectLatestSellerQuote([
      { 0: 4n, 2: seller },
      { 0: 7n, 2: seller },
    ], seller);

    assert.equal(selected?.[0], 7n);
  });

  it('finds every order quoted by the seller without duplicate order ids', () => {
    const seller = '0x00000000000000000000000000000000000000cc';
    const other = '0x00000000000000000000000000000000000000dd';

    assert.deepEqual(selectSellerQuotedOrderIds([
      { quoteId: 1, orderId: 155, seller },
      { quoteId: 2, orderId: 160, seller: other },
      { quoteId: 3, orderId: 155, seller },
      { 0: 4n, 1: 162n, 2: seller.toUpperCase() },
    ], seller), [162, 155]);
  });
});
