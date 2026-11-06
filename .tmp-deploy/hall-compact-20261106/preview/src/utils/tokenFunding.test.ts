import assert from 'node:assert/strict';
import test from 'node:test';

import { ensureReusableTokenAllowance } from './tokenFunding.ts';

test('approves the current balance once and reuses the remaining allowance', async () => {
  let balance = 1_000n;
  let allowance = 0n;
  let approvals = 0;
  const token = {
    allowance: async () => allowance,
    balanceOf: async () => balance,
    approve: async (_spender: string, amount: bigint) => {
      approvals += 1;
      allowance = amount;
      return { wait: async () => undefined };
    },
  };

  const first = await ensureReusableTokenAllowance(token, '0xowner', '0xspender', 100n);
  assert.equal(first.approvalSent, true);
  assert.equal(first.approvalAmount, 1_000n);
  assert.equal(approvals, 1);

  balance -= 100n;
  allowance -= 100n;
  const second = await ensureReusableTokenAllowance(token, '0xowner', '0xspender', 200n);
  assert.equal(second.approvalSent, false);
  assert.equal(approvals, 1);
});
