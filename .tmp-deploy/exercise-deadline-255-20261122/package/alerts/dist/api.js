"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createApp = createApp;
const express_1 = __importDefault(require("express"));
const config_1 = require("./config");
const store_1 = require("./store");
const bindings_1 = require("./bindings");
const transports_1 = require("./transports");
const chain_1 = require("./chain");
const jobs_1 = require("./jobs");
const crypto_1 = require("./crypto");
const domain_1 = require("./domain");
function createApp(client, config, transport, read) {
    const app = (0, express_1.default)(), bindings = new bindings_1.Bindings(client, config, transport), jobs = new jobs_1.Jobs(client, config, transport, read);
    app.disable('x-powered-by');
    app.set('trust proxy', 'loopback');
    app.use(express_1.default.json({ limit: '8kb' }));
    app.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); const origin = req.headers.origin; if (origin && !config.origins.includes(origin))
        return res.status(403).json({ code: 'ORIGIN_NOT_ALLOWED' }); next(); });
    const route = (fn) => (req, res, next) => { Promise.resolve(fn(req, res)).catch(next); };
    // Express auth wrapper explicitly advances only after successful authentication.
    const protectedRoute = (fn) => route(async (req, res) => { const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]; if (!token)
        throw Object.assign(Error('AUTH_REQUIRED'), { status: 401 }); const wallet = await bindings.authenticate(token); await (0, store_1.limit)(client, `api:${wallet}`, 300, 60); return fn(wallet, req, res); });
    app.get('/health', route(async (_req, res) => { await client.$queryRaw `SELECT 1`; res.json({ status: 'ok', enabled: config.enabled, required: config.required, ready: config.ready }); }));
    app.get('/v1/policy', route(async (_req, res) => {
        const keys = ['worker-heartbeat', 'worker-process-heartbeat', 'worker-sync-heartbeat', 'worker-delivery-heartbeat', 'worker-telegram-heartbeat'], rows = await client.rateLimit.findMany({ where: { key: { in: keys } } }), beats = new Map(rows.map(r => [r.key, r]));
        const alive = (key) => !!beats.get(key) && beats.get(key).expiresAt > new Date(), modern = beats.has('worker-process-heartbeat');
        const chainHealthy = alive('worker-sync-heartbeat') && beats.get('worker-sync-heartbeat').count === 0, deliveryHealthy = alive('worker-delivery-heartbeat'), telegramHealthy = !config.tgReady || alive('worker-telegram-heartbeat');
        res.json({ enabled: config.enabled, required: config.required, ready: config.ready, emailReady: config.emailReady && config.cryptoReady, telegramReady: config.tgReady && config.cryptoReady, botUsername: config.tgReady ? config.tg.username : null, workerHealthy: modern ? alive('worker-process-heartbeat') && chainHealthy && deliveryHealthy && telegramHealthy : alive('worker-heartbeat'), chainHealthy, deliveryHealthy, telegramHealthy, syncLagBlocks: beats.get('worker-sync-heartbeat')?.count ?? null, publicJwk: config.cryptoReady ? (0, crypto_1.publicJwk)(config.signingKey) : null });
    }));
    app.post('/v1/auth/challenge', route(async (req, res) => { res.json(await bindings.authChallenge(String(req.body.address || ''), req.ip || '')); }));
    app.post('/v1/auth/verify', route(async (req, res) => { await (0, store_1.limit)(client, `login:${(0, crypto_1.hash)(req.ip || '')}`, 60, 3600); res.json(await bindings.login(String(req.body.id || ''), String(req.body.message || ''), String(req.body.signature || ''))); }));
    app.post('/v1/auth/logout', protectedRoute(async (_wallet, req, res) => { await client.session.deleteMany({ where: { digest: (0, crypto_1.hash)(req.headers.authorization.slice(7)) } }); res.json({ success: true }); }));
    app.get('/v1/channels', protectedRoute(async (wallet, _req, res) => res.json(await bindings.status(wallet))));
    app.post('/v1/channels/email/start', protectedRoute(async (wallet, req, res) => res.json(await bindings.emailStart(wallet, String(req.body.email || ''), req.ip || ''))));
    app.post('/v1/channels/email/verify', protectedRoute(async (wallet, req, res) => res.json(await bindings.emailVerify(wallet, String(req.body.id || ''), String(req.body.code || '')))));
    app.post('/v1/channels/telegram/start', protectedRoute(async (wallet, _req, res) => res.json(await bindings.telegramStart(wallet))));
    app.get('/v1/channels/telegram/:id', protectedRoute(async (wallet, req, res) => res.json(await bindings.telegramPending(wallet, String(req.params.id)))));
    app.post('/v1/channels/telegram/confirm', protectedRoute(async (wallet, req, res) => res.json(await bindings.telegramConfirm(wallet, String(req.body.id || '')))));
    app.delete('/v1/channels/:kind', protectedRoute(async (wallet, req, res) => res.json(await bindings.unlink(wallet, String(req.params.kind)))));
    app.post('/v1/channels/:kind/test', protectedRoute(async (wallet, req, res) => { await (0, store_1.limit)(client, `test:${wallet}`, 3, 300); res.status(202).json(await jobs.test(wallet, String(req.params.kind))); }));
    app.get('/v1/deliveries', protectedRoute(async (wallet, _req, res) => { const tasks = await client.task.findMany({ where: { wallet }, orderBy: { createdAt: 'desc' }, take: 30 }); const rows = await client.outbox.findMany({ where: { taskId: { in: tasks.map(t => t.id) } }, orderBy: { createdAt: 'desc' }, take: 60 }); res.json({ records: rows.map(r => ({ id: r.id, taskId: r.taskId, state: r.state, phase: r.phase, errorCode: r.state === 'sent' ? null : r.errorCode, createdAt: r.createdAt, attempts: r.attempts })) }); }));
    app.get('/v1/orders/:chainId/:orderId', protectedRoute(async (wallet, req, res) => {
        const chainId = Number(req.params.chainId), orderId = Number(req.params.orderId);
        if (chainId !== 97 || chainId !== config.chain.id || !Number.isSafeInteger(orderId) || orderId <= 0)
            throw Object.assign(Error('INVALID_ORDER'), { status: 400 });
        // Delivery receipts are persisted facts, not a live-risk query. A temporary
        // RPC outage must not hide already acknowledged sends. Scope the cached
        // identity to the configured chain AND core; never trust client participants.
        const stored = await client.orderSnapshot.findUnique({ where: { id: `${chainId}:${config.chain.core.toLowerCase()}:${orderId}` } });
        let snapshot;
        if (stored) {
            snapshot = JSON.parse(stored.data);
            if (snapshot.id !== stored.id || snapshot.chainId !== chainId || snapshot.contract.toLowerCase() !== config.chain.core.toLowerCase() || snapshot.orderId !== orderId || snapshot.buyer !== stored.buyer || snapshot.seller !== stored.seller)
                throw Object.assign(Error('ALERT_RECORDS_UNAVAILABLE'), { status: 503 });
        }
        else {
            try {
                snapshot = await read(orderId);
            }
            catch {
                throw Object.assign(Error('ALERT_RECORDS_UNAVAILABLE'), { status: 503 });
            }
        }
        const principal = snapshot.buyer === wallet || snapshot.seller === wallet;
        if (!principal && !snapshot.quoteSellers?.includes(wallet))
            throw Object.assign(Error('ORDER_PARTICIPANT_REQUIRED'), { status: 403 });
        const tasks = await client.task.findMany({ where: { snapshotId: snapshot.id, ...(!principal ? { wallet } : {}) }, orderBy: { createdAt: 'desc' }, take: 30 }), outbox = await client.outbox.findMany({ where: { taskId: { in: tasks.map(t => t.id) } } }), channels = await client.channel.findMany({ where: { wallet }, select: { id: true, kind: true } });
        res.json({ orderId, chainId, status: snapshot.status, source: stored ? 'confirmed-records' : 'chain', recordedAt: stored?.updatedAt || null, blockNumber: snapshot.blockNumber, records: tasks.map(t => {
                const p = (0, domain_1.currentNotificationPayload)(t.kind, JSON.parse(t.payload), snapshot, t.wallet), rows = outbox.filter(o => o.taskId === t.id), self = t.wallet === wallet;
                const exercise = (0, domain_1.isBuyerExerciseNotice)(t.kind, p), verified = exercise ? (0, domain_1.verifiedExerciseDeadline)(p) : null;
                const deadline = exercise ? (verified ? new Date(verified * 1000) : null) : t.kind === 'result' && p.status === 10 ? null : t.deadline;
                const state = exercise && t.state === 'active' ? (snapshot.status !== 5 || snapshot.exerciseFeedStarted ? 'completed' : verified && verified * 1000 <= Date.now() ? 'expired' : t.state) : t.state;
                return { kind: t.kind, recipient: self ? 'self' : 'counterparty', state, actionable: t.actionable, title: p.title, action: p.action, responsible: p.responsible, deadline,
                    ...(exercise ? { deadlineType: 'seller_exercise_feed', exerciseRequestAt: verified ? p.exerciseRequestAt : null } : {}),
                    deliveries: self ? rows.map(o => ({ kind: channels.find(c => c.id === o.channelId)?.kind || 'channel', phase: o.phase, state: o.state, errorCode: o.state === 'sent' ? null : o.errorCode, confirmedAt: o.state === 'sent' ? o.dispatchedAt : null })) : undefined,
                    summary: self ? undefined : rows.some(o => o.state === 'sent') ? '发送已确认' : rows.some(o => o.state === 'unknown') ? '结果未确认' : rows.some(o => o.state === 'failed') ? '发送失败' : rows.length ? '排队中' : '暂无有效渠道或等待生成' };
            }) });
    }));
    app.use((error, _req, res, _next) => { const message = String(error.message || ''); const code = /^[A-Z][A-Z0-9_]{1,90}$/.test(message) ? message : 'REQUEST_FAILED'; res.status(Number(error.status) || 400).json({ code }); });
    return app;
}
async function main() { const config = (0, config_1.loadConfig)(); await (0, store_1.initializeDatabase)(); let reader = null; if (config.ready)
    reader = new chain_1.ChainReader(store_1.db, config); const app = createApp(store_1.db, config, (0, transports_1.createTransports)(config), async (id) => { if (!reader)
    throw Object.assign(Error('CHAIN_NOT_CONFIGURED'), { status: 503 }); return reader.read(id); }); const server = app.listen(config.port, config.host, () => console.log(JSON.stringify({ service: 'nst-alerts-api', port: config.port, enabled: config.enabled, required: config.required, ready: config.ready }))); const stop = () => server.close(() => { reader?.destroy(); void store_1.db.$disconnect(); }); process.on('SIGINT', stop); process.on('SIGTERM', stop); }
if (require.main === module)
    main().catch(() => { console.error('NST_ALERTS_API_START_FAILED'); process.exitCode = 1; });
