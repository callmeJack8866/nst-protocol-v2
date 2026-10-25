import assert from 'node:assert/strict';
import test from 'node:test';
import { submitSellerOrderTransaction } from './sellerOrderTransaction.ts';

test('seller order preflight precedes send; send skips estimation and waits for receipt', async () => {
  const calls: unknown[][] = [];
  const method = Object.assign(
    async (...args: unknown[]) => {
      calls.push(['send', ...args]);
      return { wait: async () => { calls.push(['wait']); return { status: 1 }; } };
    },
    { staticCall: async (...args: unknown[]) => { calls.push(['preflight', ...args]); } },
  );
  const result = await submitSellerOrderTransaction(method, ['ETH', 50n], 5_000_000n);
  assert.deepEqual(calls, [
    ['preflight', 'ETH', 50n],
    ['send', 'ETH', 50n, { gasLimit: 5_000_000n }],
    ['wait'],
  ]);
  assert.deepEqual(result, { status: 1 });
});

test('contract preflight failure does not open the wallet or send a transaction', async () => {
  let sends = 0;
  const revert = new Error('ActiveSellerOrderAlreadyExists');
  const method = Object.assign(
    async () => { sends += 1; return { wait: async () => undefined }; },
    { staticCall: async () => { throw revert; } },
  );
  await assert.rejects(submitSellerOrderTransaction(method, [], 5_000_000n), revert);
  assert.equal(sends, 0);
});
