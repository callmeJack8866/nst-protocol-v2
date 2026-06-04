import assert from 'node:assert/strict';
import { runSettleKeeperWithContracts } from './settleKeeper';
import { OrderStatus } from './utils';

const now = 1_800_000_000;

async function main() {
    const orders: Record<number, any> = {
        1: { status: OrderStatus.PENDING_SETTLEMENT, settledAt: now - 60, matchedAt: now - 60, arbitrationWindow: 3600 },
        2: { status: OrderStatus.PENDING_SETTLEMENT, settledAt: now - 7200, matchedAt: now - 7200, arbitrationWindow: 3600 },
        3: { status: OrderStatus.PENDING_SETTLEMENT, settledAt: now - 60, matchedAt: now - 60, arbitrationWindow: 3600 },
        4: { status: OrderStatus.LIVE, settledAt: now - 7200, matchedAt: now - 7200, arbitrationWindow: 3600 },
    };

    const settled: number[] = [];
    const contracts = {
        optionsCore: {
            nextOrderId: async () => 5,
            getOrder: async (orderId: number) => orders[orderId],
        },
        settlementConfirmation: {
            canSettle: async (orderId: number) => orderId === 1,
        },
        optionsSettlement: {
            settle: async (orderId: number) => {
                settled.push(orderId);
                return { wait: async () => ({ hash: `settle-${orderId}` }) };
            },
        },
    };

    const actions: Array<{ orderId: number; action: string }> = [];
    const settledCount = await runSettleKeeperWithContracts(
        contracts,
        async (_module, orderId, action, txPromise) => {
            await txPromise;
            actions.push({ orderId, action });
            return true;
        },
        now
    );

    assert.equal(settledCount, 2);
    assert.deepEqual(actions, [
        { orderId: 1, action: 'settle' },
        { orderId: 2, action: 'settle' },
    ]);
    assert.deepEqual(settled, [1, 2]);
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
