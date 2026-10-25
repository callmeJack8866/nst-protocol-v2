"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SourceParticipantNotEligibleError = void 0;
exports.assertIndependentFeeder = assertIndependentFeeder;
const blockchain_service_1 = require("./blockchain.service");
const participantCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;
class SourceParticipantNotEligibleError extends Error {
    code = 'SOURCE_PARTICIPANT_NOT_ELIGIBLE';
    constructor() {
        super('订单买方、卖方或请求发起方不能参与本订单喂价，请使用独立喂价钱包');
    }
}
exports.SourceParticipantNotEligibleError = SourceParticipantNotEligibleError;
function normalizeAddress(value) {
    const address = String(value || '').toLowerCase();
    return /^0x[0-9a-f]{40}$/.test(address) ? address : null;
}
async function loadNstParticipants(order) {
    const cacheKey = `${order.externalOrderId || ''}:${order.externalRequestId || ''}`;
    const cached = participantCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now())
        return cached.addresses;
    const addresses = new Set();
    const optionsCore = (0, blockchain_service_1.getNstOptionsCoreContract)();
    const feedProtocol = (0, blockchain_service_1.getNstFeedProtocolContract)();
    if (!optionsCore || !feedProtocol) {
        throw new Error('NST participant verification contracts are not configured');
    }
    if (order.externalOrderId) {
        const sourceOrder = await optionsCore.getOrder(order.externalOrderId);
        [sourceOrder.buyer, sourceOrder.seller, sourceOrder.designatedSeller]
            .map(normalizeAddress)
            .filter((address) => Boolean(address))
            .forEach(address => addresses.add(address));
    }
    if (order.externalRequestId) {
        const request = await feedProtocol.getFeedRequest(order.externalRequestId);
        const requester = normalizeAddress(request.requester);
        if (requester)
            addresses.add(requester);
    }
    participantCache.set(cacheKey, {
        addresses,
        expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return addresses;
}
/** Prevent source-protocol counterparties from validating their own price request. */
async function assertIndependentFeeder(order, feederAddress) {
    if (order.sourceProtocol?.toUpperCase() !== 'NST')
        return;
    const participants = await loadNstParticipants(order);
    if (participants.has(feederAddress.toLowerCase())) {
        throw new SourceParticipantNotEligibleError();
    }
}
//# sourceMappingURL=source-participant.service.js.map