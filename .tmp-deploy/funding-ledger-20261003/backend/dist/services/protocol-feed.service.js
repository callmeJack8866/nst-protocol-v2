"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizePrice = normalizePrice;
exports.formatProtocolOrder = formatProtocolOrder;
exports.createProtocolFeedRequest = createProtocolFeedRequest;
exports.getClientOrder = getClientOrder;
exports.getProtocolOrderStatus = getProtocolOrderStatus;
exports.getProtocolOrderResult = getProtocolOrderResult;
exports.listProtocolOrders = listProtocolOrders;
const database_1 = __importDefault(require("../config/database"));
const index_1 = require("../index");
const ipfs_service_1 = require("./ipfs.service");
const nst_callback_service_1 = require("./nst-callback.service");
const protocol_store_service_1 = require("./protocol-store.service");
const VALID_FEED_TYPES = ['INITIAL', 'DYNAMIC', 'SETTLEMENT', 'FINAL', 'ARBITRATION'];
const FEED_TYPE_REWARD_MULTIPLIER = {
    INITIAL: 1,
    DYNAMIC: 1.5,
    SETTLEMENT: 2,
    FINAL: 2,
    ARBITRATION: 3,
};
const FEED_TYPE_TIMEOUT = {
    INITIAL: { grabTimeout: 300, feedTimeout: 600, orderTTL: 604800 },
    DYNAMIC: { grabTimeout: 120, feedTimeout: 300, orderTTL: 604800 },
    SETTLEMENT: { grabTimeout: 180, feedTimeout: 480, orderTTL: 604800 },
    FINAL: { grabTimeout: 180, feedTimeout: 480, orderTTL: 604800 },
    ARBITRATION: { grabTimeout: 600, feedTimeout: 1800, orderTTL: 604800 },
};
const FEED_TYPE_FEE = {
    INITIAL: 5,
    DYNAMIC: 5,
    SETTLEMENT: 10,
    FINAL: 10,
    ARBITRATION: 20,
};
function normalizePrice(value) {
    if (value === null || value === undefined || value === '')
        return null;
    const parsed = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
function normalizeString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}
function calculateConsensusConfig(notionalAmount) {
    if (notionalAmount >= 5000000)
        return { requiredFeeders: 10, consensusThreshold: '7/10' };
    if (notionalAmount >= 1000000)
        return { requiredFeeders: 7, consensusThreshold: '5/7' };
    if (notionalAmount >= 100000)
        return { requiredFeeders: 5, consensusThreshold: '3/5' };
    return { requiredFeeders: 3, consensusThreshold: '2/3' };
}
function calculateReward(notionalAmount, feedType) {
    const baseReward = 10;
    const bonusRate = 0.0001;
    const multiplier = FEED_TYPE_REWARD_MULTIPLIER[feedType] || 1;
    return (baseReward + notionalAmount * bonusRate) * multiplier;
}
function parseJsonArray(value) {
    if (!value)
        return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.map(String) : [];
    }
    catch {
        return [];
    }
}
function callbackHostAllowed(client, callbackUrl) {
    if (!callbackUrl)
        return true;
    let host;
    try {
        host = new URL(callbackUrl).host.toLowerCase();
    }
    catch {
        return false;
    }
    const allowedHosts = parseJsonArray(client.allowedCallbackHosts);
    if (allowedHosts.length === 0)
        return true;
    return allowedHosts.map((item) => item.toLowerCase()).includes(host);
}
function serializeSpecialConditions(value) {
    if (!value)
        return '[]';
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            return JSON.stringify(Array.isArray(parsed) ? parsed : [parsed]);
        }
        catch {
            return JSON.stringify([value]);
        }
    }
    return JSON.stringify(value);
}
function formatProtocolOrder(order) {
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
async function findExistingOrder(client, input) {
    if (!input.externalOrderId)
        return null;
    const feedType = input.feedType || 'SETTLEMENT';
    return (0, protocol_store_service_1.findExistingRuntimeOrder)(client, String(input.externalOrderId), feedType);
}
async function createProtocolFeedRequest(client, input) {
    const required = ['symbol', 'market', 'country', 'exchange', 'feedType', 'notionalAmount'];
    const missing = required.filter((field) => !normalizeString(input[field]) && field !== 'notionalAmount');
    if (input.notionalAmount === undefined || input.notionalAmount === null || input.notionalAmount === '') {
        missing.push('notionalAmount');
    }
    if (missing.length > 0) {
        const error = new Error('Missing required fields');
        error.statusCode = 400;
        error.details = { required, missing };
        throw error;
    }
    const feedType = String(input.feedType || 'SETTLEMENT').toUpperCase();
    if (!VALID_FEED_TYPES.includes(feedType)) {
        const error = new Error(`Invalid feedType. Must be one of: ${VALID_FEED_TYPES.join(', ')}`);
        error.statusCode = 400;
        throw error;
    }
    const amount = Number(input.notionalAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
        const error = new Error('notionalAmount must be a positive number');
        error.statusCode = 400;
        throw error;
    }
    if (input.callbackUrl) {
        try {
            new URL(input.callbackUrl);
        }
        catch {
            const error = new Error('Invalid callbackUrl format');
            error.statusCode = 400;
            throw error;
        }
        if (!callbackHostAllowed(client, input.callbackUrl)) {
            const error = new Error('callbackUrl host is not allowed for this client');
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
    const order = await (0, protocol_store_service_1.createRuntimeOrder)({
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
    (0, ipfs_service_1.uploadOrderToIPFS)({
        id: order.id,
        symbol: order.symbol,
        market: order.market,
        feedType: order.feedType,
        notionalAmount: order.notionalAmount,
        specialConditions: Array.isArray(input.specialConditions) ? input.specialConditions : [],
        createdAt: order.createdAt,
    }).then(async (ipfsHash) => {
        await (0, protocol_store_service_1.updateRuntimeOrderIpfsHash)(order.id, ipfsHash);
    }).catch((error) => {
        console.warn(`IPFS upload failed for protocol order ${order.id}:`, error);
    });
    index_1.io.emit('order:new', order);
    index_1.io.to(`market:${order.market}`).emit('order:new', order);
    (0, nst_callback_service_1.sendProtocolWebhook)(order, 'feed_request.created', {
        order: formatProtocolOrder(order),
    }).catch((error) => {
        console.warn(`Webhook feed_request.created failed for ${order.id}:`, error?.message || error);
    });
    return { order, created: true };
}
async function getClientOrder(client, orderId) {
    const order = await (0, protocol_store_service_1.getClientRuntimeOrder)(client, orderId);
    if (!order) {
        const error = new Error('Order not found');
        error.statusCode = 404;
        throw error;
    }
    return order;
}
async function getProtocolOrderStatus(client, orderId) {
    const order = await getClientOrder(client, orderId);
    const submissionCount = await database_1.default.priceSubmission.count({ where: { orderId } });
    return {
        ...formatProtocolOrder(order),
        submissionCount,
        isExpired: order.expiresAt ? new Date() > order.expiresAt : false,
    };
}
async function getProtocolOrderResult(client, orderId) {
    const order = await getClientOrder(client, orderId);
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
    const submissions = await database_1.default.priceSubmission.findMany({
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
async function listProtocolOrders(client, query) {
    const take = Math.min(Number(query.limit) || 50, 200);
    const skip = Number(query.offset) || 0;
    const { orders, total } = await (0, protocol_store_service_1.listClientRuntimeOrders)(client, {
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
//# sourceMappingURL=protocol-feed.service.js.map