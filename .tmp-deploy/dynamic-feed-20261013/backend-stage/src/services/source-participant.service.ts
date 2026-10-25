import { getNstFeedProtocolContract, getNstOptionsCoreContract } from './blockchain.service';

type SourceOrder = {
    sourceProtocol?: string | null;
    externalOrderId?: string | null;
    externalRequestId?: string | null;
};

type ParticipantSnapshot = {
    addresses: Set<string>;
    expiresAt: number;
};

const participantCache = new Map<string, ParticipantSnapshot>();
const CACHE_TTL_MS = 5 * 60 * 1000;

export class SourceParticipantNotEligibleError extends Error {
    readonly code = 'SOURCE_PARTICIPANT_NOT_ELIGIBLE';

    constructor() {
        super('订单买方、卖方或请求发起方不能参与本订单喂价，请使用独立喂价钱包');
    }
}

function normalizeAddress(value: unknown): string | null {
    const address = String(value || '').toLowerCase();
    return /^0x[0-9a-f]{40}$/.test(address) ? address : null;
}

async function loadNstParticipants(order: SourceOrder): Promise<Set<string>> {
    const cacheKey = `${order.externalOrderId || ''}:${order.externalRequestId || ''}`;
    const cached = participantCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.addresses;

    const addresses = new Set<string>();
    const optionsCore = getNstOptionsCoreContract();
    const feedProtocol = getNstFeedProtocolContract();
    if (!optionsCore || !feedProtocol) {
        throw new Error('NST participant verification contracts are not configured');
    }

    if (order.externalOrderId) {
        const sourceOrder = await optionsCore.getOrder(order.externalOrderId);
        [sourceOrder.buyer, sourceOrder.seller, sourceOrder.designatedSeller]
            .map(normalizeAddress)
            .filter((address): address is string => Boolean(address))
            .forEach(address => addresses.add(address));
    }

    if (order.externalRequestId) {
        const request = await feedProtocol.getFeedRequest(order.externalRequestId);
        const requester = normalizeAddress(request.requester);
        if (requester) addresses.add(requester);
    }

    participantCache.set(cacheKey, {
        addresses,
        expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return addresses;
}

/** Prevent source-protocol counterparties from validating their own price request. */
export async function assertIndependentFeeder(order: SourceOrder, feederAddress: string): Promise<void> {
    if (order.sourceProtocol?.toUpperCase() !== 'NST') return;

    const participants = await loadNstParticipants(order);
    if (participants.has(feederAddress.toLowerCase())) {
        throw new SourceParticipantNotEligibleError();
    }
}
