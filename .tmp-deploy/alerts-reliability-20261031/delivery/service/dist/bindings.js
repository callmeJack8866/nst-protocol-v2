"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.Bindings = void 0;
const node_crypto_1 = __importDefault(require("node:crypto"));
const ethers_1 = require("ethers");
const crypto_1 = require("./crypto");
const store_1 = require("./store");
const fail = (code, status = 400) => Object.assign(Error(code), { status });
class Bindings {
    db;
    config;
    transport;
    now;
    constructor(db, config, transport, now = () => new Date()) {
        this.db = db;
        this.config = config;
        this.transport = transport;
        this.now = now;
    }
    async authChallenge(address, ip) {
        const wallet = (0, ethers_1.getAddress)(address).toLowerCase();
        await (0, store_1.limit)(this.db, `auth:${wallet}`, 30, 3600);
        await (0, store_1.limit)(this.db, `auth-ip:${(0, crypto_1.hash)(ip)}`, 60, 3600);
        const expiresAt = new Date(this.now().getTime() + 300000), nonce = (0, crypto_1.randomToken)();
        const message = `${new URL(this.config.web).host} wants you to sign in with your Ethereum account:\n${(0, ethers_1.getAddress)(wallet)}\n\n仅用于 NST 交易提醒身份验证，不发起交易、代币授权或转账。\n\nURI: ${this.config.web}\nVersion: 1\nChain ID: 97\nNonce: ${nonce}\nIssued At: ${this.now().toISOString()}\nExpiration Time: ${expiresAt.toISOString()}`;
        const row = await this.db.challenge.create({ data: { wallet, kind: 'auth', digest: (0, crypto_1.hash)(message), expiresAt } });
        return { id: row.id, message };
    }
    async login(id, message, signature) {
        const row = await this.db.challenge.findUnique({ where: { id } });
        if (!row || row.kind !== 'auth' || row.expiresAt <= this.now() || !(0, crypto_1.safeEqual)(row.digest, (0, crypto_1.hash)(message)) || (0, ethers_1.verifyMessage)(message, signature).toLowerCase() !== row.wallet)
            throw fail('AUTH_INVALID', 401);
        const token = (0, crypto_1.randomToken)(), expiresAt = new Date(this.now().getTime() + 7 * 86400000);
        await this.db.$transaction(async (tx) => {
            const used = await tx.challenge.deleteMany({ where: { id, digest: row.digest } });
            if (used.count !== 1)
                throw fail('AUTH_REPLAY', 401);
            await tx.wallet.upsert({ where: { address: row.wallet }, create: { address: row.wallet }, update: {} });
            await tx.session.create({ data: { digest: (0, crypto_1.hash)(token), wallet: row.wallet, expiresAt } });
        });
        return { token, wallet: row.wallet, expiresAt };
    }
    async authenticate(token) { const session = await this.db.session.findUnique({ where: { digest: (0, crypto_1.hash)(token) } }); if (!session || session.expiresAt <= this.now())
        throw fail('AUTH_REQUIRED', 401); return session.wallet; }
    async status(wallet) {
        const [channels, record] = await Promise.all([this.db.channel.findMany({ where: { wallet } }), this.db.wallet.findUnique({ where: { address: wallet } })]);
        const ready = channels.some(c => c.state === 'active');
        const recentTasks = await this.db.task.findMany({ where: { wallet }, select: { id: true }, orderBy: { createdAt: 'desc' }, take: 50 });
        const warning = await this.db.outbox.findFirst({ where: { taskId: { in: recentTasks.map(t => t.id) }, OR: [{ state: { in: ['failed', 'unknown'] } }, { state: 'queued', attempts: { gt: 0 }, errorCode: { not: null } }] } });
        const payload = { wallet, version: record?.version || 1, ready, required: this.config.required, issuedAt: Math.floor(this.now().getTime() / 1000), expiresAt: Math.floor(this.now().getTime() / 1000) + 300, audience: 'nst-new-trade', chainId: 97 };
        return { channels: channels.map(c => ({ id: c.id, kind: c.kind, masked: c.masked, state: c.state, verifiedAt: c.verifiedAt })), ready, deliveryWarning: !!warning, required: this.config.required, proof: this.config.cryptoReady ? (0, crypto_1.attest)(this.config.signingKey, payload) : null };
    }
    async bind(wallet, kind, encrypted, masked) {
        await this.db.$transaction(async (tx) => {
            await tx.channel.upsert({ where: { wallet_kind: { wallet, kind } }, create: { wallet, kind, encrypted, masked }, update: { encrypted, masked, state: 'active', version: { increment: 1 }, verifiedAt: this.now() } });
            await tx.wallet.update({ where: { address: wallet }, data: { version: { increment: 1 } } });
        });
    }
    async emailStart(wallet, raw, ip) {
        if (!this.config.emailReady || !this.config.cryptoReady)
            throw fail('EMAIL_NOT_CONFIGURED', 503);
        const email = raw.trim().toLowerCase();
        if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(email) || email.includes('..') || email.length > 254)
            throw fail('INVALID_EMAIL');
        await (0, store_1.limit)(this.db, `email-cooldown:${wallet}`, 1, 60);
        await (0, store_1.limit)(this.db, `email-wallet:${wallet}`, 10, 3600);
        await (0, store_1.limit)(this.db, `email-destination:${(0, crypto_1.digestCode)(this.config.encryptionKey, '', email)}`, 10, 3600);
        await (0, store_1.limit)(this.db, `email-ip:${(0, crypto_1.hash)(ip)}`, 30, 3600);
        const code = String(node_crypto_1.default.randomInt(0, 1000000)).padStart(6, '0');
        const row = await this.db.challenge.create({ data: { wallet, kind: 'email', digest: (0, crypto_1.digestCode)(this.config.encryptionKey, wallet, code), encrypted: (0, crypto_1.seal)(this.config.encryptionKey, email), expiresAt: new Date(this.now().getTime() + 600000) } });
        const sent = await this.transport.send('email', email, `NST 邮箱验证码：${code}。10 分钟内有效；仅用于绑定交易提醒，不涉及转账。`, undefined, { subject: 'NST 邮箱绑定验证码' });
        await this.db.challenge.update({ where: { id: row.id }, data: { data: JSON.stringify({ deliveryState: sent.state, code: sent.code, providerId: sent.providerId }) } });
        if (sent.state === 'failed')
            throw fail(sent.code || 'EMAIL_SEND_FAILED', 503);
        return { id: row.id, masked: (0, crypto_1.maskEmail)(email), expiresAt: row.expiresAt, deliveryState: sent.state };
    }
    async emailVerify(wallet, id, code) {
        const row = await this.db.challenge.findUnique({ where: { id } });
        if (!row || row.wallet !== wallet || row.kind !== 'email' || row.expiresAt <= this.now())
            throw fail('CODE_EXPIRED');
        // Conditional increment caps concurrent guesses; old and pending channels remain untouched.
        const claim = await this.db.challenge.updateMany({ where: { id, wallet, attempts: { lt: 5 }, expiresAt: { gt: this.now() } }, data: { attempts: { increment: 1 } } });
        if (!claim.count)
            throw fail('CODE_ATTEMPTS_EXCEEDED');
        if (!/^\d{6}$/.test(code) || !(0, crypto_1.safeEqual)(row.digest, (0, crypto_1.digestCode)(this.config.encryptionKey, wallet, code)))
            throw fail('CODE_INVALID');
        await this.db.$transaction(async (tx) => {
            const consumed = await tx.challenge.deleteMany({ where: { id, wallet, digest: row.digest } });
            if (consumed.count !== 1)
                throw fail('CODE_REPLAY');
            const email = (0, crypto_1.open)(this.config.encryptionKey, row.encrypted);
            await tx.channel.upsert({ where: { wallet_kind: { wallet, kind: 'email' } }, create: { wallet, kind: 'email', encrypted: row.encrypted, masked: (0, crypto_1.maskEmail)(email) }, update: { encrypted: row.encrypted, masked: (0, crypto_1.maskEmail)(email), state: 'active', version: { increment: 1 }, verifiedAt: this.now() } });
            await tx.wallet.update({ where: { address: wallet }, data: { version: { increment: 1 } } });
        });
        return this.status(wallet);
    }
    async telegramStart(wallet) {
        if (!this.config.tgReady || !this.config.cryptoReady)
            throw fail('TG_NOT_CONFIGURED', 503);
        await (0, store_1.limit)(this.db, `tg-start:${wallet}`, 10, 3600);
        const token = (0, crypto_1.randomToken)();
        const row = await this.db.challenge.create({ data: { wallet, kind: 'telegram', digest: (0, crypto_1.hash)(token), expiresAt: new Date(this.now().getTime() + 600000) } });
        return { id: row.id, url: `https://t.me/${this.config.tg.username}?start=${token}`, expiresAt: row.expiresAt };
    }
    async telegramUpdate(update) {
        const message = update.message;
        if (message?.chat?.type !== 'private' || message.from?.is_bot || String(message.chat.id) !== String(message.from?.id))
            return;
        const text = String(message.text || '').trim(), chat = String(message.chat.id);
        const reply = async (text) => { const result = await this.transport.send('telegram', chat, text); if (result.state !== 'sent')
            console.error(JSON.stringify({ service: 'nst-alerts', stage: 'tg-binding-reply', state: result.state, code: result.code || 'TG_REPLY_UNCONFIRMED' })); };
        if (/^\/(start|help)(?:@[A-Za-z0-9_]+)?$/.test(text)) {
            await reply('欢迎使用 NST 交易提醒。请先在 NST 网站「我的账户 → 交易提醒」生成专属绑定链接，再通过该链接点击 Start。若已绑定，无需重复操作。');
            return;
        }
        const match = /^\/start(?:@[A-Za-z0-9_]+)?\s+([A-Za-z0-9_-]{43})$/.exec(text);
        if (!match) {
            if (/^\/start(?:\s|@|$)/.test(text))
                await reply('绑定链接无效或已过期。请返回 NST 网站重新生成绑定链接。');
            return;
        }
        let row = await this.db.challenge.findFirst({ where: { kind: 'telegram', digest: (0, crypto_1.hash)(match[1]) } });
        if (!row || row.expiresAt <= this.now()) {
            await reply('绑定链接已过期或失效。请返回 NST 网站重新生成绑定链接。');
            return;
        }
        if (row.encrypted) {
            if ((0, crypto_1.open)(this.config.encryptionKey, row.encrypted) !== chat) {
                await reply('此链接已被使用。请返回 NST 网站生成你自己的绑定链接。');
                return;
            }
            await reply(row.attempts > 0 ? '此链接已完成绑定，无需重复 Start。请返回 NST 网站查看绑定状态。' : '已收到你的绑定请求，无需重复 Start。请返回 NST 网站，核对账号后点击「确认绑定此 TG 账号」。');
            return;
        }
        const display = message.from.username ? `@${String(message.from.username).slice(0, 2)}***` : `TG ***${String(message.chat.id).slice(-4)}`;
        const claimed = await this.db.challenge.updateMany({ where: { id: row.id, encrypted: '', attempts: 0, expiresAt: { gt: this.now() } }, data: { encrypted: (0, crypto_1.seal)(this.config.encryptionKey, chat), data: JSON.stringify({ masked: display }) } });
        if (!claimed.count) {
            row = await this.db.challenge.findUnique({ where: { id: row.id } });
            await reply(row?.encrypted && (0, crypto_1.open)(this.config.encryptionKey, row.encrypted) === chat ? '已收到你的绑定请求，请返回 NST 网站核对账号并确认绑定。' : '此链接已失效或被使用，请返回 NST 网站重新生成链接。');
            return;
        }
        // Never send a wallet address/contact link to the Telegram user.
        await reply('NST 已收到绑定请求。请返回网站，核对账号后完成绑定；此消息不代表绑定已完成。');
    }
    async telegramPending(wallet, id) { const row = await this.db.challenge.findUnique({ where: { id } }); if (!row || row.wallet !== wallet || row.kind !== 'telegram' || row.expiresAt <= this.now())
        throw fail('TG_LINK_EXPIRED'); return { received: !!row.encrypted, masked: row.encrypted ? JSON.parse(row.data).masked : null }; }
    async telegramConfirm(wallet, id) {
        const row = await this.db.challenge.findUnique({ where: { id } });
        if (!row || row.wallet !== wallet || row.kind !== 'telegram' || !row.encrypted || row.expiresAt <= this.now())
            throw fail('TG_CONFIRM_INVALID');
        if (row.attempts > 0)
            throw fail('TG_REPLAY');
        await this.db.$transaction(async (tx) => {
            // Retain a consumed marker until expiry so repeated Start has a useful reply.
            const used = await tx.challenge.updateMany({ where: { id, wallet, attempts: 0, expiresAt: { gt: this.now() } }, data: { attempts: 1 } });
            if (used.count !== 1)
                throw fail('TG_REPLAY');
            await tx.channel.upsert({ where: { wallet_kind: { wallet, kind: 'telegram' } }, create: { wallet, kind: 'telegram', encrypted: row.encrypted, masked: JSON.parse(row.data).masked }, update: { encrypted: row.encrypted, masked: JSON.parse(row.data).masked, state: 'active', version: { increment: 1 }, verifiedAt: this.now() } });
            await tx.wallet.update({ where: { address: wallet }, data: { version: { increment: 1 } } });
        });
        return this.status(wallet);
    }
    async unlink(wallet, kind) { if (!['email', 'telegram'].includes(kind))
        throw fail('INVALID_CHANNEL'); await this.db.$transaction(async (tx) => { await tx.channel.updateMany({ where: { wallet, kind }, data: { state: 'unbound', version: { increment: 1 }, encrypted: '' } }); await tx.wallet.update({ where: { address: wallet }, data: { version: { increment: 1 } } }); }); return this.status(wallet); }
}
exports.Bindings = Bindings;
