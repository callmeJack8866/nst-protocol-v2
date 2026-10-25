"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatProtocolArbitrationCase = formatProtocolArbitrationCase;
exports.createProtocolArbitrationCase = createProtocolArbitrationCase;
exports.listProtocolArbitrationCases = listProtocolArbitrationCases;
exports.getProtocolArbitrationCase = getProtocolArbitrationCase;
const database_1 = __importDefault(require("../config/database"));
const index_1 = require("../index");
const protocol_store_service_1 = require("./protocol-store.service");
const FEED_TYPE_PRIORITY = ['ARBITRATION', 'SETTLEMENT', 'FINAL', 'DYNAMIC', 'INITIAL'];
function badRequest(message, code = 'BAD_REQUEST') {
    const error = new Error(message);
    error.statusCode = 400;
    error.code = code;
    return error;
}
function notFound(message, code = 'NOT_FOUND') {
    const error = new Error(message);
    error.statusCode = 404;
    error.code = code;
    return error;
}
function normalizeString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}
function normalizeNumber(value, fallback) {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
function serializeEvidence(value, metadata) {
    const base = Array.isArray(value) ? value.map(String) : [];
    const entries = [...base];
    if (Object.keys(metadata).length > 0) {
        entries.push(JSON.stringify(metadata));
    }
    return JSON.stringify(entries);
}
async function findProtocolOrder(client, input) {
    const orderId = normalizeString(input.orderId);
    if (orderId) {
        const order = await (0, protocol_store_service_1.getClientRuntimeOrder)(client, orderId);
        if (order)
            return order;
    }
    const externalOrderId = normalizeString(input.externalOrderId);
    if (externalOrderId) {
        const requestedFeedType = normalizeString(input.feedType)?.toUpperCase();
        const feedTypes = requestedFeedType ? [requestedFeedType] : FEED_TYPE_PRIORITY;
        for (const feedType of feedTypes) {
            const order = await (0, protocol_store_service_1.findExistingRuntimeOrder)(client, externalOrderId, feedType);
            if (order)
                return order;
        }
    }
    return null;
}
async function ensureProtocolInitiator(client) {
    const address = `protocol:${client.id}`;
    return database_1.default.feeder.upsert({
        where: { address },
        update: {
            nickname: `${client.name} Protocol`,
        },
        create: {
            address,
            nickname: `${client.name} Protocol`,
            rank: 'S',
            stakedAmount: 0,
            stakeType: 'USDT',
            accuracyRate: 100,
            totalFeeds: 0,
            totalEarnings: 0,
            xp: 0,
        },
    });
}
async function createShadowArbitrationOrder(client, input) {
    const snapshot = input.orderSnapshot && typeof input.orderSnapshot === 'object'
        ? input.orderSnapshot
        : {};
    const symbol = normalizeString(input.symbol) || normalizeString(snapshot.symbol) || normalizeString(snapshot.underlyingCode) || normalizeString(snapshot.underlyingName);
    const externalOrderId = normalizeString(input.externalOrderId);
    if (!symbol || !externalOrderId) {
        throw notFound('No matching FeedEngine order found for this client. Provide orderId, or provide externalOrderId plus symbol/orderSnapshot to create an arbitration shadow order.', 'ORDER_NOT_FOUND');
    }
    return (0, protocol_store_service_1.createRuntimeOrder)({
        symbol,
        market: normalizeString(input.market) || normalizeString(snapshot.market) || 'CRYPTO',
        country: normalizeString(input.country) || normalizeString(snapshot.country) || 'GLOBAL',
        exchange: normalizeString(input.exchange) || normalizeString(snapshot.exchange) || 'BINANCE',
        feedType: 'ARBITRATION',
        notionalAmount: normalizeNumber(input.notionalAmount ?? snapshot.notionalAmount ?? snapshot.notionalUSDT, 0.01),
        requiredFeeders: 3,
        consensusThreshold: '2/3',
        specialConditions: JSON.stringify([{ type: 'ARBITRATION_SHADOW_ORDER', externalOrderId }]),
        rewardAmount: 30,
        feeAmount: 20,
        grabTimeout: 600,
        feedTimeout: 1800,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: 'DISPUTED',
        protocolClientId: client.id,
        sourceProtocol: client.name,
        externalOrderId,
        externalRequestId: normalizeString(input.externalCaseId) || normalizeString(input.txHash) || null,
        referencePrice: normalizeNumber(input.referencePrice ?? snapshot.referencePrice ?? snapshot.refPrice, 0) || null,
        suggestedPrice: normalizeNumber(input.suggestedPrice ?? snapshot.suggestedPrice, 0) || null,
        referenceSource: normalizeString(input.referenceSource) || 'protocol_arbitration',
        callbackUrl: normalizeString(input.callbackUrl),
    });
}
function formatProtocolArbitrationCase(item) {
    const metadata = parseCaseMetadata(item.evidenceUrls);
    return {
        id: item.id,
        caseId: item.id,
        orderId: item.orderId,
        protocolClientId: metadata.protocolClientId,
        sourceProtocol: metadata.sourceProtocol,
        externalOrderId: metadata.externalOrderId,
        externalCaseId: metadata.externalCaseId,
        status: item.status,
        disputeReason: item.disputeReason,
        description: item.description,
        caseType: item.caseType,
        depositAmount: item.depositAmount,
        depositPaid: item.depositPaid,
        requiredVotes: item.requiredVotes,
        votingDeadline: item.votingDeadline,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
    };
}
function parseCaseMetadata(evidenceUrls) {
    if (!evidenceUrls)
        return {};
    try {
        const parsed = JSON.parse(evidenceUrls);
        if (!Array.isArray(parsed))
            return {};
        for (const item of parsed) {
            if (typeof item !== 'string')
                continue;
            try {
                const maybeMeta = JSON.parse(item);
                if (maybeMeta && typeof maybeMeta === 'object' && maybeMeta.protocolClientId)
                    return maybeMeta;
            }
            catch {
                // ignore regular evidence URLs
            }
        }
    }
    catch {
        return {};
    }
    return {};
}
async function createProtocolArbitrationCase(client, input) {
    const externalCaseId = normalizeString(input.externalCaseId);
    if (externalCaseId) {
        const clientOrders = await findClientOrderIds(client, normalizeString(input.externalOrderId));
        const existing = clientOrders.length ? await database_1.default.arbitrationCase.findFirst({
            where: {
                orderId: { in: clientOrders },
                evidenceUrls: { contains: externalCaseId },
            },
            orderBy: { createdAt: 'desc' },
        }) : null;
        if (existing)
            return { case: existing, created: false };
    }
    const disputeReason = normalizeString(input.disputeReason);
    if (!disputeReason)
        throw badRequest('disputeReason is required', 'DISPUTE_REASON_REQUIRED');
    const order = await findProtocolOrder(client, input) || await createShadowArbitrationOrder(client, input);
    const existingForOrder = await database_1.default.arbitrationCase.findFirst({
        where: {
            orderId: order.id,
            status: { in: ['PENDING', 'VOTING'] },
        },
        orderBy: { createdAt: 'desc' },
    });
    if (existingForOrder)
        return { case: existingForOrder, created: false };
    const initiator = await ensureProtocolInitiator(client);
    const caseType = normalizeString(input.caseType)?.toUpperCase() || (Number(order.notionalAmount || 0) >= 1000000 ? 'ADVANCED' : 'NORMAL');
    const votingDeadline = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const evidenceUrls = serializeEvidence(input.evidenceUrls, {
        protocolClientId: client.id,
        sourceProtocol: client.name,
        txHash: normalizeString(input.txHash),
        externalOrderId: normalizeString(input.externalOrderId) || order.externalOrderId,
        externalCaseId,
        orderSnapshot: input.orderSnapshot && typeof input.orderSnapshot === 'object' ? input.orderSnapshot : undefined,
    });
    const arbitrationCase = await database_1.default.arbitrationCase.create({
        data: {
            orderId: order.id,
            initiatorId: initiator.id,
            initiatorType: 'PROTOCOL',
            disputeReason,
            description: normalizeString(input.description) || '',
            evidenceUrls,
            caseType,
            depositAmount: normalizeNumber(input.depositAmount, 50),
            depositPaid: Boolean(normalizeString(input.txHash)),
            depositTxHash: normalizeString(input.txHash),
            status: normalizeString(input.txHash) ? 'VOTING' : 'PENDING',
            requiredVotes: Math.max(1, Math.floor(normalizeNumber(input.requiredVotes, caseType === 'ADVANCED' ? 5 : 3))),
            votingDeadline,
        },
    });
    index_1.io.emit('arbitration:new', { caseId: arbitrationCase.id, protocolClientId: client.id, externalOrderId: normalizeString(input.externalOrderId) || order.externalOrderId });
    return { case: arbitrationCase, created: true };
}
async function listProtocolArbitrationCases(client, query) {
    const status = normalizeString(query.status);
    const externalOrderId = normalizeString(query.externalOrderId);
    const orderIds = await findClientOrderIds(client, externalOrderId);
    const where = {
        orderId: { in: orderIds.length ? orderIds : ['__none__'] },
    };
    if (status)
        where.status = status;
    const cases = await database_1.default.arbitrationCase.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: Math.min(100, Math.max(1, Number(query.limit) || 50)),
    });
    return { cases: cases.map(formatProtocolArbitrationCase), total: cases.length };
}
async function getProtocolArbitrationCase(client, caseId) {
    const orderIds = await findClientOrderIds(client);
    const item = await database_1.default.arbitrationCase.findFirst({
        where: {
            id: caseId,
            orderId: { in: orderIds.length ? orderIds : ['__none__'] },
        },
    });
    if (!item)
        throw notFound('Arbitration case not found', 'CASE_NOT_FOUND');
    return formatProtocolArbitrationCase(item);
}
async function findClientOrderIds(client, externalOrderId) {
    const where = {
        OR: [
            { protocolClientId: client.id },
            { sourceProtocol: client.name },
        ],
    };
    if (externalOrderId)
        where.externalOrderId = externalOrderId;
    const orders = await database_1.default.order.findMany({ where, select: { id: true }, take: 500 });
    return orders.map((order) => order.id);
}
//# sourceMappingURL=protocol-arbitration.service.js.map