"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clearApiKeyCache = clearApiKeyCache;
exports.requireProtocolAuth = requireProtocolAuth;
const protocol_auth_service_1 = require("../services/protocol-auth.service");
const protocol_store_service_1 = require("../services/protocol-store.service");
function parseEnvApiKeys() {
    const raw = process.env.PROTOCOL_API_KEYS || process.env.NST_API_KEYS || '';
    if (!raw)
        return [];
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
let cachedEnvKeys = null;
function getEnvApiKeys() {
    if (!cachedEnvKeys) {
        cachedEnvKeys = parseEnvApiKeys();
    }
    return cachedEnvKeys;
}
function clearApiKeyCache() {
    cachedEnvKeys = null;
}
async function findProtocolKey(apiKey) {
    const keyHash = (0, protocol_auth_service_1.hashSecret)(apiKey);
    const protocolApiKey = await (0, protocol_store_service_1.findProtocolApiKeyByHash)(keyHash);
    if (protocolApiKey) {
        return { protocolApiKey, client: protocolApiKey.client, isEnvKey: false };
    }
    const envMatch = getEnvApiKeys().find((entry) => entry.key === apiKey);
    if (!envMatch)
        return null;
    const { client, protocolApiKey: envProtocolApiKey } = await (0, protocol_auth_service_1.ensureProtocolClientFromEnv)(apiKey, envMatch.protocol);
    return { protocolApiKey: envProtocolApiKey, client, isEnvKey: true };
}
async function quotaExceeded(client) {
    const now = new Date();
    const minuteStart = new Date(now.getTime() - 60_000);
    const dayStart = new Date(now.getTime() - 24 * 60 * 60_000);
    const [minuteCount, dayCount] = await Promise.all([
        (0, protocol_store_service_1.countApiUsageLogs)(client.id, minuteStart),
        (0, protocol_store_service_1.countApiUsageLogs)(client.id, dayStart),
    ]);
    if (minuteCount >= client.minuteQuota) {
        return { code: 'MINUTE_QUOTA_EXCEEDED', retryAfter: 60 };
    }
    if (dayCount >= client.dailyQuota) {
        return { code: 'DAILY_QUOTA_EXCEEDED', retryAfter: 24 * 60 * 60 };
    }
    return null;
}
function installUsageLogger(req, res, startedAt) {
    res.on('finish', () => {
        const client = req.protocolClient;
        if (!client || !req.protocolRequestId)
            return;
        (0, protocol_store_service_1.createApiUsageLog)({
            clientId: client.id,
            apiKeyId: req.protocolApiKey?.id || null,
            requestId: req.protocolRequestId,
            method: req.method,
            path: req.originalUrl,
            statusCode: res.statusCode,
            errorCode: res.statusCode >= 400 ? String(res.statusCode) : null,
            ip: req.ip || req.socket.remoteAddress || null,
            userAgent: req.headers['user-agent'] || null,
            requestHash: (0, protocol_auth_service_1.sha256Hex)((0, protocol_auth_service_1.stableBodyString)(req.body)),
            responseTimeMs: Date.now() - startedAt,
        }).catch((error) => {
            if (error?.code !== 'P2002' && !String(error?.message || '').includes('UNIQUE')) {
                console.warn('Protocol usage log failed:', error?.message || error);
            }
        });
    });
}
function requireProtocolAuth(options = {}) {
    return async (req, res, next) => {
        const startedAt = Date.now();
        const apiKey = (req.headers['x-feed-api-key'] || req.headers['x-api-key']);
        if (!apiKey && process.env.ALLOW_UNSAFE_DEV_API_KEYS === 'true') {
            const { client, protocolApiKey } = await (0, protocol_auth_service_1.ensureProtocolClientFromEnv)('unsafe-dev-key', 'DEV_PROTOCOL');
            req.protocolName = client.name;
            req.apiKey = 'unsafe-dev-key';
            req.protocolClient = client;
            req.protocolApiKey = protocolApiKey;
            req.protocolRequestId = req.headers['x-feed-request-id'] || `unsafe-${Date.now()}-${Math.random()}`;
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
        const requestId = req.headers['x-feed-request-id'] || (legacyUnsigned ? `${req.method}:${req.originalUrl}:${(0, protocol_auth_service_1.sha256Hex)((0, protocol_auth_service_1.stableBodyString)(req.body))}` : '');
        const timestamp = req.headers['x-feed-timestamp'];
        const signature = req.headers['x-feed-signature'];
        if (!legacyUnsigned) {
            if (!requestId || !timestamp || !signature) {
                return res.status(401).json({
                    success: false,
                    error: 'Signed protocol request required',
                    code: 'SIGNATURE_REQUIRED',
                    requiredHeaders: ['X-Feed-Api-Key', 'X-Feed-Timestamp', 'X-Feed-Request-Id', 'X-Feed-Signature'],
                });
            }
            if (!(0, protocol_auth_service_1.isTimestampFresh)(timestamp)) {
                return res.status(401).json({ success: false, error: 'Request timestamp expired', code: 'STALE_TIMESTAMP' });
            }
            const validSignature = (0, protocol_auth_service_1.verifyProtocolSignature)({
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
            const existingRequest = await (0, protocol_store_service_1.findApiUsageLog)(client.id, requestId);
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
        (0, protocol_store_service_1.touchProtocolApiKey)(protocolApiKey.id).catch(() => undefined);
        installUsageLogger(req, res, startedAt);
        next();
    };
}
//# sourceMappingURL=protocol.middleware.js.map