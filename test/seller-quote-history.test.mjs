import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { getEarlierSellerQuotes, selectLatestSellerQuote, selectSellerQuotedOrderIds } from '../shared/sellerQuoteHistory.mts';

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

  it('keeps earlier quotes for the exact seller and order, newest first, without duplicating the latest or exposing competitors', () => {
    const seller = '0x10f4', other = '0xb036';
    const quote = { quoteId: 174, orderId: 272, seller, status: 4, premiumRate: 500, marginRate: 1100, createdAt: 1796772512, expiresAt: 1796775592 };
    const raw = [quote, { ...quote, quoteId: 172, status: 2 }, { ...quote, quoteId: 173, seller: other },
      { ...quote, quoteId: 171, orderId: 271 }, quote, { ...quote, quoteId: 175, status: 2 }];
    assert.equal(selectLatestSellerQuote(raw, seller)?.quoteId, 175);
    const history = getEarlierSellerQuotes(raw, seller.toUpperCase(), 272, 175);
    assert.deepEqual(history.map(({ quoteId, status }) => [quoteId, status]), [[174, 4], [172, 2]]);
    assert.equal(history[0].premiumRate, 500);
    assert.equal(history[0].createdAt, 1796772512);
    assert.deepEqual(getEarlierSellerQuotes(raw, '', 272, 175), []);
  });

  it('retains independently decoded terms and timing from older ethers tuples', () => {
    const seller = '0x10f4';
    const rows = [{ 0: 174n, 1: 272n, 2: seller, 4: 500n, 6: 1100n, 8: 9n, 9: 1200n, 18: 1796772512n, 19: 1796775592n, 20: 4n }];
    assert.deepEqual(getEarlierSellerQuotes(rows, seller, 272, 175), [{ quoteId: 174, orderId: 272,
      seller, status: 4, premiumRate: 500, marginRate: 1100, overnightRateBp: 9, profitShareRate: 1200, createdAt: 1796772512, expiresAt: 1796775592 }]);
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
