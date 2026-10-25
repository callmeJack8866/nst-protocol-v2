import prisma from '../config/database';
import { io } from '../index';
import { uploadOrderToIPFS } from './ipfs.service';
import { sendProtocolWebhook } from './nst-callback.service';
import {
    createRuntimeOrder,
    findExistingRuntimeOrder,
    getClientRuntimeOrder,
    listClientRuntimeOrders,
    updateRuntimeOrderIpfsHash,
} from './protocol-store.service';

const VALID_FEED_TYPES = ['INITIAL', 'DYNAMIC', 'SETTLEMENT', 'FINAL', 'ARBITRATION'];

const FEED_TYPE_REWARD_MULTIPLIER: Record<string, number> = {
    INITIAL: 1,
    DYNAMIC: 1.5,
    SETTLEMENT: 2,
    FINAL: 2,
    ARBITRATION: 3,
};

const FEED_TYPE_TIMEOUT: Record<string, { grabTimeout: number; feedTimeout: number; orderTTL: number }> = {
    INITIAL: { grabTimeout: 300, feedTimeout: 600, orderTTL: 604800 },
    DYNAMIC: { grabTimeout: 120, feedTimeout: 300, orderTTL: 604800 },
    SETTLEMENT: { grabTimeout: 180, feedTimeout: 480, orderTTL: 604800 },
    FINAL: { grabTimeout: 180, feedTimeout: 480, orderTTL: 604800 },
    ARBITRATION: { grabTimeout: 600, feedTimeout: 1800, orderTTL: 604800 },
};

const FEED_TYPE_FEE: Record<string, number> = {
    INITIAL: 5,
    DYNAMIC: 5,
    SETTLEMENT: 10,
    FINAL: 10,
    ARBITRATION: 20,
};

export interface CreateFeedRequestInput {
    symbol: string;
    market: string;
    country: string;
    exchange: string;
    feedType: string;
    notionalAmount: number | string;
    specialConditions?: unknown;
    callbackUrl?: string;
    externalOrderId?: string;
    externalRequestId?: string;
    referencePrice?: number | string | null;
    refPrice?: number | string | null;
    suggestedPrice?: number | string | null;
    referenceSource?: string;
    rewardAmount?: number | string;
    grabTimeout?: number;
    feedTimeout?: number;
}

export function normalizePrice(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const parsed = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeString(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function calculateConsensusConfig(notionalAmount: number) {
    if (notionalAmount >= 5000000) return { requiredFeeders: 10, consensusThreshold: '7/10' };
    if (notionalAmount >= 1000000) return { requiredFeeders: 7, consensusThreshold: '5/7' };
    if (notionalAmount >= 100000) return { requiredFeeders: 5, consensusThreshold: '3/5' };
    return { requiredFeeders: 3, consensusThreshold: '2/3' };
}

function calculateReward(notionalAmount: number, feedType: string): number {
    const baseReward = 10;
    const bonusRate = 0.0001;
    const multiplier = FEED_TYPE_REWARD_MULTIPLIER[feedType] || 1;
    return (baseReward + notionalAmount * bonusRate) * multiplier;
}

function parseJsonArray(value: string | null | undefined): string[] {
    if (!value) return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
        return [];
    }
}

function callbackHostAllowed(client: any, callbackUrl?: string): boolean {
    if (!callbackUrl) return true;

    let host: string;
    try {
        host = new URL(callbackUrl).host.toLowerCase();
    } catch {
        return false;
    }

    const allowedHosts = parseJsonArray(client.allowedCallbackHosts);
    if (allowedHosts.length === 0) return true;
    return allowedHosts.map((item) => item.toLowerCase()).includes(host);
}

function serializeSpecialConditions(value: unknown): string {
    if (!value) return '[]';
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            return JSON.stringify(Array.isArray(parsed) ? parsed : [parsed]);
        } catch {
            return JSON.stringify([value]);
        }
    }
    return JSON.stringify(value);
}

export function formatProtocolOrder(order: any) {
    return {
        id: order.id,
        orderId: order.id,
        symbol: order.symbol,
        market: order.market,
        country: order.country,
        exchange: order.exchange,
        feedType: order.feedType,
        notionalAmount: order.notionalAmount,
        requiredFeeders: order.requiredFeeders,
        consensusThreshold: order.consensusThreshold,
        status: order.status,
        finalPrice: order.finalPrice,
        referencePrice: order.referencePrice,
        suggestedPrice: order.suggestedPrice,
        referenceSource: order.referenceSource,
        sourceProtocol: order.sourceProtocol,
        externalOrderId: order.externalOrderId,
        externalRequestId: order.externalRequestId,
        ipfsHash: order.ipfsHash,
        settledAt: order.settledAt,
        expiresAt: order.expiresAt,
        createdAt: order.createdAt,
    };
}

async function findExistingOrder(client: any, input: CreateFeedRequestInput) {
    if (!input.externalOrderId) return null;
    const feedType = input.feedType || 'SETTLEMENT';
    return findExistingRuntimeOrder(client, String(input.externalOrderId), feedType);
}

export async function createProtocolFeedRequest(client: any, input: CreateFeedRequestInput) {
    const required = ['symbol', 'market', 'country', 'exchange', 'feedType', 'notionalAmount'] as const;
    const missing = required.filter((field) => !normalizeString((input as any)[field]) && field !== 'notionalAmount');
    if (input.notionalAmount === undefined || input.notionalAmount === null || input.notionalAmount === '') {
        missing.push('notionalAmount' as any);
    }
    if (missing.length > 0) {
        const error: any = new Error('Missing required fields');
        error.statusCode = 400;
        error.details = { required, missing };
        throw error;
    }

    const feedType = String(input.feedType || 'SETTLEMENT').toUpperCase();
    if (!VALID_FEED_TYPES.includes(feedType)) {
        const error: any = new Error(`Invalid feedType. Must be one of: ${VALID_FEED_TYPES.join(', ')}`);
        error.statusCode = 400;
        throw error;
    }

    const amount = Number(input.notionalAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
        const error: any = new Error('notionalAmount must be a positive number');
        error.statusCode = 400;
        throw error;
    }

    if (input.callbackUrl) {
        try {
            new URL(input.callbackUrl);
        } catch {
            const error: any = new Error('Invalid callbackUrl format');
            error.statusCode = 400;
            throw error;
        }

        if (!callbackHostAllowed(client, input.callbackUrl)) {
            const error: any = new Error('callbackUrl host is not allowed for this client');
            error.statusCode = 403;
            error.code = 'CALLBACK_HOST_NOT_ALLOWED';
            throw error;
        }
    }

    const existingOrder = await findExistingOrder(client, { ...input, feedType });
    if (existingOrder) {
        return { order: existingOrder, created: false };
    }

    const { requiredFeeders, consensusThreshold } = calculateConsensusConfig(amount);
    const timeout = FEED_TYPE_TIMEOUT[feedType] || FEED_TYPE_TIMEOUT.INITIAL;
    const expiresAt = new Date(Date.now() + timeout.orderTTL * 1000);
    const referencePrice = normalizePrice(input.referencePrice) ?? normalizePrice(input.refPrice);
    const suggestedPrice = normalizePrice(input.suggestedPrice) ?? referencePrice;
    const overrideAllowed = Boolean(client.allowOverrides);

    const order = await createRuntimeOrder({
        symbol: String(input.symbol).trim(),
        market: String(input.market).trim(),
        country: String(input.country).trim(),
        exchange: String(input.exchange).trim(),
        feedType,
        notionalAmount: amount,
        requiredFeeders,
        consensusThreshold,
        specialConditions: serializeSpecialConditions(input.specialConditions),
        rewardAmount: overrideAllowed && input.rewardAmount ? Number(input.rewardAmount) : calculateReward(amount, feedType),
        feeAmount: FEED_TYPE_FEE[feedType] || 5,
        grabTimeout: overrideAllowed && input.grabTimeout ? Number(input.grabTimeout) : timeout.grabTimeout,
        feedTimeout: overrideAllowed && input.feedTimeout ? Number(input.feedTimeout) : timeout.feedTimeout,
        expiresAt,
        protocolClientId: client.id,
        sourceProtocol: client.name,
        externalOrderId: input.externalOrderId ? String(input.externalOrderId) : null,
        externalRequestId: input.externalRequestId ? String(input.externalRequestId) : null,
        referencePrice,
        suggestedPrice,
        referenceSource: input.referenceSource || (referencePrice ? 'client' : null),
        callbackUrl: input.callbackUrl || null,
        status: 'OPEN',
    });

    uploadOrderToIPFS({
        id: order.id,
        symbol: order.symbol,
        market: order.market,
        feedType: order.feedType,
        notionalAmount: order.notionalAmount,
        specialConditions: Array.isArray(input.specialConditions) ? input.specialConditions : [],
        createdAt: order.createdAt,
    }).then(async (ipfsHash) => {
        await updateRuntimeOrderIpfsHash(order.id, ipfsHash);
    }).catch((error) => {
        console.warn(`IPFS upload failed for protocol order ${order.id}:`, error);
    });

    io.emit('order:new', order);
    io.to(`market:${order.market}`).emit('order:new', order);

    sendProtocolWebhook(order, 'feed_request.created', {
        order: formatProtocolOrder(order),
    }).catch((error) => {
        console.warn(`Webhook feed_request.created failed for ${order.id}:`, error?.message || error);
    });

    return { order, created: true };
}

export async function getClientOrder(client: any, orderId: string) {
    const order = await getClientRuntimeOrder(client, orderId);

    if (!order) {
        const error: any = new Error('Order not found');
        error.statusCode = 404;
        throw error;
    }

    return order;
}

export async function getProtocolOrderStatus(client: any, orderId: string) {
    const order = await getClientOrder(client, orderId);
    const submissionCount = await prisma.priceSubmission.count({ where: { orderId } });
    return {
        ...formatProtocolOrder(order),
        submissionCount,
        isExpired: order.expiresAt ? new Date() > order.expiresAt : false,
    };
}

export async function getProtocolOrderResult(client: any, orderId: string) {
    const order = await getClientOrder(client, orderId) as any;

    if (order.status !== 'SETTLED') {
        return {
            settled: false,
            order: {
                id: order.id,
                status: order.status,
                message: 'Order has not been settled yet',
            },
        };
    }

    const submissions = await prisma.priceSubmission.findMany({
        where: { orderId },
        select: {
            feederId: true,
            revealedPrice: true,
            deviation: true,
            rewardEarned: true,
            xpEarned: true,
            createdAt: true,
            isValid: true,
        },
        orderBy: { createdAt: 'asc' },
    });

    return {
        settled: true,
        result: {
            orderId: order.id,
            externalOrderId: order.externalOrderId,
            externalRequestId: order.externalRequestId,
            consensusPrice: order.finalPrice,
            referencePrice: order.referencePrice,
            suggestedPrice: order.suggestedPrice,
            referenceSource: order.referenceSource,
            settledAt: order.settledAt,
            feederCount: submissions.length,
            submissions: submissions.map((submission) => ({
                feederId: submission.feederId,
                price: submission.revealedPrice,
                deviation: submission.deviation,
                rewardEarned: submission.rewardEarned,
                xpEarned: submission.xpEarned,
                submittedAt: submission.createdAt,
                isValid: submission.isValid,
            })),
            ipfsHash: order.ipfsHash,
        },
    };
}

export async function listProtocolOrders(client: any, query: Record<string, unknown>) {
    const take = Math.min(Number(query.limit) || 50, 200);
    const skip = Number(query.offset) || 0;
    const { orders, total } = await listClientRuntimeOrders(client, {
        status: query.status ? String(query.status) : undefined,
        since: query.since ? String(query.since) : undefined,
        limit: take,
        offset: skip,
    });

    return {
        orders: orders.map(formatProtocolOrder),
        pagination: {
            total,
            limit: take,
            offset: skip,
            hasMore: skip + take < total,
        },
    };
}
