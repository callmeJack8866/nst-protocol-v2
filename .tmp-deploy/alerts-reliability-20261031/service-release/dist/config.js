"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadConfig = loadConfig;
const dotenv_1 = __importDefault(require("dotenv"));
const node_path_1 = __importDefault(require("node:path"));
dotenv_1.default.config({ path: node_path_1.default.resolve(__dirname, '../.env') });
const ethers_1 = require("ethers");
const node_crypto_1 = __importDefault(require("node:crypto"));
function loadConfig(env = process.env) {
    const yes = (name) => env[name] === 'true';
    const web = env.PUBLIC_WEB_URL || 'http://127.0.0.1:5173';
    const smtp = { host: env.SMTP_HOST || '', port: Number(env.SMTP_PORT || 465), secure: yes('SMTP_SECURE'), user: env.SMTP_USER || '', password: env.SMTP_PASSWORD || '', from: env.SMTP_FROM || '' };
    const tg = { token: env.TG_BOT_TOKEN || '', username: env.TG_BOT_USERNAME || '' };
    const encryptionKey = env.CONTACT_ENCRYPTION_KEY || '';
    const signingKey = (env.ATTESTATION_PRIVATE_KEY || '').replace(/\\n/g, '\n');
    const chain = { id: Number(env.ALERTS_CHAIN_ID || 97), rpc: env.ALERTS_RPC_URL || '', stateRpc: env.ALERTS_STATE_RPC_URL || env.ALERTS_RPC_URL || '', intervalMs: Number(env.ALERTS_RPC_INTERVAL_MS || 0), core: env.ALERTS_CORE_ADDRESS || '', settlement: env.ALERTS_SETTLEMENT_ADDRESS || '', feed: env.ALERTS_FEED_ADDRESS || '', volume: env.ALERTS_VOLUME_ADDRESS || '', marginReader: env.ALERTS_MARGIN_READER_ADDRESS || '', startBlock: env.ALERTS_START_BLOCK ? Number(env.ALERTS_START_BLOCK) : null, confirmations: Number(env.ALERTS_CONFIRMATIONS || 3), batch: Number(env.ALERTS_BLOCK_BATCH || 100) };
    let cryptoReady = false;
    try {
        const key = node_crypto_1.default.createPrivateKey(signingKey);
        cryptoReady = /^[0-9a-f]{64}$/i.test(encryptionKey) && key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1';
    }
    catch { }
    const emailReady = !!(smtp.host && smtp.user && smtp.password && smtp.from);
    const tgReady = !!(tg.token && /^[A-Za-z0-9_]+bot$/i.test(tg.username));
    const chainReady = chain.id === 97 && !!chain.rpc && [chain.core, chain.settlement, chain.feed].every(ethers_1.isAddress) && chain.startBlock !== null && Number.isSafeInteger(chain.startBlock) && chain.startBlock >= 0;
    if (chain.confirmations < 3 || !Number.isInteger(chain.confirmations) || !Number.isInteger(chain.batch) || chain.batch < 1 || chain.batch > 50000)
        throw Error('INVALID_CHAIN_SCAN_CONFIG');
    if (!Number.isInteger(chain.intervalMs) || chain.intervalMs < 0 || chain.intervalMs > 10000)
        throw Error('INVALID_RPC_INTERVAL');
    const ready = cryptoReady && chainReady && (emailReady || tgReady) && web.startsWith('https://');
    if (yes('ALERTS_BINDING_REQUIRED') && !(yes('ALERTS_ENABLED') && yes('ALERTS_LIVE_ACCEPTANCE_CONFIRMED') && ready))
        throw Error('MANDATORY_BINDING_REQUIRES_REAL_ACCEPTANCE_AND_READY_CONFIG');
    return { enabled: yes('ALERTS_ENABLED'), required: yes('ALERTS_BINDING_REQUIRED'), ready, cryptoReady, emailReady, tgReady, smtp, tg, encryptionKey, signingKey, chain, web, host: env.HOST || '127.0.0.1', port: Number(env.PORT || 3012), origins: (env.ALLOWED_ORIGINS || new URL(web).origin).split(',').map(x => x.trim()) };
}
