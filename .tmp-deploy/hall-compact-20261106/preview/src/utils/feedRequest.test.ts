import test from 'node:test';
import assert from 'node:assert/strict';
import { Result } from 'ethers';
import { decodeFeedRequest, type FeedRequestTuple } from './feedRequest.ts';

test('ethers tuple named fields remain available for the order feed table', () => {
  const request = Result.fromItems(
    [1802n, 199n, 0n, 1n, 1789200000n, 1789118597n, 1n, 0n, 7000000000000000000n, true, '0x0000000000000000000000000000000000000001'],
    ['requestId', 'orderId', 'feedType', 'tier', 'deadline', 'createdAt', 'totalFeeders', 'submittedCount', 'finalPrice', 'finalized', 'requester'],
  );
  assert.equal(({ ...request } as { requestId?: bigint }).requestId, undefined);

  const decoded = decodeFeedRequest(request as unknown as FeedRequestTuple);
  assert.equal(decoded.requestId, 1802n);
  assert.equal(decoded.orderId, 199n);
  assert.equal(decoded.finalPrice, 7000000000000000000n);
  assert.equal(decoded.finalized, true);
  assert.equal(Number(decoded.requestId) > 0, true);
});
