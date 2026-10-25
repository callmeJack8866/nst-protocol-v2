/**
 * Initial Feed Keeper - 成交后初始喂价超时监控
 * 
 * 规范要求 (§8.2):
 * - 接受报价后，初始价格应在 Config.initialFeedDeadline 内链上回传
 * - 新请求回传后独立计时 600 秒，卖方未确认则取消退款
 * - 未回传价格的超时订单全额退回卖方保证金，不扣罚；服务费单独结算
 */

import { getOptionsCore, getOptionsSettlement, getConfig, getProvider, log, safeExecute, OrderStatus } from './utils';
import { isInitialFeedTimeoutEligible } from '../../shared/initialFeedTimeout';

// Same-process overlap lock; contract checks also cover multiple keeper workers.
let scanning = false;

interface TimeoutCandidate {
    orderId: number;
    matchedAt: number;
    timeoutAt: number;
    secondsOverdue: number;
    sellerAddress: string;
    buyerAddress: string;
    notionalUSDT: bigint;
}

export async function runInitialFeedKeeper(): Promise<void> {
    const moduleName = 'INITIAL_FEED_KEEPER';
    if (scanning) { log(moduleName, 'Scan already in progress; skipping overlapping tick.'); return; }
    scanning = true;
    log(moduleName, '🔍 Starting initial feed timeout scan...');

    try {
        const optionsCore = getOptionsCore();
        const optionsSettlement = getOptionsSettlement();
        const provider = getProvider();
        if ((await provider.getNetwork()).chainId !== 97n) throw new Error('Expected BSC Testnet 97');
        const config = getConfig();
        const block = await provider.getBlock('latest');
        if (!block) throw new Error('Latest chain block missing');
        const overrides = { blockTag: block.number };
        const [nextOrderId, deadline, penalty] = await Promise.all([
            optionsCore.nextOrderId(overrides), config.initialFeedDeadline(overrides), optionsSettlement.initialFeedTimeoutPenaltyRateBp(overrides),
        ]);
        if (BigInt(penalty) !== 0n) throw new Error('Initial-feed timeout refund rule is not upgraded; no transaction sent');
        const deadlineSeconds = Number(deadline);
        const dryRun = process.env.KEEPER_DRY_RUN === 'true';
        const totalOrders = Number(nextOrderId);

        log(moduleName, `Scanning ${totalOrders - 1} orders for MATCHED status without initial feed...`);

        const now = block.timestamp;
        log(moduleName, 'Chain configuration', { block: block.number, deadlineSeconds, penaltyRateBp: String(penalty), dryRun });
        const candidates: TimeoutCandidate[] = [];

        for (let orderId = 1; orderId < totalOrders; orderId++) {
            try {
                const rawOrder = await optionsCore.getOrder(orderId, overrides);
                if (Number(rawOrder.status) !== OrderStatus.MATCHED && Number(rawOrder.status) !== OrderStatus.WAITING_INITIAL_FEED) continue;
                const [feedDeadline, confirmationDeadline] = await optionsCore.getInitialWindowDeadlines(orderId, overrides);
                const order = { ...rawOrder.toObject(), initialFeedExpiresAt: feedDeadline, sellerConfirmationExpiresAt: confirmationDeadline };
                const status = Number(order.status);

                // 检测状态：MATCHED 或 WAITING_INITIAL_FEED
                // MATCHED may also mean price-ready; the shared price guard below
                // separates seller confirmation from waiting for initial feed.
                if (status !== OrderStatus.MATCHED && status !== OrderStatus.WAITING_INITIAL_FEED) {
                    continue;
                }

                const matchedAt = Number(order.matchedAt);

                // 如果 matchedAt 为 0，说明订单尚未真正成交
                if (matchedAt === 0) {
                    continue;
                }

                const timeoutAt = Number(BigInt(order.strikePrice) > 0n ? confirmationDeadline : feedDeadline) || matchedAt + deadlineSeconds;

                if (isInitialFeedTimeoutEligible(order, now, deadlineSeconds)) {
                    const secondsOverdue = now - timeoutAt;
                    candidates.push({
                        orderId,
                        matchedAt,
                        timeoutAt,
                        secondsOverdue,
                        sellerAddress: order.seller,
                        buyerAddress: order.buyer,
                        notionalUSDT: order.notionalUSDT,
                    });
                }
            } catch (err) {
                log(moduleName, 'Order read failed; will retry next scan', { orderId, error: (err as Error).message });
                continue;
            }
        }

        if (candidates.length === 0) {
            log(moduleName, '✅ No initial feed timeout violations found.');
            return;
        }

        log(moduleName, `⚠️ Found ${candidates.length} orders with initial feed timeout:`,
            candidates.map(c => ({
                orderId: c.orderId,
                matchedAt: new Date(c.matchedAt * 1000).toISOString(),
                overdueMinutes: Math.floor(c.secondsOverdue / 60),
            }))
        );

        // 处理超时订单
        let cancelledCount = 0;
        for (const candidate of candidates) {
            log(moduleName, `🚨 Order #${candidate.orderId} INITIAL FEED TIMEOUT`, {
                seller: candidate.sellerAddress,
                buyer: candidate.buyerAddress,
                matchedAt: new Date(candidate.matchedAt * 1000).toISOString(),
                overdueMinutes: Math.floor(candidate.secondsOverdue / 60),
                action: 'Cancelling order, refunding buyer and full seller margin, no penalty',
            });

            // Recheck the deployed refund rule as well as the order before sending.
            let success = false;
            try {
                // Callback/confirmation/cancellation may arrive during scanning.
                const latest = await provider.getBlock('latest');
                if (!latest) throw new Error('Latest chain block missing');
                const currentOverrides = { blockTag: latest.number };
                const [current, currentDeadline, currentPenalty] = await Promise.all([
                    optionsCore.getOrder(candidate.orderId, currentOverrides), config.initialFeedDeadline(currentOverrides),
                    optionsSettlement.initialFeedTimeoutPenaltyRateBp(currentOverrides),
                ]);
                if (BigInt(currentPenalty) !== 0n) throw new Error('Timeout refund implementation changed; no transaction sent');
                const [feedDeadline, confirmationDeadline] = await optionsCore.getInitialWindowDeadlines(candidate.orderId, currentOverrides);
                const currentState = { ...current.toObject(), initialFeedExpiresAt: feedDeadline, sellerConfirmationExpiresAt: confirmationDeadline };
                if (!isInitialFeedTimeoutEligible(currentState, latest.timestamp, Number(currentDeadline))) {
                    log(moduleName, 'Candidate changed; cancellation skipped', { orderId: candidate.orderId });
                    continue;
                }
                await optionsSettlement.cancelOrderDueToFeedTimeout.staticCall(candidate.orderId, currentOverrides);
                if (dryRun) { log(moduleName, 'DRY_RUN: simulated, no transaction sent', { orderId: candidate.orderId }); continue; }
                success = await safeExecute(moduleName, candidate.orderId, 'cancelOrderDueToFeedTimeout',
                    optionsSettlement.cancelOrderDueToFeedTimeout(candidate.orderId));
            } catch (error) {
                log(moduleName, 'Preflight failed; no cancellation sent', { orderId: candidate.orderId, error: (error as Error).message });
            }

            if (success) {
                cancelledCount++;
                log(moduleName, `💰 Order #${candidate.orderId} cancelled successfully`, {
                    buyerRefund: 'Premium returned',
                    sellerRefund: 'Full locked margin returned; no timeout penalty',
                });
            }
        }

        log(moduleName, `📊 Scan complete. Cancelled ${cancelledCount}/${candidates.length} timed-out orders.`);
    } catch (error) {
        log(moduleName, '❌ Scan failed', { error: (error as Error).message });
    } finally { scanning = false; }
}
