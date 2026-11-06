import crypto from 'node:crypto';
export const hash = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
export const randomToken = () => crypto.randomBytes(32).toString('base64url');
export function digestCode(key: string, wallet: string, code: string) { return crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(`${wallet}:${code}`).digest('hex'); }
export function seal(key: string, value: string) { if (!/^[a-f0-9]{64}$/i.test(key)) throw Error('CONTACT_KEY_NOT_CONFIGURED'); const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv); return Buffer.concat([iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url'); }
export function open(key: string, value: string) { const bytes = Buffer.from(value, 'base64url'); const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), bytes.subarray(0, 12)); decipher.setAuthTag(bytes.subarray(-16)); return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8'); }
export function attest(key: string, payload: object) { const body = Buffer.from(JSON.stringify(payload)).toString('base64url'); const signature = crypto.sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url'); return `${body}.${signature}`; }
export function publicJwk(key: string) { return crypto.createPublicKey(key).export({ format: 'jwk' }); }
export const maskEmail = (email: string) => { const [local, domain] = email.split('@'); return `${local.slice(0, 1)}***@${domain}`; };
export const safeEqual = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
