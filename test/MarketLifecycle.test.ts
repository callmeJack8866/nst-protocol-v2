import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  isBuyerRfqOpenForMarket,
  isBuyerRfqVisibleInMarket,
  MAX_QUOTES_PER_BUYER_RFQ,
} from '../frontend/src/utils/marketLifecycle.ts';

describe('Buyer RFQ market lifecycle', function () {
  const now = 1_800_000_000;
  const quotingOrder = {
    status: 'QUOTING',
    createdAt: now - 60,
    expiryTimestamp: now + 86_400,
  };

  it('keeps an RFQ visible and quotable after the first active quote', function () {
    assert.equal(isBuyerRfqVisibleInMarket(quotingOrder, now), true);
    assert.equal(isBuyerRfqOpenForMarket(quotingOrder, 1, now), true);
  });

  it('keeps a full RFQ visible but makes it read-only', function () {
    assert.equal(isBuyerRfqVisibleInMarket(quotingOrder, now), true);
    assert.equal(isBuyerRfqOpenForMarket(quotingOrder, MAX_QUOTES_PER_BUYER_RFQ, now), false);
  });
});
