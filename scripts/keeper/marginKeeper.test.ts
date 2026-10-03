import assert from 'node:assert/strict';
import { reconcileMarginCallsForOrder, runMarginKeeperWithContracts } from './marginKeeper';
import { OrderStatus } from './utils';

const now = 1_800_000_000;

function risk(riskStatus: number, currentMargin = 1_000n, deadline = 0, required = 100n) {
    return {
        riskStatus,
        currentMargin,
        marginCallDeadline: deadline,
        requiredToMarginCallLine: required,
    };
}

async function main() {
    const orders: Record<number, any> = {
        1: { status: OrderStatus.LIVE, market: 'CRYPTO' },
        2: { status: OrderStatus.LIVE, market: 'SH' },
        3: { status: OrderStatus.LIVE, market: 'SH' },
        4: { status: OrderStatus.LIVE, market: 'SH' },
        5: { status: OrderStatus.SETTLED, market: 'SH' },
    };

    const snapshots: Record<string, any> = {
        '1:false': risk(1, 900n, 0, 100n),
        '1:true': risk(0),
        '2:false': risk(0),
        '2:true': risk(1, 700n, 0, 300n),
        '3:false': risk(3, 800n, now - 10, 200n),
        '3:true': risk(0),
        '4:false': risk(0),
        '4:true': risk(3, 600n, now - 10, 400n),
        '5:false': risk(1),
        '5:true': risk(1),
    };

    const contracts = {
        optionsCore: {
            nextOrderId: async () => 6,
            getOrder: async (orderId: number) => orders[orderId],
        },
        marginRiskReader: {
            getMarginRiskSnapshot: async (orderId: number, buyerSide: boolean) => snapshots[`${orderId}:${buyerSide}`],
        },
        marginCallManager: {
            triggerMarginCall: async (orderId: number, crypto: boolean) => ({ orderId, crypto, wait: async () => ({ hash: 'seller' }) }),
            triggerBuyerMarginCall: async (orderId: number, crypto: boolean) => ({ orderId, crypto, wait: async () => ({ hash: 'buyer' }) }),
        },
        optionsSettlement: {
            forceLiquidateMarginCall: async (orderId: number) => ({ orderId, wait: async () => ({ hash: 'liq' }) }),
        },
    };

    const actions: Array<{ orderId: number; action: string }> = [];
    await runMarginKeeperWithContracts(
        contracts,
        async (_module, orderId, action, txPromise) => {
            await txPromise;
            actions.push({ orderId, action });
            return true;
        },
        now
    );

    assert.deepEqual(actions, [
        { orderId: 1, action: 'triggerMarginCall' },
        { orderId: 2, action: 'triggerBuyerMarginCall' },
        { orderId: 3, action: 'forceLiquidateMarginCall' },
    ]);

    actions.length = 0;
    await reconcileMarginCallsForOrder(contracts, 1, async (_module, orderId, action, txPromise) => {
        await txPromise;
        actions.push({ orderId, action });
        return true;
    });
    await reconcileMarginCallsForOrder(contracts, 2, async (_module, orderId, action, txPromise) => {
        await txPromise;
        actions.push({ orderId, action });
        return true;
    });
    await reconcileMarginCallsForOrder(contracts, 5, async (_module, orderId, action) => {
        actions.push({ orderId, action });
        return true;
    });
    assert.deepEqual(actions, [
        { orderId: 1, action: 'triggerMarginCall' },
        { orderId: 2, action: 'triggerBuyerMarginCall' },
    ]);

    // Once the chain reports an active deadline, a duplicate finalized event
    // must not send another margin-call transaction.
    snapshots['1:false'] = risk(1, 900n, now + 3600, 100n);
    actions.length = 0;
    await reconcileMarginCallsForOrder(contracts, 1, async (_module, orderId, action) => {
        actions.push({ orderId, action });
        return true;
    });
    assert.deepEqual(actions, []);
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
