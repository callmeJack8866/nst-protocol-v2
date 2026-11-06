import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareQuoteStep, lockQuoteOperation, unlockQuoteOperation } from './quoteTransaction.ts';

test('preparation timeout never continues to wallet send when late read returns', async () => {
  let release!: (value: string) => void;
  let sent = false;
  const flow = async () => {
    await prepareQuoteStep(new Promise<string>(resolve => { release = resolve; }), '读取订单', 5);
    sent = true;
  };
  await assert.rejects(flow(), /超时/);
  release('late');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(sent, false);
});
test('synchronous operation lock blocks double click and allows explicit retry', () => {
  assert.equal(lockQuoteOperation('wallet'), true);
  assert.equal(lockQuoteOperation('wallet'), false);
  unlockQuoteOperation('wallet');
  assert.equal(lockQuoteOperation('wallet'), true);
  unlockQuoteOperation('wallet');
});
test('successful reads and errors pass through without masking the cause', async () => {
  assert.equal(await prepareQuoteStep(Promise.resolve(42), '读取'), 42);
  await assert.rejects(prepareQuoteStep(Promise.reject(new Error('状态已变化')), '读取'), /状态已变化/);
});
