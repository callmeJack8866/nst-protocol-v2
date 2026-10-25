import crypto from 'crypto';
import {
    createProtocolApiKeyRecord,
    findProtocolApiKeyByHash,
    upsertProtocolClientRecord,
} from './protocol-store.service';

export interface ProtocolKeyMaterial {
    apiKey: string;
    keyHash: string;
    keyPrefix: string;
}

export function hashSecret(secret: string): string {
    const pepper = process.env.PROTOCOL_KEY_PEPPER || '';
    return crypto.createHash('sha256').update(`${pepper}:${secret}`).digest('hex');
}

export function generateApiKey(slug: string): ProtocolKeyMaterial {
    const normalized = slug.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'client';
    const secret = crypto.randomBytes(32).toString('hex');
    const apiKey = `feed_${normalized}_${secret}`;
    return {
        apiKey,
        keyHash: hashSecret(apiKey),
        keyPrefix: apiKey.slice(0, 18),
    };
}

export function sha256Hex(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
}

export function stableBodyString(body: unknown): string {
    if (body === undefined || body === null) return '';
    if (typeof body === 'string') return body;
    if (typeof body !== 'object') return String(body);

    const sortValue = (value: any): any => {
        if (Array.isArray(value)) return value.map(sortValue);
        if (value && typeof value === 'object') {
            return Object.keys(value).sort().reduce((acc: Record<string, any>, key) => {
                acc[key] = sortValue(value[key]);
                return acc;
            }, {});
        }
        return value;
    };

    return JSON.stringify(sortValue(body));
}

export function buildSigningPayload(input: {
    timestamp: string;
    requestId: string;
    method: string;
    path: string;
    body: unknown;
}): string {
    const bodyHash = sha256Hex(stableBodyString(input.body));
    return [
        input.timestamp,
        input.requestId,
        input.method.toUpperCase(),
        input.path,
        bodyHash,
    ].join('.');
}

export function hmacSha256(secret: string, payload: string): string {
    return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyProtocolSignature(input: {
    apiKey: string;
    signature: string;
    timestamp: string;
    requestId: string;
    method: string;
    path: string;
    body: unknown;
}): boolean {
    const payload = buildSigningPayload(input);
    const expected = hmacSha256(input.apiKey, payload);
    const expectedBuffer = Buffer.from(expected, 'hex');
    const signatureBuffer = Buffer.from(input.signature.replace(/^sha256=/, ''), 'hex');
    return expectedBuffer.length === signatureBuffer.length && crypto.timingSafeEqual(expectedBuffer, signatureBuffer);
}

export function isTimestampFresh(timestamp: string, skewMs = 5 * 60_000): boolean {
    const parsed = Date.parse(timestamp);
    if (!Number.isFinite(parsed)) return false;
    return Math.abs(Date.now() - parsed) <= skewMs;
}

export async function ensureProtocolClientFromEnv(apiKey: string, protocol: string) {
    const slug = protocol.toLowerCase().replace(/[^a-z0-9-]/g, '-') || 'legacy-client';
    const client = await upsertProtocolClientRecord({
        name: protocol,
        slug,
        status: 'ACTIVE',
        webhookSecret: process.env.WEBHOOK_SECRET || null,
    });

    const keyHash = hashSecret(apiKey);
    const existingKey = await findProtocolApiKeyByHash(keyHash);

    const protocolApiKey = existingKey || await createProtocolApiKeyRecord({
        clientId: client.id,
        name: `${protocol} legacy key`,
        keyHash,
        keyPrefix: apiKey.slice(0, 18),
        status: 'ACTIVE',
    });

    return { client, protocolApiKey };
}
