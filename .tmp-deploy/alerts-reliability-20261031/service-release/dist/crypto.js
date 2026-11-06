"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.safeEqual = exports.maskEmail = exports.randomToken = exports.hash = void 0;
exports.digestCode = digestCode;
exports.seal = seal;
exports.open = open;
exports.attest = attest;
exports.publicJwk = publicJwk;
const node_crypto_1 = __importDefault(require("node:crypto"));
const hash = (value) => node_crypto_1.default.createHash('sha256').update(value).digest('hex');
exports.hash = hash;
const randomToken = () => node_crypto_1.default.randomBytes(32).toString('base64url');
exports.randomToken = randomToken;
function digestCode(key, wallet, code) { return node_crypto_1.default.createHmac('sha256', Buffer.from(key, 'hex')).update(`${wallet}:${code}`).digest('hex'); }
function seal(key, value) { if (!/^[a-f0-9]{64}$/i.test(key))
    throw Error('CONTACT_KEY_NOT_CONFIGURED'); const iv = node_crypto_1.default.randomBytes(12), cipher = node_crypto_1.default.createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv); return Buffer.concat([iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url'); }
function open(key, value) { const bytes = Buffer.from(value, 'base64url'); const decipher = node_crypto_1.default.createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), bytes.subarray(0, 12)); decipher.setAuthTag(bytes.subarray(-16)); return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8'); }
function attest(key, payload) { const body = Buffer.from(JSON.stringify(payload)).toString('base64url'); const signature = node_crypto_1.default.sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url'); return `${body}.${signature}`; }
function publicJwk(key) { return node_crypto_1.default.createPublicKey(key).export({ format: 'jwk' }); }
const maskEmail = (email) => { const [local, domain] = email.split('@'); return `${local.slice(0, 1)}***@${domain}`; };
exports.maskEmail = maskEmail;
const safeEqual = (a, b) => a.length === b.length && node_crypto_1.default.timingSafeEqual(Buffer.from(a), Buffer.from(b));
exports.safeEqual = safeEqual;
