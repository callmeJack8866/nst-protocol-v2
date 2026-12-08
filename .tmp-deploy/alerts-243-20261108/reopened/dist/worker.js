"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.workerError = workerError;
exports.createWorkerSteps = createWorkerSteps;
exports.startWorker = startWorker;
const config_1 = require("./config");
const store_1 = require("./store");
const transports_1 = require("./transports");
const bindings_1 = require("./bindings");
const chain_1 = require("./chain");
const jobs_1 = require("./jobs");
function workerError(stage, error) {
    const clean = (value) => typeof value === 'string' && /^[A-Z0-9_-]{1,64}$/.test(value) ? value : undefined;
    return { service: 'nst-alerts-worker', stage, code: clean(error?.code) || clean(error?.message) || 'STAGE_FAILED', rpcCode: Number(error?.info?.error?.code || error?.error?.code) || undefined, method: /^eth_[a-zA-Z0-9]+$/.test(error?.payload?.method || '') ? error.payload.method : undefined, orderId: Number.isSafeInteger(error?.orderId) && error.orderId > 0 ? error.orderId : undefined, blockNumber: Number.isSafeInteger(error?.blockNumber) && error.blockNumber >= 0 ? error.blockNumber : undefined };
}
function createWorkerSteps(client, config, indexer, jobs, bindings, transport) {
    let telegramVerified = false;
    const beat = async (key, count = 0) => { const expiresAt = new Date(Date.now() + 90000); await client.rateLimit.upsert({ where: { key }, create: { key, count, expiresAt }, update: { count, expiresAt } }); };
    return {
        heartbeat: () => beat('worker-process-heartbeat'),
        sync: async () => { const progress = config.enabled && indexer ? await indexer.tick() : null; await beat('worker-sync-heartbeat', progress?.lag || 0); return progress?.behind ? 100 : 5000; },
        delivery: async () => { if (config.enabled) {
            await jobs.recover();
            await jobs.queue();
            for (let i = 0; i < 20; i++)
                if (!await jobs.deliverOne())
                    break;
        } await beat('worker-delivery-heartbeat'); return 1000; },
        telegram: async () => {
            if (!telegramVerified) {
                const me = await transport.telegram('getMe', {});
                if (!me.ok || !me.result?.is_bot || String(me.result.username).toLowerCase() !== config.tg.username.toLowerCase())
                    throw Error('BOT_USERNAME_TOKEN_MISMATCH');
                const info = await transport.telegram('getWebhookInfo', {});
                if (!info.ok || info.result?.url)
                    throw Error('DEDICATED_BOT_HAS_WEBHOOK_DO_NOT_TAKE_OVER');
                telegramVerified = true;
            }
            const cursor = await client.chainCursor.findUnique({ where: { id: 'tg-offset' } });
            const result = await transport.telegram('getUpdates', { offset: cursor?.blockNumber || 0, timeout: 25, allowed_updates: ['message', 'my_chat_member'] });
            if (!result.ok)
                throw Object.assign(Error('TG_POLL_FAILED'), { code: `TG_${Number(result.error_code) || 'POLL'}` });
            for (const update of result.result || []) {
                await bindings.telegramUpdate(update);
                await client.chainCursor.upsert({ where: { id: 'tg-offset' }, create: { id: 'tg-offset', blockNumber: Number(update.update_id) + 1, blockHash: 'telegram' }, update: { blockNumber: Number(update.update_id) + 1 } });
            }
            await beat('worker-telegram-heartbeat');
            return 0;
        },
    };
}
async function startWorker() {
    const config = (0, config_1.loadConfig)();
    await (0, store_1.initializeDatabase)();
    let stopped = false;
    const transport = (0, transports_1.createTransports)(config), bindings = new bindings_1.Bindings(store_1.db, config, transport);
    const reader = config.ready ? new chain_1.ChainReader(store_1.db, config) : null, jobs = new jobs_1.Jobs(store_1.db, config, transport, async (id) => { if (!reader)
        throw Error('CHAIN_NOT_CONFIGURED'); return reader.read(id); }), indexer = reader ? new chain_1.Indexer(store_1.db, reader, jobs) : null;
    const sleep = (ms) => new Promise(resolve => { const t = setTimeout(resolve, ms); t.unref(); });
    const telegramEnabled = config.enabled && config.tgReady;
    const steps = createWorkerSteps(store_1.db, config, indexer, jobs, bindings, transport);
    const loop = async (stage, fn, delay) => {
        let failures = 0, lastReport = 0;
        while (!stopped) {
            let wait = delay;
            try {
                const next = await fn();
                if (typeof next === 'number')
                    wait = next;
                failures = 0;
            }
            catch (error) {
                failures++;
                wait = Math.min(30000, 1000 * 2 ** Math.min(failures, 5));
                if (!lastReport || Date.now() - lastReport >= 30000) {
                    console.error(JSON.stringify({ ...workerError(stage, error), failures, retryMs: wait }));
                    lastReport = Date.now();
                }
            }
            if (!stopped)
                await sleep(wait);
        }
    };
    const stop = () => { stopped = true; };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    // Keep a referenced heartbeat even when unconfigured, with no outbound calls.
    const keepAlive = setInterval(() => { }, 30000);
    console.log(JSON.stringify({ service: 'nst-alerts-worker', enabled: config.enabled, ready: config.ready, telegram: telegramEnabled }));
    await Promise.all([loop('sync', steps.sync, 5000), loop('delivery', steps.delivery, 1000), loop('heartbeat', steps.heartbeat, 10000), ...(telegramEnabled ? [loop('telegram', steps.telegram, 0)] : [])]);
    clearInterval(keepAlive);
    await store_1.db.$disconnect();
    reader?.destroy();
}
if (require.main === module)
    startWorker().catch(() => { console.error('NST_ALERTS_WORKER_START_FAILED'); process.exitCode = 1; });
