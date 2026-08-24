import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { ORDER_STATUS } from '../frontend/src/constants/orderStatus.ts';
import { getPreTradeOrderTab } from '../shared/myOrderTabs.mts';

describe('MyOrders pre-trade role routing', () => {
  const buyer = '0x00000000000000000000000000000000000000b1';
  const seller = '0x0000000000000000000000000000000000000051';
  const zero = '0x0000000000000000000000000000000000000000';

  it('keeps every buyer RFQ phase in the buyer-only inquiry tab', () => {
    for (const status of [
      ORDER_STATUS.RFQ_CREATED,
      ORDER_STATUS.QUOTING,
      ORDER_STATUS.WAITING_INITIAL_FEED,
      ORDER_STATUS.MATCHED,
    ]) {
      assert.equal(getPreTradeOrderTab({ buyer, seller, status }, buyer), 'inquiry');
    }
  });

  it('routes public seller orders and seller quotes to the seller-only quote tab', () => {
    assert.equal(getPreTradeOrderTab({ buyer: zero, seller, status: ORDER_STATUS.RFQ_CREATED }, seller), 'quote');
    assert.equal(getPreTradeOrderTab({ buyer, seller, status: ORDER_STATUS.QUOTING, sellerQuotePending: true }, seller), 'quote');
    assert.equal(getPreTradeOrderTab({ buyer, seller, status: ORDER_STATUS.WAITING_INITIAL_FEED }, seller), 'quote');
    assert.equal(getPreTradeOrderTab({ buyer, seller, status: ORDER_STATUS.MATCHED }, seller), 'quote');
  });

  it('stops using pre-trade tabs after the order enters holding', () => {
    assert.equal(getPreTradeOrderTab({ buyer, seller, status: ORDER_STATUS.LIVE }, buyer), null);
    assert.equal(getPreTradeOrderTab({ buyer, seller, status: ORDER_STATUS.LIVE }, seller), null);
  });

  it('does not expose another wallet role in either pre-trade tab', () => {
    const other = '0x00000000000000000000000000000000000000c2';
    assert.equal(getPreTradeOrderTab({ buyer, seller, status: ORDER_STATUS.QUOTING }, other), null);
  });
});
