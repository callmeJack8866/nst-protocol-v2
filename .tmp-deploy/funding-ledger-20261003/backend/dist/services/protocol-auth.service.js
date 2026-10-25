"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.hashSecret = hashSecret;
exports.generateApiKey = generateApiKey;
exports.sha256Hex = sha256Hex;
exports.stableBodyString = stableBodyString;
exports.buildSigningPayload = buildSigningPayload;
exports.hmacSha256 = hmacSha256;
exports.verifyProtocolSignature = verifyProtocolSignature;
exports.isTimestampFresh = isTimestampFresh;
exports.ensureProtocolClientFromEnv = ensureProtocolClientFromEnv;
const crypto_1 = __importDefault(require("crypto"));
const protocol_store_service_1 = require("./protocol-store.service");
function hashSecret(secret) {
    const pepper = process.env.PROTOCOL_KEY_PEPPER || '';
    return crypto_1.default.createHash('sha256').update(`${pepper}:${secret}`).digest('hex');
}
function generateApiKey(slug) {
    const normalized = slug.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'client';
    const secret = crypto_1.default.randomBytes(32).toString('hex');
    const apiKey = `feed_${normalized}_${secret}`;
    return {
        apiKey,
        keyHash: hashSecret(apiKey),
        keyPrefix: apiKey.slice(0, 18),
    };
}
function sha256Hex(value) {
    return crypto_1.default.createHash('sha256').update(value).digest('hex');
}
function stableBodyString(body) {
    if (body === undefined || body === null)
        return '';
    if (typeof body === 'string')
        return body;
    if (typeof body !== 'object')
        return String(body);
    const sortValue = (value) => {
        if (Array.isArray(value))
            return value.map(sortValue);
        if (value && typeof value === 'object') {
            return Object.keys(value).sort().reduce((acc, key) => {
                acc[key] = sortValue(value[key]);
                return acc;
            }, {});
        }
        return value;
    };
    return JSON.stringify(sortValue(body));
}
function buildSigningPayload(input) {
    const bodyHash = sha256Hex(stableBodyString(input.body));
    return [
        input.timestamp,
        input.requestId,
        input.method.toUpperCase(),
        input.path,
        bodyHash,
    ].join('.');
}
function hmacSha256(secret, payload) {
    return crypto_1.default.createHmac('sha256', secret).update(payload).digest('hex');
}
function verifyProtocolSignature(input) {
    const payload = buildSigningPayload(input);
    const expected = hmacSha256(input.apiKey, payload);
    const expectedBuffer = Buffer.from(expected, 'hex');
    const signatureBuffer = Buffer.from(input.signature.replace(/^sha256=/, ''), 'hex');
    return expectedBuffer.length === signatureBuffer.length && crypto_1.default.timingSafeEqual(expectedBuffer, signatureBuffer);
}
function isTimestampFresh(timestamp, skewMs = 5 * 60_000) {
    const parsed = Date.parse(timestamp);
    if (!Number.isFinite(parsed))
        return false;
    return Math.abs(Date.now() - parsed) <= skewMs;
}
async function ensureProtocolClientFromEnv(apiKey, protocol) {
    const slug = protocol.toLowerCase().replace(/[^a-z0-9-]/g, '-') || 'legacy-client';
    const client = await (0, protocol_store_service_1.upsertProtocolClientRecord)({
        name: protocol,
        slug,
        status: 'ACTIVE',
        webhookSecret: process.env.WEBHOOK_SECRET || null,
    });
    const keyHash = hashSecret(apiKey);
    const existingKey = await (0, protocol_store_service_1.findProtocolApiKeyByHash)(keyHash);
    const protocolApiKey = existingKey || await (0, protocol_store_service_1.createProtocolApiKeyRecord)({
        clientId: client.id,
        name: `${protocol} legacy key`,
        keyHash,
        keyPrefix: apiKey.slice(0, 18),
        status: 'ACTIVE',
    });
    return { client, protocolApiKey };
}
//# sourceMappingURL=protocol-auth.service.js.map