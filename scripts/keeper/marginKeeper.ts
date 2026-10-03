/**
 * Margin keeper.
 *
 * Uses MarginRiskReader as the source of truth for buyer/seller risk state.
 * Seller margin-call timeout can be force-liquidated by the existing settlement
 * path. Buyer timeout only opens the counterpart exercise path; it must not call
 * seller-specific forceLiquidateMarginCall.
 */

import {
    getMarginCallManager,
    getMarginRiskReader,
    getOptionsCore,
    getOptionsSettlement,
    log,
    safeExecute,
    OrderStatus,
} from './utils';

const CRYPTO_FOREX_MARKETS = ['CRYPTO', 'FOREX', 'BINANCE', 'COINBASE', 'FX'];

type MarginSide = 'seller' | 'buyer';

type KeeperContracts = {
    optionsCore: any;
    optionsSettlement: any;
    marginCallManager: any;
    marginRiskReader: any;
};

type RiskSnapshot = {
    riskStatus: number;
    currentMargin: bigint;
    marginCallDeadline: number;
    requiredToMarginCallLine: bigint;
};

type MarginCandidate = {
    orderId: number;
    side: MarginSide;
    market: string;
    currentMargin: bigint;
    requiredToLine: bigint;
    marginCallDeadline: number;
};

function toRiskSnapshot(value: any): RiskSnapshot {
    return {
        riskStatus: Number(value.riskStatus ?? value[1] ?? 0),
        currentMargin: BigInt(value.currentMargin ?? value[2] ?? 0),
        marginCallDeadline: Number(value.marginCallDeadline ?? value[8] ?? 0),
        requiredToMarginCallLine: BigInt(value.requiredToMarginCallLine ?? value[9] ?? 0),
    };
}

function isCryptoMarket(market: string): boolean {
    return CRYPTO_FOREX_MARKETS.some((item) => market.toUpperCase().includes(item));
}

// Called after a finalized dynamic feed. The reader calculates risk from the
// newly written lastFeedPrice; the manager starts the on-chain deadline only
// when a side is below its maintenance line and has no active call.
export async function reconcileMarginCallsForOrder(
    contracts: Pick<KeeperContracts, 'optionsCore' | 'marginCallManager' | 'marginRiskReader'>,
    orderId: number,
    execute = safeExecute,
): Promise<void> {
    const order = await contracts.optionsCore.getOrder(orderId);
    if (Number(order.status) !== OrderStatus.LIVE) return;
    const isCrypto = isCryptoMarket(String(order.market || ''));
    for (const side of ['seller', 'buyer'] as const) {
        const risk = toRiskSnapshot(await contracts.marginRiskReader.getMarginRiskSnapshot(orderId, side === 'buyer'));
        if (risk.riskStatus !== 1 || risk.marginCallDeadline !== 0) continue;
        const action = side === 'buyer' ? 'triggerBuyerMarginCall' : 'triggerMarginCall';
        const tx = side === 'buyer'
            ? contracts.marginCallManager.triggerBuyerMarginCall(orderId, isCrypto)
            : contracts.marginCallManager.triggerMarginCall(orderId, isCrypto);
        await execute('MARGIN_KEEPER', orderId, action, tx);
    }
}

async function scanMarginCandidates(contracts: KeeperContracts, now: number) {
    const nextOrderId = await contracts.optionsCore.nextOrderId();
    const totalOrders = Number(nextOrderId);
    const triggerCandidates: MarginCandidate[] = [];
    const sellerLiquidateCandidates: MarginCandidate[] = [];
    const buyerTimeoutCandidates: MarginCandidate[] = [];

    for (let orderId = 1; orderId < totalOrders; orderId++) {
        try {
            const order = await contracts.optionsCore.getOrder(orderId);
            if (Number(order.status) !== OrderStatus.LIVE) continue;

            const market = String(order.market || '');
            const sellerRisk = toRiskSnapshot(await contracts.marginRiskReader.getMarginRiskSnapshot(orderId, false));
            const buyerRisk = toRiskSnapshot(await contracts.marginRiskReader.getMarginRiskSnapshot(orderId, true));

            for (const [side, risk] of [
                ['seller', sellerRisk],
                ['buyer', buyerRisk],
            ] as const) {
                const candidate: MarginCandidate = {
                    orderId,
                    side,
                    market,
                    currentMargin: risk.currentMargin,
                    requiredToLine: risk.requiredToMarginCallLine,
                    marginCallDeadline: risk.marginCallDeadline,
                };

                if (risk.riskStatus === 1 && risk.marginCallDeadline === 0) {
                    triggerCandidates.push(candidate);
                } else if (risk.riskStatus === 3 || (risk.marginCallDeadline > 0 && now > risk.marginCallDeadline)) {
                    if (side === 'seller') {
                        sellerLiquidateCandidates.push(candidate);
                    } else {
                        buyerTimeoutCandidates.push(candidate);
                    }
                }
            }
        } catch {
            continue;
        }
    }

    return { totalOrders, triggerCandidates, sellerLiquidateCandidates, buyerTimeoutCandidates };
}

export async function runMarginKeeperWithContracts(
    contracts: KeeperContracts,
    execute = safeExecute,
    now = Math.floor(Date.now() / 1000)
): Promise<void> {
    const moduleName = 'MARGIN_KEEPER';
    log(moduleName, 'Starting margin monitoring scan...');

    try {
        const { totalOrders, triggerCandidates, sellerLiquidateCandidates, buyerTimeoutCandidates } =
            await scanMarginCandidates(contracts, now);

        log(moduleName, `Scanning ${totalOrders - 1} LIVE orders...`);

        for (const candidate of triggerCandidates) {
            const crypto = isCryptoMarket(candidate.market);
            const action = candidate.side === 'buyer' ? 'triggerBuyerMarginCall' : 'triggerMarginCall';
            const txPromise = candidate.side === 'buyer'
                ? contracts.marginCallManager.triggerBuyerMarginCall(candidate.orderId, crypto)
                : contracts.marginCallManager.triggerMarginCall(candidate.orderId, crypto);

            log(moduleName, `Triggering ${candidate.side} margin call for Order #${candidate.orderId}`, {
                currentMargin: candidate.currentMargin.toString(),
                requiredToLine: candidate.requiredToLine.toString(),
                isCrypto: crypto,
            });

            await execute(moduleName, candidate.orderId, action, txPromise);
        }

        for (const candidate of sellerLiquidateCandidates) {
            log(moduleName, `Force liquidating seller margin-call Order #${candidate.orderId}`, {
                currentMargin: candidate.currentMargin.toString(),
                deadline: new Date(candidate.marginCallDeadline * 1000).toISOString(),
            });

            await execute(
                moduleName,
                candidate.orderId,
                'forceLiquidateMarginCall',
                contracts.optionsSettlement.forceLiquidateMarginCall(candidate.orderId)
            );
        }

        for (const candidate of buyerTimeoutCandidates) {
            log(moduleName, `Buyer margin call timed out for Order #${candidate.orderId}; counterpart may exercise`, {
                currentMargin: candidate.currentMargin.toString(),
                deadline: new Date(candidate.marginCallDeadline * 1000).toISOString(),
            });
        }

        if (triggerCandidates.length === 0 && sellerLiquidateCandidates.length === 0 && buyerTimeoutCandidates.length === 0) {
            log(moduleName, 'All margins are sufficient. No action required.');
        }

        log(moduleName, 'Scan complete.');
    } catch (error) {
        log(moduleName, 'Scan failed', { error: (error as Error).message });
    }
}

export async function runMarginKeeper(): Promise<void> {
    await runMarginKeeperWithContracts({
        optionsCore: getOptionsCore(),
        optionsSettlement: getOptionsSettlement(),
        marginCallManager: getMarginCallManager(),
        marginRiskReader: getMarginRiskReader(),
    });
}
