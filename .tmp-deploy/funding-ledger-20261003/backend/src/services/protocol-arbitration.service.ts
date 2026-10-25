import prisma from '../config/database';
import { io } from '../index';
import { createRuntimeOrder, findExistingRuntimeOrder, getClientRuntimeOrder } from './protocol-store.service';

const FEED_TYPE_PRIORITY = ['ARBITRATION', 'SETTLEMENT', 'FINAL', 'DYNAMIC', 'INITIAL'];

function badRequest(message: string, code = 'BAD_REQUEST') {
    const error: any = new Error(message);
    error.statusCode = 400;
    error.code = code;
    return error;
}

function notFound(message: string, code = 'NOT_FOUND') {
    const error: any = new Error(message);
    error.statusCode = 404;
    error.code = code;
    return error;
}

function normalizeString(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizeNumber(value: unknown, fallback: number): number {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function serializeEvidence(value: unknown, metadata: Record<string, unknown>): string {
    const base = Array.isArray(value) ? value.map(String) : [];
    const entries = [...base];
    if (Object.keys(metadata).length > 0) {
        entries.push(JSON.stringify(metadata));
    }
    return JSON.stringify(entries);
}

async function findProtocolOrder(client: any, input: CreateProtocolArbitrationInput) {
    const orderId = normalizeString(input.orderId);
    if (orderId) {
        const order = await getClientRuntimeOrder(client, orderId);
        if (order) return order;
    }

    const externalOrderId = normalizeString(input.externalOrderId);
    if (externalOrderId) {
        const requestedFeedType = normalizeString(input.feedType)?.toUpperCase();
        const feedTypes = requestedFeedType ? [requestedFeedType] : FEED_TYPE_PRIORITY;
        for (const feedType of feedTypes) {
            const order = await findExistingRuntimeOrder(client, externalOrderId, feedType);
            if (order) return order;
        }
    }

    return null;
}

async function ensureProtocolInitiator(client: any) {
    const address = `protocol:${client.id}`;
    return prisma.feeder.upsert({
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

async function createShadowArbitrationOrder(client: any, input: CreateProtocolArbitrationInput) {
    const snapshot = input.orderSnapshot && typeof input.orderSnapshot === 'object'
        ? input.orderSnapshot as Record<string, unknown>
        : {};
    const symbol = normalizeString(input.symbol) || normalizeString(snapshot.symbol) || normalizeString(snapshot.underlyingCode) || normalizeString(snapshot.underlyingName);
    const externalOrderId = normalizeString(input.externalOrderId);
    if (!symbol || !externalOrderId) {
        throw notFound('No matching FeedEngine order found for this client. Provide orderId, or provide externalOrderId plus symbol/orderSnapshot to create an arbitration shadow order.', 'ORDER_NOT_FOUND');
    }

    return createRuntimeOrder({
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

export interface CreateProtocolArbitrationInput {
    orderId?: string;
    externalOrderId?: string;
    externalCaseId?: string;
    feedType?: string;
    disputeReason?: string;
    description?: string;
    evidenceUrls?: unknown;
    txHash?: string;
    callbackUrl?: string;
    symbol?: string;
    market?: string;
    country?: string;
    exchange?: string;
    notionalAmount?: number | string;
    referencePrice?: number | string;
    suggestedPrice?: number | string;
    referenceSource?: string;
    orderSnapshot?: unknown;
    depositAmount?: number | string;
    requiredVotes?: number | string;
    caseType?: string;
}

export function formatProtocolArbitrationCase(item: any) {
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

function parseCaseMetadata(evidenceUrls: string | null | undefined): Record<string, any> {
    if (!evidenceUrls) return {};
    try {
        const parsed = JSON.parse(evidenceUrls);
        if (!Array.isArray(parsed)) return {};
        for (const item of parsed) {
            if (typeof item !== 'string') continue;
            try {
                const maybeMeta = JSON.parse(item);
                if (maybeMeta && typeof maybeMeta === 'object' && maybeMeta.protocolClientId) return maybeMeta;
            } catch {
                // ignore regular evidence URLs
            }
        }
    } catch {
        return {};
    }
    return {};
}

export async function createProtocolArbitrationCase(client: any, input: CreateProtocolArbitrationInput) {
    const externalCaseId = normalizeString(input.externalCaseId);
    if (externalCaseId) {
        const clientOrders = await findClientOrderIds(client, normalizeString(input.externalOrderId));
        const existing = clientOrders.length ? await prisma.arbitrationCase.findFirst({
            where: {
                orderId: { in: clientOrders },
                evidenceUrls: { contains: externalCaseId },
            },
            orderBy: { createdAt: 'desc' },
        }) : null;
        if (existing) return { case: existing, created: false };
    }

    const disputeReason = normalizeString(input.disputeReason);
    if (!disputeReason) throw badRequest('disputeReason is required', 'DISPUTE_REASON_REQUIRED');

    const order = await findProtocolOrder(client, input) || await createShadowArbitrationOrder(client, input);
    const existingForOrder = await prisma.arbitrationCase.findFirst({
        where: {
            orderId: order.id,
            status: { in: ['PENDING', 'VOTING'] },
        },
        orderBy: { createdAt: 'desc' },
    });
    if (existingForOrder) return { case: existingForOrder, created: false };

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

    const arbitrationCase = await prisma.arbitrationCase.create({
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
        } as any,
    });

    io.emit('arbitration:new', { caseId: arbitrationCase.id, protocolClientId: client.id, externalOrderId: normalizeString(input.externalOrderId) || order.externalOrderId });
    return { case: arbitrationCase, created: true };
}

export async function listProtocolArbitrationCases(client: any, query: Record<string, unknown>) {
    const status = normalizeString(query.status);
    const externalOrderId = normalizeString(query.externalOrderId);
    const orderIds = await findClientOrderIds(client, externalOrderId);
    const where: any = {
        orderId: { in: orderIds.length ? orderIds : ['__none__'] },
    };
    if (status) where.status = status;

    const cases = await prisma.arbitrationCase.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: Math.min(100, Math.max(1, Number(query.limit) || 50)),
    });
    return { cases: cases.map(formatProtocolArbitrationCase), total: cases.length };
}

export async function getProtocolArbitrationCase(client: any, caseId: string) {
    const orderIds = await findClientOrderIds(client);
    const item = await prisma.arbitrationCase.findFirst({
        where: {
            id: caseId,
            orderId: { in: orderIds.length ? orderIds : ['__none__'] },
        },
    });
    if (!item) throw notFound('Arbitration case not found', 'CASE_NOT_FOUND');
    return formatProtocolArbitrationCase(item);
}

async function findClientOrderIds(client: any, externalOrderId?: string | null): Promise<string[]> {
    const where: any = {
        OR: [
            { protocolClientId: client.id },
            { sourceProtocol: client.name },
        ],
    };
    if (externalOrderId) where.externalOrderId = externalOrderId;
    const orders = await prisma.order.findMany({ where, select: { id: true }, take: 500 });
    return orders.map((order) => order.id);
}
