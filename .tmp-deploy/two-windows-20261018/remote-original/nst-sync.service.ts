/**
 * NST 订单定时同步服务
 * 
 * 每 SYNC_INTERVAL_MS 毫秒扫描链上 FeedProtocol 的 feedRequests，
 * 将新的（未注入的）订单同步到 FeedEngine 数据库。
 * 
 * 这是 event-listener 的可靠备份：即使事件监听因 RPC 限制或 cursor 问题失败，
 * 定时同步也能保证所有链上订单最终被发现。
 * 
 * @module services/nst-sync.service
 */

import { ethers } from 'ethers';
import { readNstDynamicTier } from './nst-dynamic-tier';
import { io } from '../index';
import { ensureProtocolClientFromEnv } from './protocol-auth.service';
import { createRuntimeOrder, findExistingRuntimeOrder } from './protocol-store.service';

// ============ 配置 ============

/** 同步间隔（毫秒）— 每 30 秒检查一次 */
const SYNC_INTERVAL_MS = 30_000;

/** NST 订单默认有效期（7天） */
const ORDER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const FEED_TYPE_MAP: Record<number, string> = {
    0: 'INITIAL', 1: 'DYNAMIC', 2: 'SETTLEMENT', 3: 'ARBITRATION'
};

// ABI — 只包含我们需要调用的函数
const FEED_PROTOCOL_ABI = [
    'function nextRequestId() view returns (uint256)',
    'function feedRequests(uint256) view returns (uint256 requestId, uint256 orderId, uint8 feedType, uint8 tier, uint256 deadline, uint256 createdAt, uint256 totalFeeders, uint256 submittedCount, uint256 finalPrice, bool finalized)',
];

const NST_ORDER_TUPLE_ABI = 'tuple(uint256 orderId, address buyer, address seller, string underlyingName, string underlyingCode, string market, string country, string refPrice, address settlementToken, uint8 contractStructure, uint8 direction, uint256 notionalUSDT, uint256 strikePrice, uint256 expiryTimestamp, uint256 premiumRate, uint256 premiumAmount, uint256 buyerPremiumReserve, uint256 initialMargin, uint256 currentMargin, uint256 buyerInitialMargin, uint256 buyerCurrentMargin, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 minMarginRate, uint256 maxPremiumRate, uint256 premiumEscrowAmount, uint256 premiumReleasedAmount, uint256 overnightRateBp, uint256 profitShareRate, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint8 exerciseDelay, uint8 sellerType, address designatedSeller, uint256 arbitrationWindow, uint256 marginCallDeadline, bool dividendAdjustment, uint8 feedRule, uint8 status, uint256 createdAt, uint256 matchedAt, uint256 settledAt, uint256 finalFeedRequestedAt, uint256 lastFeedPrice, uint256 dividendAmount)';

const OPTIONS_CORE_ABI = [
    `function getOrder(uint256 orderId) view returns (${NST_ORDER_TUPLE_ABI})`,
];

// ============ 状态 ============

let syncTimer: ReturnType<typeof setTimeout> | null = null;
let isRunning = false;
let lastKnownRequestId = 0;

function normalizePrice(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'bigint') {
        const parsed = Number(ethers.formatUnits(value, 18));
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
    const parsed = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function normalizeNstVenue(rawMarket: unknown, rawCountry: unknown): { market: string; exchange: string; country: string } {
    const market = normalizeText(rawMarket).toUpperCase();
    const country = normalizeText(rawCountry).toUpperCase();

    if (
        market.includes('CRYPTO') ||
        market.includes('BSC') ||
        market.includes('BINANCE') ||
        country === 'GLOBAL'
    ) {
        return { market: 'CRYPTO', exchange: 'BINANCE', country: 'GLOBAL' };
    }

    if (market.includes('NASDAQ')) return { market: 'US_STOCK', exchange: 'NASDAQ', country: 'US' };
    if (market.includes('NYSE')) return { market: 'US_STOCK', exchange: 'NYSE', country: 'US' };
    if (market.includes('SSE') || market.includes('SHANGHAI')) return { market: 'CN_STOCK', exchange: 'SSE', country: 'CN' };
    if (market.includes('SZSE') || market.includes('SHENZHEN')) return { market: 'CN_STOCK', exchange: 'SZSE', country: 'CN' };

    if (country === 'US') return { market: 'US_STOCK', exchange: market || 'NASDAQ', country: 'US' };
    if (country === 'CN') return { market: 'CN_STOCK', exchange: market || 'SSE', country: 'CN' };

    return { market: 'CRYPTO', exchange: 'BINANCE', country: 'GLOBAL' };
}

function feedFeeAmount(feedType: string): number {
    if (feedType === 'ARBITRATION') return 20;
    if (feedType === 'SETTLEMENT') return 10;
    return 5;
}

// ============ 核心同步逻辑 ============

/**
 * 单次同步：扫描 FeedProtocol 上所有未 finalized 的 feedRequest，
 * 检查 FeedEngine DB 中是否已存在，不存在则创建。
 */
async function syncOnce(): Promise<void> {
    const feedProtocolAddress = process.env.NST_FEED_PROTOCOL_CONTRACT;
    const optionsCoreAddress = process.env.NST_OPTIONS_CORE_CONTRACT;
    const rpcUrl = process.env.NODE_ENV === 'production'
        ? (process.env.BSC_RPC_URL || '')
        : (process.env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com');

    if (!feedProtocolAddress || !optionsCoreAddress || !rpcUrl) {
        return; // 未配置则跳过
    }

    const provider = new ethers.JsonRpcProvider(rpcUrl, undefined, { staticNetwork: true, batchMaxCount: 1 });
    const feedProtocol = new ethers.Contract(feedProtocolAddress, FEED_PROTOCOL_ABI, provider);
    const optionsCore = new ethers.Contract(optionsCoreAddress, OPTIONS_CORE_ABI, provider);
    const { client: nstClient } = await ensureProtocolClientFromEnv(
        process.env.NST_SYNC_API_KEY || 'internal-nst-chain-sync',
        'NST'
    );

    try {
        const nextId = Number(await feedProtocol.nextRequestId());

        // 如果没有新的 request，直接返回
        if (nextId <= lastKnownRequestId) {
            return;
        }

        // 从上次已知的 requestId+1 开始扫描
        const startFrom = lastKnownRequestId > 0 ? lastKnownRequestId : 1;
        let injected = 0;
        const processedOrderIds = new Set<string>();

        for (let reqId = startFrom; reqId < nextId; reqId++) {
            try {
                const req = await feedProtocol.feedRequests(reqId);
                const orderId = Number(req.orderId);
                const feedType = FEED_TYPE_MAP[Number(req.feedType)] || 'INITIAL';
                const finalized = req.finalized;

                // 跳过已完成的、deadline 已过的、本轮已处理的请求
                const nowSec = Math.floor(Date.now() / 1000);
                const deadline = Number(req.deadline);
                if (finalized || (deadline > 0 && nowSec > deadline) || processedOrderIds.has(`${orderId}-${feedType}`)) continue;
                processedOrderIds.add(`${orderId}-${feedType}`);

                // 去重：检查 FeedEngine DB 是否已有此 orderId + feedType 组合
                const existing = await findExistingRuntimeOrder(nstClient, orderId.toString(), feedType);
                if (existing) continue;

                // 从 OptionsCore 获取订单详情
                let symbol = 'UNKNOWN';
                let venue = normalizeNstVenue('', '');
                let notionalAmount = 0;
                let referencePrice: number | null = null;

                try {
                    const order = await optionsCore.getOrder(orderId);
                    symbol = normalizeText(order.underlyingCode) || normalizeText(order.underlyingName) || 'UNKNOWN';
                    venue = normalizeNstVenue(order.market, order.country);
                    notionalAmount = normalizePrice(order.notionalUSDT) || 0;
                    referencePrice = normalizePrice(order.refPrice) || normalizePrice(order.strikePrice);
                } catch {
                    console.warn(`[NST Sync] ⚠️ 无法获取 orderId=${orderId} 详情`);
                }

                // 创建 FeedEngine 订单
                const dynamicTier = feedType === 'DYNAMIC' ? await readNstDynamicTier(provider, feedProtocolAddress, reqId) : undefined;
                const newOrder = await createRuntimeOrder({
                    symbol,
                    market: venue.market,
                    country: venue.country,
                    exchange: venue.exchange,
                    feedType,
                    notionalAmount,
                    requiredFeeders: 1,
                    consensusThreshold: '1/1',
                    rewardAmount: 2.7,
                    feeAmount: feedFeeAmount(feedType),
                    ...dynamicTier,
                    status: 'OPEN',
                    expiresAt: new Date(Date.now() + ORDER_TTL_MS),
                    protocolClientId: nstClient.id,
                    sourceProtocol: 'NST',
                    externalOrderId: orderId.toString(),
                    externalRequestId: reqId.toString(),
                    referencePrice,
                    suggestedPrice: referencePrice,
                    callbackUrl: '',
                    specialConditions: '[]',
                });

                console.log(`[NST Sync] ✅ 新订单同步: "${symbol}" (orderId=${orderId}) → FeedEngine #${newOrder.id}`);
                injected++;

                // 通知前端
                io.emit('order:new', newOrder);
                io.to(`market:${venue.market}`).emit('order:new', newOrder);
                io.emit('nst:feedRequest', {
                    feedEngineOrderId: newOrder.id,
                    nstOrderId: orderId.toString(),
                    nstRequestId: reqId.toString(),
                    symbol,
                    market: venue.market,
                    country: venue.country,
                    exchange: venue.exchange,
                    feedType,
                    notionalAmount,
                    referencePrice,
                    suggestedPrice: referencePrice,
                });
            } catch (e: any) {
                console.error(`[NST Sync] ❌ reqId=${reqId} 处理失败:`, e.message);
            }
        }

        lastKnownRequestId = nextId;

        if (injected > 0) {
            console.log(`[NST Sync] 本轮同步完成，新增 ${injected} 个订单`);
        }
    } catch (e: any) {
        console.error('[NST Sync] ❌ 同步失败:', e.message);
    } finally {
        provider.destroy();
    }
}

// ============ 公共 API ============

/**
 * 启动 NST 定时同步服务
 */
export function startNstSync(): void {
    if (isRunning) return;

    const feedProtocolAddress = process.env.NST_FEED_PROTOCOL_CONTRACT;
    if (!feedProtocolAddress) {
        console.log('[NST Sync] ⏭️ NST_FEED_PROTOCOL_CONTRACT 未配置，跳过');
        return;
    }

    isRunning = true;
    console.log(`[NST Sync] 🔄 启动定时同步（每 ${SYNC_INTERVAL_MS / 1000} 秒）`);
    console.log(`[NST Sync]    FeedProtocol: ${feedProtocolAddress}`);

    // 立即执行一次
    syncOnce().then(() => {
        scheduleNext();
    });
}

/**
 * 停止同步
 */
export function stopNstSync(): void {
    isRunning = false;
    if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = null;
    }
    console.log('[NST Sync] 📴 已停止');
}

function scheduleNext(): void {
    if (!isRunning) return;
    syncTimer = setTimeout(async () => {
        await syncOnce();
        scheduleNext();
    }, SYNC_INTERVAL_MS);
}
