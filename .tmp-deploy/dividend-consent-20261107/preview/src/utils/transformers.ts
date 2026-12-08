import { formatUnits } from 'ethers';
import type { Order, Quote, OrderStatus, QuoteStatus, FeedRequest, Feeder } from '../types/contracts';

/**
 * Transform raw contract Order data to frontend Order interface
 */
export function transformOrder(rawOrder: any, orderId?: number): Order {
    return {
        orderId: orderId ?? Number(rawOrder.orderId),
        buyer: rawOrder.buyer,
        seller: rawOrder.seller,
        underlyingName: rawOrder.underlyingName,
        underlyingCode: rawOrder.underlyingCode,
        market: rawOrder.market,
        country: rawOrder.country,
        refPrice: rawOrder.refPrice,
        direction: rawOrder.direction === 0 ? 'Call' : 'Put',
        notionalUSDT: Number(formatUnits(rawOrder.notionalUSDT, 18)),
        strikePrice: Number(formatUnits(rawOrder.strikePrice, 18)),
        expiryTimestamp: Number(rawOrder.expiryTimestamp),
        premiumRate: Number(rawOrder.premiumRate) / 100, // basis points to percentage
        premiumAmount: Number(formatUnits(rawOrder.premiumAmount, 18)),
        initialMargin: Number(formatUnits(rawOrder.initialMargin, 18)),
        currentMargin: Number(formatUnits(rawOrder.currentMargin, 18)),
        minMarginRate: Number(rawOrder.minMarginRate) / 100,
        liquidationRule: getLiquidationRuleName(rawOrder.liquidationRule),
        consecutiveDays: Number(rawOrder.consecutiveDays),
        dailyLimitPercent: Number(rawOrder.dailyLimitPercent),
        exerciseDelay: Number(rawOrder.exerciseDelay),
        sellerType: getSellerTypeName(rawOrder.sellerType),
        designatedSeller: rawOrder.designatedSeller,
        arbitrationWindow: Number(rawOrder.arbitrationWindow),
        marginCallDeadline: Number(rawOrder.marginCallDeadline),
        dividendAdjustment: rawOrder.dividendAdjustment,
        feedRule: rawOrder.feedRule === 0 ? 'NormalFeed' : 'VolumeBasedFeed',
        status: getOrderStatusName(rawOrder.status),
        createdAt: Number(rawOrder.createdAt),
        matchedAt: Number(rawOrder.matchedAt),
        settledAt: Number(rawOrder.settledAt),
        lastFeedPrice: Number(formatUnits(rawOrder.lastFeedPrice, 18)),
    };
}

/**
 * Transform raw contract Quote data to frontend Quote interface
 */
export function transformQuote(rawQuote: any, quoteId?: number): Quote {
    return {
        quoteId: quoteId ?? Number(rawQuote.quoteId),
        orderId: Number(rawQuote.orderId),
        seller: rawQuote.seller,
        sellerType: getSellerTypeName(rawQuote.sellerType),
        premiumRate: Number(rawQuote.premiumRate) / 100,
        premiumAmount: Number(formatUnits(rawQuote.premiumAmount, 18)),
        marginRate: Number(rawQuote.marginRate) / 100,
        marginAmount: Number(formatUnits(rawQuote.marginAmount, 18)),
        liquidationRule: getLiquidationRuleName(rawQuote.liquidationRule),
        consecutiveDays: Number(rawQuote.consecutiveDays),
        dailyLimitPercent: Number(rawQuote.dailyLimitPercent),
        createdAt: Number(rawQuote.createdAt),
        expiresAt: Number(rawQuote.expiresAt),
        status: getQuoteStatusName(rawQuote.status),
    };
}

/**
 * Transform raw FeedRequest data
 */
export function transformFeedRequest(rawRequest: any, requestId?: number): FeedRequest {
    return {
        requestId: requestId ?? Number(rawRequest.requestId),
        orderId: Number(rawRequest.orderId),
        feedType: getFeedTypeName(rawRequest.feedType),
        tier: getTierName(rawRequest.tier),
        deadline: Number(rawRequest.deadline),
        createdAt: Number(rawRequest.createdAt),
        totalFeeders: Number(rawRequest.totalFeeders),
        submittedCount: Number(rawRequest.submittedCount),
        finalPrice: Number(formatUnits(rawRequest.finalPrice, 18)),
        finalized: rawRequest.finalized,
    };
}

/**
 * Transform raw Feeder data
 */
export function transformFeeder(rawFeeder: any): Feeder {
    return {
        feederAddress: rawFeeder.feederAddress,
        stakedAmount: Number(formatUnits(rawFeeder.stakedAmount, 18)),
        completedFeeds: Number(rawFeeder.completedFeeds),
        rejectedFeeds: Number(rawFeeder.rejectedFeeds),
        registeredAt: Number(rawFeeder.registeredAt),
        isActive: rawFeeder.isActive,
        isBlacklisted: rawFeeder.isBlacklisted,
    };
}

// Helper functions for enum conversion

function getOrderStatusName(status: number): OrderStatus {
    const statuses: OrderStatus[] = [
        'RFQ_CREATED',
        'QUOTING',
        'MATCHED',
        'WAITING_INITIAL_FEED',
        'LIVE',
        'WAITING_FINAL_FEED',
        'PENDING_SETTLEMENT',
        'ARBITRATION',
        'SETTLED',
        'LIQUIDATED',
        'CANCELLED',
    ];
    return statuses[status] || 'RFQ_CREATED';
}

function getQuoteStatusName(status: number): QuoteStatus {
    const statuses: QuoteStatus[] = ['Active', 'Accepted', 'Rejected', 'Expired', 'Cancelled'];
    return statuses[status] || 'Active';
}

function getSellerTypeName(type: number): 'FreeSeller' | 'SeatSeller' | 'DesignatedSeller' {
    const types = ['FreeSeller', 'SeatSeller', 'DesignatedSeller'] as const;
    return types[type] || 'FreeSeller';
}

function getLiquidationRuleName(rule: number): 'NoLiquidation' | 'ConsecutiveLimitUp' | 'ConsecutiveDailyGain' {
    const rules = ['NoLiquidation', 'ConsecutiveLimitUp', 'ConsecutiveDailyGain'] as const;
    return rules[rule] || 'NoLiquidation';
}

function getFeedTypeName(type: number): 'Initial' | 'Dynamic' | 'Final' | 'Arbitration' {
    const types = ['Initial', 'Dynamic', 'Final', 'Arbitration'] as const;
    return types[type] || 'Initial';
}

function getTierName(tier: number): 'Tier_5_3' | 'Tier_7_5' | 'Tier_10_7' {
    const tiers = ['Tier_5_3', 'Tier_7_5', 'Tier_10_7'] as const;
    return tiers[tier] || 'Tier_5_3';
}

/**
 * Helper to format timestamp to readable date string
 */
export function formatDate(timestamp: number): string {
    return new Date(timestamp * 1000).toLocaleDateString('zh-CN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    });
}

/**
 * Helper to format amount with currency
 */
export function formatAmount(amount: number): string {
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: 0,
    }).format(amount);
}

/**
 * USDT 代币精度常量
 * 项目使用 18 位精度的 MockERC20 USDT
 * 所有 formatUnits / parseUnits 应使用此常量，禁止硬编码 6
 */
export const USDT_DECIMALS = 18;

/**
 * 将链上 bigint 金额转换为人类可读的 USDT 显示字符串
 * 使用 USDT_DECIMALS(18) 精度，支持 K/M 缩写
 *
 * @param val  链上原始值（bigint）
 * @param prefix  前缀符号，默认 "$"
 * @returns  格式化字符串，如 "$10,000" / "$1.5M"
 */
export function formatUSDTAmount(val: bigint | number | undefined | null, prefix = '$'): string {
    if (val === undefined || val === null) return `${prefix}0`;
    const num = Number(formatUnits(BigInt(val), USDT_DECIMALS));
    if (num >= 1e6) return `${prefix}${(num / 1e6).toFixed(2)}M`;
    if (num >= 1e3) return `${prefix}${(num / 1e3).toFixed(1)}K`;
    if (num >= 1) return `${prefix}${num.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
    if (num > 0) return `${prefix}${num.toFixed(4)}`;
    return `${prefix}0`;
}

/**
 * 将链上 bigint 金额转为纯数字（number），用于计算/比较
 * @param val  链上原始值
 */
export function usdtToNumber(val: bigint | number | undefined | null): number {
    if (val === undefined || val === null) return 0;
    return Number(formatUnits(BigInt(val), USDT_DECIMALS));
}
