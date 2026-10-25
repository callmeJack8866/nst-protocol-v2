import crypto from 'crypto';
import {
    createWebhookDeliveryRecord,
    findProtocolClientById,
    updateWebhookDeliveryRecord,
} from './protocol-store.service';

export interface CallbackPayload {
    orderId: string;
    externalOrderId?: string;
    externalRequestId?: string;
    sourceProtocol: string;
    consensusPrice: number;
    averageDeviation: number;
    feederCount: number;
    timestamp: string;
    status: 'CONSENSUS_REACHED' | 'CONSENSUS_FAILED';
    ipfsHash?: string;
}

interface CallbackResult {
    success: boolean;
    statusCode?: number;
    attempts: number;
    error?: string;
}

const RETRY_DELAYS = [1000, 5000, 30000];

function getDefaultWebhookSecret(): string {
    return process.env.WEBHOOK_SECRET || 'feed-engine-webhook-secret-2026';
}

function generateSignature(payload: string, secret: string): string {
    return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function payloadHash(payload: string): string {
    return crypto.createHash('sha256').update(payload).digest('hex');
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendRequest(url: string, body: string, signature: string, event: string, deliveryId: string): Promise<number> {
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
    } finally {
        clearTimeout(timeout);
    }
}

async function resolveWebhookSecret(order: any): Promise<string> {
    if (!order?.protocolClientId) return getDefaultWebhookSecret();
    const client = await findProtocolClientById(order.protocolClientId);
    return client?.webhookSecret || getDefaultWebhookSecret();
}

async function deliverWebhook(input: {
    clientId?: string | null;
    orderId?: string | null;
    event: string;
    callbackUrl: string;
    payload: unknown;
    secret: string;
}): Promise<CallbackResult> {
    const body = JSON.stringify(input.payload);
    const signature = generateSignature(body, input.secret);
    const delivery = await createWebhookDeliveryRecord({
        clientId: input.clientId || null,
        orderId: input.orderId || null,
        event: input.event,
        callbackUrl: input.callbackUrl,
        payloadHash: payloadHash(body),
        status: 'PENDING',
        attempts: 0,
    });

    let lastError: string | undefined;
    let lastStatusCode: number | undefined;

    for (let attempt = 0; attempt < RETRY_DELAYS.length; attempt++) {
        try {
            const statusCode = await sendRequest(input.callbackUrl, body, signature, input.event, delivery.id);
            lastStatusCode = statusCode;

            if (statusCode >= 200 && statusCode < 300) {
                await updateWebhookDeliveryRecord(delivery.id, {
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
        } catch (error: any) {
            lastError = error?.name === 'AbortError' ? 'Request timeout (10s)' : (error?.message || 'Unknown error');
        }

        const nextDelay = RETRY_DELAYS[attempt + 1];
        await updateWebhookDeliveryRecord(delivery.id, {
            attempts: attempt + 1,
            lastStatusCode: lastStatusCode || null,
            lastError,
            nextRetryAt: nextDelay ? new Date(Date.now() + nextDelay) : null,
        });

        if (nextDelay) {
            await delay(RETRY_DELAYS[attempt]);
        }
    }

    await updateWebhookDeliveryRecord(delivery.id, {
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

export async function sendProtocolWebhook(order: any, event: string, data: unknown): Promise<CallbackResult | null> {
    if (!order.callbackUrl) return null;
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

export async function sendConsensusCallback(
    callbackUrl: string,
    payload: CallbackPayload
): Promise<CallbackResult> {
    return deliverWebhook({
        event: 'feed_request.consensus_reached',
        callbackUrl,
        payload,
        secret: getDefaultWebhookSecret(),
    });
}

export function buildCallbackPayload(
    order: any,
    consensusPrice: number,
    deviations: { feederId: string; deviation: number }[]
): CallbackPayload | null {
    if (!order.callbackUrl) return null;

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
