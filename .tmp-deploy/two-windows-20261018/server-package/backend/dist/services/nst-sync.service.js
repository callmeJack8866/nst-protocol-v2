"use strict";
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startNstSync = startNstSync;
exports.stopNstSync = stopNstSync;
const ethers_1 = require("ethers");
const nst_dynamic_tier_1 = require("./nst-dynamic-tier");
const index_1 = require("../index");
const database_1 = __importDefault(require("../config/database"));
const protocol_auth_service_1 = require("./protocol-auth.service");
const protocol_store_service_1 = require("./protocol-store.service");
const blockchain_service_1 = require("./blockchain.service");
const market_metadata_service_1 = require("./market-metadata.service");
const nst_request_state_1 = require("./nst-request-state");
// ============ 配置 ============
/** Event polling is primary; this shorter fallback bounds recovery time after a missed event. */
const SYNC_INTERVAL_MS = Math.max(5_000, Number(process.env.NST_SYNC_INTERVAL_MS || 15_000));
const STARTUP_SCAN_LIMIT = Number(process.env.NST_SYNC_STARTUP_SCAN_LIMIT || 50);
/** NST 订单默认有效期（7天） */
const FEED_TYPE_MAP = {
    0: 'INITIAL', 1: 'DYNAMIC', 2: 'SETTLEMENT', 3: 'ARBITRATION'
};
// ABI — 只包含我们需要调用的函数
const FEED_PROTOCOL_ABI = [
    'function nextRequestId() view returns (uint256)',
    'function feedRequests(uint256) view returns (uint256 requestId, uint256 orderId, uint8 feedType, uint8 tier, uint256 deadline, uint256 createdAt, uint256 totalFeeders, uint256 submittedCount, uint256 finalPrice, bool finalized)',
];
const OPTIONS_CORE_ABI = [
    `function getOrder(uint256 orderId) view returns (${blockchain_service_1.NST_ORDER_TUPLE_ABI})`,
];
// ============ 状态 ============
let syncTimer = null;
let isRunning = false;
let lastKnownRequestId = 0;
let assetBackfillComplete = false;
const pendingRequestIds = new Set();
function normalizePrice(value) {
    if (value === null || value === undefined || value === '')
        return null;
    if (typeof value === 'bigint') {
        const parsed = Number(ethers_1.ethers.formatUnits(value, 18));
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
    const parsed = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
function normalizeText(value) {
    return typeof value === 'string' ? value.trim() : '';
}
function normalizeNstVenue(rawMarket, rawCountry, rawCode = '', rawName = '') {
    const market = normalizeText(rawMarket).toUpperCase();
    const country = normalizeText(rawCountry).toUpperCase();
    const code = normalizeText(rawCode).toUpperCase();
    const name = normalizeText(rawName).toUpperCase();
    if (code.endsWith('.HK') || market.includes('HANG SENG') || market.includes('恒生') || country === '香港') {
        return { market: 'HK_STOCK', exchange: 'HKEX', country: 'HK' };
    }
    if (/^\d{6}$/.test(code) || market.includes('上交所') || market.includes('深交所') || market.includes('北交所') || country === '中国大陆') {
        const exchange = /^[036]/.test(code) ? (code.startsWith('6') ? 'SSE' : 'SZSE') : 'BSE';
        return { market: 'CN_STOCK', exchange, country: 'CN' };
    }
    if (market.includes('CRYPTO') ||
        market.includes('BSC') ||
        market.includes('BINANCE') ||
        country === 'GLOBAL' || country === '全球' || name.includes('BITCOIN') || name.includes('比特币')) {
        return { market: 'CRYPTO', exchange: 'BINANCE', country: 'GLOBAL' };
    }
    if (market.includes('NASDAQ'))
        return { market: 'US_STOCK', exchange: 'NASDAQ', country: 'US' };
    if (market.includes('NYSE'))
        return { market: 'US_STOCK', exchange: 'NYSE', country: 'US' };
    if (market.includes('SSE') || market.includes('SHANGHAI'))
        return { market: 'CN_STOCK', exchange: 'SSE', country: 'CN' };
    if (market.includes('SZSE') || market.includes('SHENZHEN'))
        return { market: 'CN_STOCK', exchange: 'SZSE', country: 'CN' };
    if (country === 'US')
        return { market: 'US_STOCK', exchange: market || 'NASDAQ', country: 'US' };
    if (country === 'CN')
        return { market: 'CN_STOCK', exchange: market || 'SSE', country: 'CN' };
    return { market: 'CRYPTO', exchange: 'BINANCE', country: 'GLOBAL' };
}
function feedFeeAmount(feedType) {
    if (feedType === 'ARBITRATION')
        return 20;
    if (feedType === 'SETTLEMENT')
        return 10;
    return 5;
}
async function backfillMissingNstAssetProfiles(optionsCore, feedProtocol) {
    if (assetBackfillComplete)
        return;
    const limit = Math.max(1, Math.min(Number(process.env.NST_ASSET_BACKFILL_LIMIT || 100), 500));
    const orders = await database_1.default.order.findMany({
        where: { sourceProtocol: 'NST', externalOrderId: { not: null } },
        select: { id: true, symbol: true, externalOrderId: true, externalRequestId: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: limit,
    });
    if (orders.length === 0) {
        assetBackfillComplete = true;
        return;
    }
    let failures = 0;
    let updated = 0;
    for (const existing of orders) {
        try {
            const order = await optionsCore.getOrder(existing.externalOrderId);
            const underlyingName = normalizeText(order.underlyingName);
            const underlyingCode = normalizeText(order.underlyingCode) || existing.symbol;
            const venue = normalizeNstVenue(order.market, order.country, underlyingCode, underlyingName);
            const metadata = (0, market_metadata_service_1.deriveMarketTaskMetadata)(venue.market, venue.exchange, underlyingName, underlyingCode);
            const referencePrice = normalizePrice(order.refPrice) || normalizePrice(order.strikePrice);
            let referenceTimestamp = (0, market_metadata_service_1.dateFromUnixSeconds)(order.finalFeedRequestedAt)
                || (0, market_metadata_service_1.dateFromUnixSeconds)(order.createdAt)
                || existing.createdAt;
            if (existing.externalRequestId) {
                try {
                    const request = await feedProtocol.feedRequests(existing.externalRequestId);
                    referenceTimestamp = (0, market_metadata_service_1.dateFromUnixSeconds)(request.createdAt) || referenceTimestamp;
                }
                catch {
                    // The order timestamp remains a valid fallback for old requests.
                }
            }
            await (0, protocol_store_service_1.updateRuntimeOrderAssetProfile)(existing.id, {
                underlyingName: underlyingName || null,
                underlyingCode,
                quoteCurrency: metadata.quoteCurrency,
                market: venue.market,
                country: venue.country,
                exchange: venue.exchange,
                referenceTimestamp,
                priceBasis: metadata.priceBasis,
                verificationSource: metadata.verificationSource,
                verificationUrl: metadata.verificationUrl,
                referencePrice,
                suggestedPrice: referencePrice,
                referenceSource: 'NST OptionsCore',
            });
            updated++;
        }
        catch (error) {
            failures++;
            console.warn(`[NST Sync] asset profile backfill failed for order ${existing.externalOrderId}:`, error?.shortMessage || error?.message || error);
        }
    }
    assetBackfillComplete = failures === 0 && orders.length < limit;
    console.log(`[NST Sync] asset profile backfill: updated=${updated}, failed=${failures}`);
}
// ============ 核心同步逻辑 ============
/**
 * 单次同步：扫描 FeedProtocol 上所有未 finalized 的 feedRequest，
 * 检查 FeedEngine DB 中是否已存在，不存在则创建。
 */
async function syncOnce() {
    const feedProtocolAddress = process.env.NST_FEED_PROTOCOL_CONTRACT;
    const optionsCoreAddress = process.env.NST_OPTIONS_CORE_CONTRACT;
    const rpcUrl = process.env.NST_RPC_URL
        || process.env.BSC_TESTNET_RPC_URL
        || process.env.BSC_RPC_URL
        || 'https://bsc-testnet-rpc.publicnode.com';
    if (!feedProtocolAddress || !optionsCoreAddress || !rpcUrl) {
        return; // 未配置则跳过
    }
    const provider = new ethers_1.ethers.JsonRpcProvider(rpcUrl, undefined, { staticNetwork: true, batchMaxCount: 1 });
    const feedProtocol = new ethers_1.ethers.Contract(feedProtocolAddress, FEED_PROTOCOL_ABI, provider);
    const optionsCore = new ethers_1.ethers.Contract(optionsCoreAddress, OPTIONS_CORE_ABI, provider);
    const { client: nstClient } = await (0, protocol_auth_service_1.ensureProtocolClientFromEnv)(process.env.NST_SYNC_API_KEY || 'internal-nst-chain-sync', 'NST');
    try {
        await backfillMissingNstAssetProfiles(optionsCore, feedProtocol);
        const nextId = Number(await feedProtocol.nextRequestId());
        // Recover active DB requests outside the recent chain tail after process restart.
        // Keyset pagination bounds DB memory without permanently skipping old active IDs.
        if (lastKnownRequestId === 0) {
            let cursor;
            for (;;) {
                const rows = await database_1.default.order.findMany({
                    where: { protocolClientId: nstClient.id, status: { notIn: nst_request_state_1.NST_TERMINAL_STATES }, externalRequestId: { not: null } },
                    select: { id: true, externalRequestId: true }, orderBy: { id: 'asc' }, take: 100,
                    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
                });
                for (const row of rows) {
                    const id = Number(row.externalRequestId);
                    if (Number.isSafeInteger(id) && id > 0 && id < nextId)
                        pendingRequestIds.add(id);
                }
                if (rows.length < 100)
                    break;
                cursor = rows[rows.length - 1].id;
            }
        }
        // 没有新 request 且没有失败项需要重试时才返回。瞬时 RPC 错误
        // 不能推进后永久跳过，否则链上已有请求会一直无法进入任务大厅。
        if (nextId <= lastKnownRequestId && pendingRequestIds.size === 0) {
            return;
        }
        // Event polling owns the live path. On a cold start, only reconcile the
        // recent tail so thousands of historical requests cannot rate-limit RPC.
        const startFrom = lastKnownRequestId > 0
            ? lastKnownRequestId
            : Math.max(1, nextId - STARTUP_SCAN_LIMIT);
        const requestIds = new Set(pendingRequestIds);
        for (let reqId = startFrom; reqId < nextId; reqId++) {
            requestIds.add(reqId);
        }
        let injected = 0;
        const processedOrderIds = new Set();
        for (const reqId of [...requestIds].sort((left, right) => left - right)) {
            try {
                const req = await feedProtocol.feedRequests(reqId);
                const orderId = Number(req.orderId);
                const feedType = FEED_TYPE_MAP[Number(req.feedType)] || 'INITIAL';
                const existing = await (0, protocol_store_service_1.findExistingRuntimeRequest)(nstClient, reqId.toString());
                // 跳过已完成的、deadline 已过的、本轮已处理的请求
                const nowSec = Math.floor(Date.now() / 1000);
                const deadline = Number(req.deadline);
                let nstCancelled = false;
                // 从 OptionsCore 获取订单详情
                let symbol = 'UNKNOWN';
                let underlyingName = '';
                let underlyingCode = '';
                let venue = normalizeNstVenue('', '');
                let notionalAmount = 0;
                let referencePrice = null;
                let orderCreatedAt = null;
                try {
                    const order = await optionsCore.getOrder(orderId);
                    nstCancelled = Number(order.status) === 10;
                    underlyingName = normalizeText(order.underlyingName);
                    underlyingCode = normalizeText(order.underlyingCode);
                    symbol = underlyingCode || underlyingName || 'UNKNOWN';
                    venue = normalizeNstVenue(order.market, order.country, underlyingCode, underlyingName);
                    notionalAmount = normalizePrice(order.notionalUSDT) || 0;
                    referencePrice = normalizePrice(order.refPrice) || normalizePrice(order.strikePrice);
                    orderCreatedAt = (0, market_metadata_service_1.dateFromUnixSeconds)(order.finalFeedRequestedAt) || (0, market_metadata_service_1.dateFromUnixSeconds)(order.createdAt);
                }
                catch (error) {
                    // Retry instead of creating a task whose cancellation/asset state is unknown.
                    throw new Error(`NST order ${orderId} read failed: ${error instanceof Error ? error.message : String(error)}`);
                }
                const metadata = (0, market_metadata_service_1.deriveMarketTaskMetadata)(venue.market, venue.exchange, underlyingName, underlyingCode);
                const referenceTimestamp = (0, market_metadata_service_1.dateFromUnixSeconds)(req.createdAt) || orderCreatedAt;
                if (existing && (underlyingName || underlyingCode)) {
                    await (0, protocol_store_service_1.updateRuntimeOrderAssetProfile)(existing.id, {
                        underlyingName: underlyingName || existing.underlyingName || null,
                        underlyingCode: underlyingCode || existing.underlyingCode || symbol,
                        quoteCurrency: metadata.quoteCurrency,
                        market: venue.market,
                        country: venue.country,
                        exchange: venue.exchange,
                        referenceTimestamp,
                        priceBasis: metadata.priceBasis,
                        verificationSource: metadata.verificationSource,
                        verificationUrl: metadata.verificationUrl,
                        referencePrice,
                        suggestedPrice: referencePrice,
                        referenceSource: 'NST OptionsCore',
                    });
                }
                const terminalStatus = (0, nst_request_state_1.nstRequestTerminalStatus)(req, nowSec, nstCancelled);
                if (terminalStatus) {
                    await (0, nst_request_state_1.syncNstTerminalOrder)(database_1.default.order, (event, data) => index_1.io.emit(event, data), existing, terminalStatus);
                    pendingRequestIds.delete(reqId);
                    continue;
                }
                if (processedOrderIds.has(reqId.toString()))
                    continue;
                processedOrderIds.add(reqId.toString());
                if (existing) {
                    // Continue reconciling active requests even when no new ID arrives.
                    pendingRequestIds.add(reqId);
                    continue;
                }
                // 创建 FeedEngine 订单
                const dynamicTier = feedType === 'DYNAMIC' ? await (0, nst_dynamic_tier_1.readNstDynamicTier)(provider, feedProtocolAddress, reqId) : undefined;
                const newOrder = await (0, protocol_store_service_1.createRuntimeOrder)({
                    symbol,
                    underlyingName: underlyingName || null,
                    underlyingCode: underlyingCode || symbol,
                    quoteCurrency: metadata.quoteCurrency,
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
                    expiresAt: new Date(deadline * 1000),
                    protocolClientId: nstClient.id,
                    sourceProtocol: 'NST',
                    externalOrderId: orderId.toString(),
                    externalRequestId: reqId.toString(),
                    referencePrice,
                    suggestedPrice: referencePrice,
                    referenceSource: 'NST OptionsCore',
                    referenceTimestamp,
                    priceBasis: metadata.priceBasis,
                    verificationSource: metadata.verificationSource,
                    verificationUrl: metadata.verificationUrl,
                    callbackUrl: '',
                    specialConditions: '[]',
                });
                console.log(`[NST Sync] ✅ 新订单同步: "${symbol}" (orderId=${orderId}) → FeedEngine #${newOrder.id}`);
                injected++;
                const shouldPrecreateOnChain = process.env.PRECREATE_FEED_ORDERS_ON_CHAIN !== 'false'
                    && (process.env.NODE_ENV !== 'production' || process.env.PRECREATE_FEED_ORDERS_ON_CHAIN === 'true');
                if (shouldPrecreateOnChain) {
                    (0, blockchain_service_1.prepareFeedOrderOnChain)({
                        orderId: newOrder.id,
                        symbol: newOrder.symbol,
                        notionalAmount: newOrder.notionalAmount,
                        quorum: newOrder.requiredFeeders,
                    }).catch((error) => {
                        console.warn(`[Feed Relay] background order preparation failed for ${newOrder.id}:`, error?.message || error);
                    });
                }
                // 通知前端
                index_1.io.emit('order:new', newOrder);
                index_1.io.to(`market:${venue.market}`).emit('order:new', newOrder);
                index_1.io.emit('nst:feedRequest', {
                    feedEngineOrderId: newOrder.id,
                    nstOrderId: orderId.toString(),
                    nstRequestId: reqId.toString(),
                    symbol,
                    underlyingName,
                    underlyingCode,
                    quoteCurrency: metadata.quoteCurrency,
                    market: venue.market,
                    country: venue.country,
                    exchange: venue.exchange,
                    feedType,
                    notionalAmount,
                    referencePrice,
                    suggestedPrice: referencePrice,
                    referenceTimestamp,
                    priceBasis: metadata.priceBasis,
                    verificationSource: metadata.verificationSource,
                    verificationUrl: metadata.verificationUrl,
                });
                pendingRequestIds.add(reqId);
            }
            catch (e) {
                pendingRequestIds.add(reqId);
                console.error(`[NST Sync] ❌ reqId=${reqId} 处理失败:`, e.message);
            }
        }
        lastKnownRequestId = nextId;
        if (injected > 0) {
            console.log(`[NST Sync] 本轮同步完成，新增 ${injected} 个订单`);
        }
    }
    catch (e) {
        console.error('[NST Sync] ❌ 同步失败:', e.message);
    }
    finally {
        provider.destroy();
    }
}
// ============ 公共 API ============
/**
 * 启动 NST 定时同步服务
 */
function startNstSync() {
    if (isRunning)
        return;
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
function stopNstSync() {
    isRunning = false;
    if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = null;
    }
    console.log('[NST Sync] 📴 已停止');
}
function scheduleNext() {
    if (!isRunning)
        return;
    syncTimer = setTimeout(async () => {
        await syncOnce();
        scheduleNext();
    }, SYNC_INTERVAL_MS);
}
//# sourceMappingURL=nst-sync.service.js.map