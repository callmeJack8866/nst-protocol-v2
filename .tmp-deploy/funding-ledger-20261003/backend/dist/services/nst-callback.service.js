"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendProtocolWebhook = sendProtocolWebhook;
exports.sendConsensusCallback = sendConsensusCallback;
exports.buildCallbackPayload = buildCallbackPayload;
const crypto_1 = __importDefault(require("crypto"));
const protocol_store_service_1 = require("./protocol-store.service");
const RETRY_DELAYS = [1000, 5000, 30000];
function getDefaultWebhookSecret() {
    return process.env.WEBHOOK_SECRET || 'feed-engine-webhook-secret-2026';
}
function generateSignature(payload, secret) {
    return crypto_1.default.createHmac('sha256', secret).update(payload).digest('hex');
}
function payloadHash(payload) {
    return crypto_1.default.createHash('sha256').update(payload).digest('hex');
}
function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
async function sendRequest(url, body, signature, event, deliveryId) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Feed-Event': event,
                'X-Feed-Delivery-Id': deliveryId,
                'X-Feed-Timestamp': new Date().toISOString(),
                'X-Feed-Signature': `sha256=${signature}`,
                'User-Agent': 'FeedEngine-Webhook/1.0',
            },
            body,
            signal: controller.signal,
        });
        return response.status;
    }
    finally {
        clearTimeout(timeout);
    }
}
async function resolveWebhookSecret(order) {
    if (!order?.protocolClientId)
        return getDefaultWebhookSecret();
    const client = await (0, protocol_store_service_1.findProtocolClientById)(order.protocolClientId);
    return client?.webhookSecret || getDefaultWebhookSecret();
}
async function deliverWebhook(input) {
    const body = JSON.stringify(input.payload);
    const signature = generateSignature(body, input.secret);
    const delivery = await (0, protocol_store_service_1.createWebhookDeliveryRecord)({
        clientId: input.clientId || null,
        orderId: input.orderId || null,
        event: input.event,
        callbackUrl: input.callbackUrl,
        payloadHash: payloadHash(body),
        status: 'PENDING',
        attempts: 0,
    });
    let lastError;
    let lastStatusCode;
    for (let attempt = 0; attempt < RETRY_DELAYS.length; attempt++) {
        try {
            const statusCode = await sendRequest(input.callbackUrl, body, signature, input.event, delivery.id);
            lastStatusCode = statusCode;
            if (statusCode >= 200 && statusCode < 300) {
                await (0, protocol_store_service_1.updateWebhookDeliveryRecord)(delivery.id, {
                    status: 'SENT',
                    attempts: attempt + 1,
                    lastStatusCode: statusCode,
                    deliveredAt: new Date(),
                    lastError: null,
                    nextRetryAt: null,
                });
                return { success: true, statusCode, attempts: attempt + 1 };
            }
            lastError = `HTTP ${statusCode}`;
            if (statusCode >= 400 && statusCode < 500) {
                break;
            }
        }
        catch (error) {
            lastError = error?.name === 'AbortError' ? 'Request timeout (10s)' : (error?.message || 'Unknown error');
        }
        const nextDelay = RETRY_DELAYS[attempt + 1];
        await (0, protocol_store_service_1.updateWebhookDeliveryRecord)(delivery.id, {
            attempts: attempt + 1,
            lastStatusCode: lastStatusCode || null,
            lastError,
            nextRetryAt: nextDelay ? new Date(Date.now() + nextDelay) : null,
        });
        if (nextDelay) {
            await delay(RETRY_DELAYS[attempt]);
        }
    }
    await (0, protocol_store_service_1.updateWebhookDeliveryRecord)(delivery.id, {
        status: 'FAILED',
        attempts: RETRY_DELAYS.length,
        lastStatusCode: lastStatusCode || null,
        lastError: lastError || 'Max retries exceeded',
        nextRetryAt: null,
    });
    return {
        success: false,
        statusCode: lastStatusCode,
        attempts: RETRY_DELAYS.length,
        error: lastError || 'Max retries exceeded',
    };
}
async function sendProtocolWebhook(order, event, data) {
    if (!order.callbackUrl)
        return null;
    const secret = await resolveWebhookSecret(order);
    return deliverWebhook({
        clientId: order.protocolClientId || null,
        orderId: order.id || null,
        event,
        callbackUrl: order.callbackUrl,
        payload: {
            event,
            data,
            timestamp: new Date().toISOString(),
        },
        secret,
    });
}
async function sendConsensusCallback(callbackUrl, payload) {
    return deliverWebhook({
        event: 'feed_request.consensus_reached',
        callbackUrl,
        payload,
        secret: getDefaultWebhookSecret(),
    });
}
function buildCallbackPayload(order, consensusPrice, deviations) {
    if (!order.callbackUrl)
        return null;
    const avgDeviation = deviations.length > 0
        ? deviations.reduce((sum, d) => sum + Math.abs(d.deviation), 0) / deviations.length
        : 0;
    return {
        orderId: order.id,
        externalOrderId: order.externalOrderId || undefined,
        externalRequestId: order.externalRequestId || undefined,
        sourceProtocol: order.sourceProtocol || 'UNKNOWN',
        consensusPrice,
        averageDeviation: parseFloat(avgDeviation.toFixed(6)),
        feederCount: deviations.length,
        timestamp: new Date().toISOString(),
        status: 'CONSENSUS_REACHED',
        ipfsHash: order.ipfsHash || undefined,
    };
}
//# sourceMappingURL=nst-callback.service.js.map