import { Request, Response, NextFunction } from 'express';
import {
    ensureProtocolClientFromEnv,
    hashSecret,
    sha256Hex,
    stableBodyString,
    isTimestampFresh,
    verifyProtocolSignature,
} from '../services/protocol-auth.service';
import {
    countApiUsageLogs,
    createApiUsageLog,
    findApiUsageLog,
    findProtocolApiKeyByHash,
    touchProtocolApiKey,
} from '../services/protocol-store.service';

declare global {
    namespace Express {
        interface Request {
            protocolName?: string;
            apiKey?: string;
            protocolClient?: any;
            protocolApiKey?: any;
            protocolRequestId?: string;
            protocolLegacyAuth?: boolean;
        }
    }
}

interface EnvApiKeyEntry {
    key: string;
    protocol: string;
}

interface ProtocolAuthOptions {
    allowLegacyUnsigned?: boolean;
}

function parseEnvApiKeys(): EnvApiKeyEntry[] {
    const raw = process.env.PROTOCOL_API_KEYS || process.env.NST_API_KEYS || '';
    if (!raw) return [];

    return raw.split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) => {
            const [key, protocol] = entry.split(':');
            return {
                key: key?.trim() || '',
                protocol: protocol?.trim() || 'UNKNOWN',
            };
        })
        .filter((entry) => entry.key);
}

let cachedEnvKeys: EnvApiKeyEntry[] | null = null;

function getEnvApiKeys(): EnvApiKeyEntry[] {
    if (!cachedEnvKeys) {
        cachedEnvKeys = parseEnvApiKeys();
    }
    return cachedEnvKeys;
}

export function clearApiKeyCache(): void {
    cachedEnvKeys = null;
}

async function findProtocolKey(apiKey: string) {
    const keyHash = hashSecret(apiKey);
    const protocolApiKey = await findProtocolApiKeyByHash(keyHash);

    if (protocolApiKey) {
        return { protocolApiKey, client: protocolApiKey.client, isEnvKey: false };
    }

    const envMatch = getEnvApiKeys().find((entry) => entry.key === apiKey);
    if (!envMatch) return null;

    const { client, protocolApiKey: envProtocolApiKey } = await ensureProtocolClientFromEnv(apiKey, envMatch.protocol);
    return { protocolApiKey: envProtocolApiKey, client, isEnvKey: true };
}

async function quotaExceeded(client: any): Promise<{ code: string; retryAfter: number } | null> {
    const now = new Date();
    const minuteStart = new Date(now.getTime() - 60_000);
    const dayStart = new Date(now.getTime() - 24 * 60 * 60_000);

    const [minuteCount, dayCount] = await Promise.all([
        countApiUsageLogs(client.id, minuteStart),
        countApiUsageLogs(client.id, dayStart),
    ]);

    if (minuteCount >= client.minuteQuota) {
        return { code: 'MINUTE_QUOTA_EXCEEDED', retryAfter: 60 };
    }

    if (dayCount >= client.dailyQuota) {
        return { code: 'DAILY_QUOTA_EXCEEDED', retryAfter: 24 * 60 * 60 };
    }

    return null;
}

function installUsageLogger(req: Request, res: Response, startedAt: number): void {
    res.on('finish', () => {
        const client = req.protocolClient;
        if (!client || !req.protocolRequestId) return;

        createApiUsageLog({
            clientId: client.id,
            apiKeyId: req.protocolApiKey?.id || null,
            requestId: req.protocolRequestId,
            method: req.method,
            path: req.originalUrl,
            statusCode: res.statusCode,
            errorCode: res.statusCode >= 400 ? String(res.statusCode) : null,
            ip: req.ip || req.socket.remoteAddress || null,
            userAgent: req.headers['user-agent'] || null,
            requestHash: sha256Hex(stableBodyString(req.body)),
            responseTimeMs: Date.now() - startedAt,
        }).catch((error: any) => {
            if (error?.code !== 'P2002' && !String(error?.message || '').includes('UNIQUE')) {
                console.warn('Protocol usage log failed:', error?.message || error);
            }
        });
    });
}

export function requireProtocolAuth(options: ProtocolAuthOptions = {}) {
    return async (req: Request, res: Response, next: NextFunction) => {
        const startedAt = Date.now();
        const apiKey = (req.headers['x-feed-api-key'] || req.headers['x-api-key']) as string | undefined;

        if (!apiKey && process.env.ALLOW_UNSAFE_DEV_API_KEYS === 'true') {
            const { client, protocolApiKey } = await ensureProtocolClientFromEnv('unsafe-dev-key', 'DEV_PROTOCOL');
            req.protocolName = client.name;
            req.apiKey = 'unsafe-dev-key';
            req.protocolClient = client;
            req.protocolApiKey = protocolApiKey;
            req.protocolRequestId = (req.headers['x-feed-request-id'] as string) || `unsafe-${Date.now()}-${Math.random()}`;
            req.protocolLegacyAuth = true;
            installUsageLogger(req, res, startedAt);
            return next();
        }

        if (!apiKey) {
            return res.status(401).json({
                success: false,
                error: 'API key required',
                code: 'NO_API_KEY',
                hint: 'Include X-Feed-Api-Key for /api/v1 or x-api-key for legacy /api/nst',
            });
        }

        const match = await findProtocolKey(apiKey);
        if (!match) {
            return res.status(403).json({ success: false, error: 'Invalid API key', code: 'INVALID_API_KEY' });
        }

        const { client, protocolApiKey, isEnvKey } = match;
        if (client.status !== 'ACTIVE' || protocolApiKey.status !== 'ACTIVE') {
            return res.status(403).json({ success: false, error: 'Protocol client disabled', code: 'CLIENT_DISABLED' });
        }

        if (protocolApiKey.expiresAt && new Date(protocolApiKey.expiresAt) < new Date()) {
            return res.status(403).json({ success: false, error: 'API key expired', code: 'API_KEY_EXPIRED' });
        }

        const legacyUnsigned = options.allowLegacyUnsigned && (isEnvKey || req.headers['x-api-key']);
        const requestId = (req.headers['x-feed-request-id'] as string) || (legacyUnsigned ? `${req.method}:${req.originalUrl}:${sha256Hex(stableBodyString(req.body))}` : '');
        const timestamp = req.headers['x-feed-timestamp'] as string | undefined;
        const signature = req.headers['x-feed-signature'] as string | undefined;

        if (!legacyUnsigned) {
            if (!requestId || !timestamp || !signature) {
                return res.status(401).json({
                    success: false,
                    error: 'Signed protocol request required',
                    code: 'SIGNATURE_REQUIRED',
                    requiredHeaders: ['X-Feed-Api-Key', 'X-Feed-Timestamp', 'X-Feed-Request-Id', 'X-Feed-Signature'],
                });
            }

            if (!isTimestampFresh(timestamp)) {
                return res.status(401).json({ success: false, error: 'Request timestamp expired', code: 'STALE_TIMESTAMP' });
            }

            const validSignature = verifyProtocolSignature({
                apiKey,
                signature,
                timestamp,
                requestId,
                method: req.method,
                path: req.originalUrl.split('?')[0],
                body: req.body,
            });

            if (!validSignature) {
                return res.status(403).json({ success: false, error: 'Invalid request signature', code: 'INVALID_SIGNATURE' });
            }

            const existingRequest = await findApiUsageLog(client.id, requestId);

            if (existingRequest) {
                return res.status(409).json({ success: false, error: 'Duplicate request id', code: 'REPLAY_REQUEST' });
            }
        }

        const quota = await quotaExceeded(client);
        if (quota) {
            res.setHeader('Retry-After', String(quota.retryAfter));
            return res.status(429).json({ success: false, error: 'Protocol quota exceeded', code: quota.code });
        }

        req.protocolName = client.name;
        req.apiKey = apiKey;
        req.protocolClient = client;
        req.protocolApiKey = protocolApiKey;
        req.protocolRequestId = requestId;
        req.protocolLegacyAuth = Boolean(legacyUnsigned);

        touchProtocolApiKey(protocolApiKey.id).catch(() => undefined);

        installUsageLogger(req, res, startedAt);
        next();
    };
}
