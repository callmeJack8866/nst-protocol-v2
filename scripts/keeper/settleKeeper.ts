import { getOptionsCore, getOptionsSettlement, getSettlementConfirmation, log, safeExecute, OrderStatus } from './utils';

type SettleKeeperContracts = {
    optionsCore: {
        nextOrderId: () => Promise<bigint | number>;
        getOrder: (orderId: number) => Promise<any>;
    };
    optionsSettlement: {
        settle: (orderId: number) => Promise<any>;
    };
    settlementConfirmation?: {
        canSettle: (orderId: number) => Promise<boolean>;
    } | null;
};

export async function runSettleKeeperWithContracts(
    contracts: SettleKeeperContracts,
    execute = safeExecute,
    now = Math.floor(Date.now() / 1000)
): Promise<number> {
    const moduleName = 'SETTLE_KEEPER';
    const { optionsCore, optionsSettlement, settlementConfirmation } = contracts;
    const nextOrderId = await optionsCore.nextOrderId();
    const totalOrders = Number(nextOrderId);
    let settledCount = 0;

    log(moduleName, `Scanning ${totalOrders - 1} orders...`);

    for (let orderId = 1; orderId < totalOrders; orderId++) {
        try {
            const order = await optionsCore.getOrder(orderId);
            const status = Number(order.status);

            if (status !== OrderStatus.PENDING_SETTLEMENT) {
                continue;
            }

            const settledAt = Number(order.settledAt);
            const arbitrationWindow = Number(order.arbitrationWindow);
            const settlementStartTime = settledAt > 0 ? settledAt : Number(order.matchedAt);
            const windowEnd = settlementStartTime + arbitrationWindow;
            const confirmedReady = settlementConfirmation ? await settlementConfirmation.canSettle(orderId) : false;
            const windowExpired = now > windowEnd;

            if (confirmedReady || windowExpired) {
                log(moduleName, `Order #${orderId} settlement ready`, {
                    windowStart: new Date(settlementStartTime * 1000).toISOString(),
                    windowDuration: `${arbitrationWindow / 3600} hours`,
                    reason: confirmedReady ? 'both_confirmed_or_contract_ready' : 'arbitration_window_expired',
                });

                const success = await execute(
                    moduleName,
                    orderId,
                    'settle',
                    optionsSettlement.settle(orderId)
                );

                if (success) {
                    settledCount++;
                }
            }
        } catch (err) {
            continue;
        }
    }

    return settledCount;
}

export async function runSettleKeeper(): Promise<void> {
    const moduleName = 'SETTLE_KEEPER';
    log(moduleName, 'Starting settlement window scan...');

    try {
        const settledCount = await runSettleKeeperWithContracts({
            optionsCore: getOptionsCore() as any,
            optionsSettlement: getOptionsSettlement() as any,
            settlementConfirmation: getSettlementConfirmation() as any,
        });
        log(moduleName, `Scan complete. Auto-settled ${settledCount} orders.`);
    } catch (error) {
        log(moduleName, 'Scan failed', { error: (error as Error).message });
    }
}
