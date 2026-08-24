import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Interface, ZeroAddress } from 'ethers';

import { OptionsCoreABI } from '../frontend/src/contracts/abis.ts';
import {
  isTradeSuccessfulStatus,
  parseOrderCreationTransaction,
  parseOrderTradeTransaction,
} from '../frontend/src/utils/orderTransaction.ts';

describe('buyer RFQ creation transaction metadata', () => {
  it('extracts the order id and transaction hash from the confirmed OrderCreated log', () => {
    const contractInterface = new Interface(OptionsCoreABI);
    const event = contractInterface.getEvent('OrderCreated');
    const encoded = contractInterface.encodeEventLog(event, [129, ZeroAddress, true, 1_786_000_000]);
    const result = parseOrderCreationTransaction({
      hash: `0x${'ab'.repeat(32)}`,
      logs: [{ topics: encoded.topics, data: encoded.data }],
    });

    assert.deepEqual(result, {
      orderId: 129,
      txHash: `0x${'ab'.repeat(32)}`,
    });
  });

  it('ignores unrelated or incomplete receipt logs', () => {
    assert.equal(parseOrderCreationTransaction({ hash: `0x${'cd'.repeat(32)}`, logs: [] }), null);
  });
});

describe('formal trade transaction metadata', () => {
  it('extracts the confirmed trade hash from OrderMatched', () => {
    const contractInterface = new Interface(OptionsCoreABI);
    const event = contractInterface.getEvent('OrderMatched');
    const encoded = contractInterface.encodeEventLog(event, [145, ZeroAddress, ZeroAddress, 1_786_000_100]);
    const result = parseOrderTradeTransaction({
      hash: `0x${'ef'.repeat(32)}`,
      logs: [{ topics: encoded.topics, data: encoded.data }],
    });

    assert.deepEqual(result, {
      orderId: 145,
      txHash: `0x${'ef'.repeat(32)}`,
    });
  });

  it('shows a trade hash only after the order has formally entered a trade state', () => {
    assert.equal(isTradeSuccessfulStatus(0), false);
    assert.equal(isTradeSuccessfulStatus(1), false);
    assert.equal(isTradeSuccessfulStatus(2), false);
    assert.equal(isTradeSuccessfulStatus(3), false);
    assert.equal(isTradeSuccessfulStatus(4), true);
    assert.equal(isTradeSuccessfulStatus(8), true);
    assert.equal(isTradeSuccessfulStatus(10), false);
  });
});
