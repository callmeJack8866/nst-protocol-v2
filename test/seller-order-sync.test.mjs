import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { ORDER_STATUS } from '../frontend/src/constants/orderStatus.ts';
import {
  mergeAuthoritativeOrderSnapshot,
  mergeOrderSnapshot,
  mergeSellerOrderSnapshots,
  promoteConfirmedOrderToHolding,
} from '../shared/sellerOrderSync.mts';

describe('seller holding order synchronization', () => {
  it('trusts a complete direct order refresh instead of retaining a stale holding status', () => {
    const result = mergeAuthoritativeOrderSnapshot(
      { orderId: 160, status: ORDER_STATUS.LIVE, seller: '0x1234', quotes: [{ quoteId: 67 }] },
      { orderId: 160, status: ORDER_STATUS.QUOTING, seller: '0x0000000000000000000000000000000000000000' },
    );

    assert.equal(result.status, ORDER_STATUS.QUOTING);
    assert.equal(result.seller, '0x0000000000000000000000000000000000000000');
    assert.deepEqual(result.quotes, [{ quoteId: 67 }]);
  });

  it('keeps an existing holding visible when a refresh temporarily returns no seller orders', () => {
    const result = mergeSellerOrderSnapshots([
      { orderId: 152, status: ORDER_STATUS.LIVE, sellerQuotePending: true, underlyingCode: 'BTC' },
    ], []);

    assert.equal(result.length, 1);
    assert.equal(result[0].orderId, 152);
    assert.equal(result[0].sellerQuotePending, false);
  });

  it('promotes the accepted seller quote to a holding when LIVE arrives', () => {
    const result = mergeSellerOrderSnapshots([
      { orderId: 152, status: ORDER_STATUS.MATCHED, sellerQuotePending: true, premiumRate: 480 },
    ], [
      { orderId: 152, status: ORDER_STATUS.LIVE, lastFeedPrice: 99.5 },
    ]);

    assert.equal(result.length, 1);
    assert.equal(result[0].status, ORDER_STATUS.LIVE);
    assert.equal(result[0].sellerQuotePending, false);
    assert.equal(result[0].premiumRate, 480);
    assert.equal(result[0].lastFeedPrice, 99.5);
  });

  it('does not regress a holding when a lagging RPC returns a pre-trade snapshot', () => {
    const result = mergeSellerOrderSnapshots([
      { orderId: 152, status: ORDER_STATUS.LIVE, sellerQuotePending: false, lastFeedPrice: 99.5 },
    ], [
      { orderId: 152, status: ORDER_STATUS.WAITING_INITIAL_FEED, sellerQuotePending: true, lastFeedPrice: 0 },
    ]);

    assert.equal(result[0].status, ORDER_STATUS.LIVE);
    assert.equal(result[0].sellerQuotePending, false);
    assert.equal(result[0].lastFeedPrice, 99.5);
  });

  it('does not regress completed initial feed back to waiting while retaining quote enrichment', () => {
    const result = mergeSellerOrderSnapshots([
      {
        orderId: 155,
        status: ORDER_STATUS.MATCHED,
        sellerQuotePending: false,
        lastFeedPrice: 40,
        matchedAt: 1_787_000_000,
      },
    ], [
      {
        orderId: 155,
        status: ORDER_STATUS.WAITING_INITIAL_FEED,
        sellerQuotePending: true,
        lastFeedPrice: 0,
        matchedAt: 0,
        quoteId: 2,
        quoteStatus: 1,
        premiumRate: 398,
      },
    ]);

    assert.equal(result[0].status, ORDER_STATUS.MATCHED);
    assert.equal(result[0].sellerQuotePending, true);
    assert.equal(result[0].lastFeedPrice, 40);
    assert.equal(result[0].matchedAt, 1_787_000_000);
    assert.equal(result[0].quoteId, 2);
    assert.equal(result[0].quoteStatus, 1);
    assert.equal(result[0].premiumRate, 398);
  });

  it('keeps the returned initial price when an equal-status refresh contains zero values', () => {
    const result = mergeSellerOrderSnapshots([
      {
        orderId: 155,
        status: ORDER_STATUS.MATCHED,
        sellerQuotePending: true,
        strikePrice: 40,
        lastFeedPrice: 40,
      },
    ], [
      {
        orderId: 155,
        status: ORDER_STATUS.MATCHED,
        strikePrice: 0,
        lastFeedPrice: 0,
      },
    ]);

    assert.equal(result[0].sellerQuotePending, true);
    assert.equal(result[0].strikePrice, 40);
    assert.equal(result[0].lastFeedPrice, 40);
  });

  it('keeps seller confirmation on LIVE while stale pre-trade refreshes finish', () => {
    const matched = {
      orderId: 155,
      status: ORDER_STATUS.MATCHED,
      sellerQuotePending: true,
      lastFeedPrice: 40,
      strikePrice: 40,
    };
    const confirmed = promoteConfirmedOrderToHolding(matched);
    const afterWaitingPoll = mergeOrderSnapshot(confirmed, {
      ...matched,
      status: ORDER_STATUS.WAITING_INITIAL_FEED,
      lastFeedPrice: 0,
      strikePrice: 0,
    });
    const afterMatchedPoll = mergeOrderSnapshot(afterWaitingPoll, matched);

    assert.equal(afterMatchedPoll.status, ORDER_STATUS.LIVE);
    assert.equal(afterMatchedPoll.sellerQuotePending, false);
    assert.equal(afterMatchedPoll.lastFeedPrice, 40);
    assert.equal(afterMatchedPoll.strikePrice, 40);
  });
});
