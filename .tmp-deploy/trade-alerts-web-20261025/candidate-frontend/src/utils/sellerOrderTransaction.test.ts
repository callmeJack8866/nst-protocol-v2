import assert from 'node:assert/strict';
import test from 'node:test';
import { getSellerOrderGasLimit, SELLER_ORDER_MAX_GAS_LIMIT, submitSellerOrderTransaction } from './sellerOrderTransaction.ts';
const estimateGas = async () => 4_000_000n;

test('seller order estimates before same-budget preflight and sends only once', async () => {
  const calls: unknown[][] = [];
  const method = Object.assign(
    async (...args: unknown[]) => {
      calls.push(['send', ...args]);
      return { wait: async () => { calls.push(['wait']); return { status: 1 }; } };
    },
    { staticCall: async (...args: unknown[]) => { calls.push(['preflight', ...args]); },
      estimateGas: async (...args: unknown[]) => { calls.push(['estimate', ...args]); return 4_000_000n; } },
  );
  const result = await submitSellerOrderTransaction(method, ['ETH', 50n], 5_000_000n);
  assert.deepEqual(calls, [
    ['estimate', 'ETH', 50n, { gasLimit: SELLER_ORDER_MAX_GAS_LIMIT }],
    ['preflight', 'ETH', 50n, { gasLimit: 5_000_000n }],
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
    { staticCall: async () => { throw revert; }, estimateGas },
  );
  await assert.rejects(submitSellerOrderTransaction(method, [], 5_000_000n), /发布前合约校验失败.*ActiveSellerOrderAlreadyExists/);
  assert.equal(sends, 0);
});

test('same-budget preflight prevents unlimited-success / bounded-send OOG mismatch', async () => {
  let sends = 0;
  const method = Object.assign(async () => { sends++; return { wait: async () => ({ status: 1 }) }; }, {
    estimateGas,
    staticCall: async (...args: unknown[]) => {
      const options = args.at(-1) as { gasLimit: bigint };
      if (options.gasLimit < 25_000_000n) throw new Error('out of gas');
    },
  });
  await assert.rejects(submitSellerOrderTransaction(method, [], 5_000_000n), /尚未发送建单交易.*out of gas/);
  assert.equal(sends, 0);
});

test('receipt failure preserves hash and labels exhausted gas rather than claiming success', async () => {
  const method = Object.assign(async () => ({
    hash: '0xHASH',
    wait: async () => { throw Object.assign(new Error('transaction execution reverted'), { receipt: { hash: '0xHASH', status: 0, gasUsed: 5_000_000n } }); },
  }), { staticCall: async () => {}, estimateGas });
  await assert.rejects(submitSellerOrderTransaction(method, [], 5_000_000n), (e: any) => {
    assert.equal(e.txHash, '0xHASH'); assert.equal(e.stage, 'receipt'); assert.match(e.message, /Gas 已耗尽/); return true;
  });
});

test('wallet rejection has no broadcast hash; progress uses actual stages', async () => {
  const steps: string[] = [];
  const method = Object.assign(async () => { throw new Error('user rejected'); }, { staticCall: async () => {}, estimateGas });
  await assert.rejects(submitSellerOrderTransaction(method, [], 5_000_000n, s => steps.push(s)), (e: any) => {
    assert.equal(e.txHash, undefined); assert.equal(e.stage, 'wallet'); return true;
  });
  assert.deepEqual(steps, ['正在估算建单 Gas（不扣费）', '正在校验建单参数和 Gas 上限：估算 4000000，上限 5000000；网络 Gas 按实际消耗收取', '等待钱包确认发布报价']);
});

test('status-zero receipt is never accepted as a successful order', async () => {
  const method = Object.assign(async () => ({ hash: '0xHASH', wait: async () => ({ status: 0, hash: '0xHASH', gasUsed: 1n }) }), { staticCall: async () => {}, estimateGas });
  await assert.rejects(submitSellerOrderTransaction(method, [], 5_000_000n), /交易已回滚/);
});

test('known contract error selector survives the stage wrapper for readable business errors', async () => {
  const method = Object.assign(async () => ({ wait: async () => ({ status: 1 }) }), { staticCall: async () => { throw Object.assign(new Error('unknown custom error'), { data: '0x3f9ca604' }); }, estimateGas });
  await assert.rejects(submitSellerOrderTransaction(method, [], 5_000_000n), (e: any) => { assert.equal(e.data, '0x3f9ca604'); return true; });
});

test('wallet with 32 related orders: estimate 5049757 uses 6312197 for both preflight and send', async () => {
  const limits: bigint[] = []; let sends = 0;
  const method = Object.assign(async (...args: unknown[]) => {
    sends++; limits.push((args.at(-1) as { gasLimit: bigint }).gasLimit);
    return { hash: '0xHASH', wait: async () => ({ status: 1 }) };
  }, {
    estimateGas: async (...args: unknown[]) => { assert.equal((args.at(-1) as { gasLimit: bigint }).gasLimit, SELLER_ORDER_MAX_GAS_LIMIT); return 5_049_757n; },
    staticCall: async (...args: unknown[]) => {
      const gas = (args.at(-1) as { gasLimit: bigint }).gasLimit;
      assert.ok(gas > 5_049_757n); limits.push(gas);
    },
  });
  await submitSellerOrderTransaction(method, [], 5_000_000n);
  assert.deepEqual(limits, [6_312_197n, 6_312_197n]); assert.equal(sends, 1);
});

test('gas ceiling and rounding are explicit; no unbounded gas workaround', () => {
  assert.equal(getSellerOrderGasLimit(1n, 5_000_000n), 5_000_000n);
  assert.equal(getSellerOrderGasLimit(12_000_000n, 5_000_000n), SELLER_ORDER_MAX_GAS_LIMIT);
  assert.throws(() => getSellerOrderGasLimit(12_000_001n, 5_000_000n), /超过/);
  assert.throws(() => getSellerOrderGasLimit(0n, 5_000_000n), /异常/);
  assert.throws(() => getSellerOrderGasLimit(-1n, 5_000_000n), /异常/);
});

test('estimate RPC failure never falls back to a blind paid transaction', async () => {
  let calls = 0;
  const method = Object.assign(async () => { calls++; return { wait: async () => ({ status: 1 }) }; }, {
    staticCall: async () => { calls++; },
    estimateGas: async () => { throw Object.assign(new Error('RPC estimate failed'), { data: '0x3f9ca604' }); },
  });
  await assert.rejects(submitSellerOrderTransaction(method, [], 5_000_000n), (error: any) => {
    assert.equal(error.stage, 'estimate'); assert.equal(error.data, '0x3f9ca604');
    assert.match(error.message, /Gas 估算失败.*尚未发送/); return true;
  });
  assert.equal(calls, 0);
});

test('estimate above cap prevents static call and wallet request', async () => {
  let calls = 0;
  const method = Object.assign(async () => { calls++; return { wait: async () => ({ status: 1 }) }; }, {
    staticCall: async () => { calls++; }, estimateGas: async () => 20_000_000n,
  });
  await assert.rejects(submitSellerOrderTransaction(method, [], 5_000_000n), /超过 15000000/);
  assert.equal(calls, 0);
});

test('missing estimate capability is explicit and cannot send an unchecked order', async () => {
  let sends = 0;
  const method = Object.assign(async () => { sends++; return { wait: async () => ({ status: 1 }) }; }, { staticCall: async () => {} });
  await assert.rejects(submitSellerOrderTransaction(method, [], 5_000_000n), /缺少 Gas 估算/);
  assert.equal(sends, 0);
});
