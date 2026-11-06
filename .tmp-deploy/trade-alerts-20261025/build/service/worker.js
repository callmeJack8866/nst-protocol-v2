"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startWorker = startWorker;
const config_1 = require("./config");
const store_1 = require("./store");
const transports_1 = require("./transports");
const bindings_1 = require("./bindings");
const chain_1 = require("./chain");
const jobs_1 = require("./jobs");
async function startWorker() {
    const config = (0, config_1.loadConfig)();
    await (0, store_1.initializeDatabase)();
    let stopped = false;
    const transport = (0, transports_1.createTransports)(config), bindings = new bindings_1.Bindings(store_1.db, config, transport);
    const reader = config.ready ? new chain_1.ChainReader(store_1.db, config) : null, jobs = new jobs_1.Jobs(store_1.db, config, transport, async (id) => { if (!reader)
        throw Error('CHAIN_NOT_CONFIGURED'); return reader.read(id); }), indexer = reader ? new chain_1.Indexer(store_1.db, reader, jobs) : null;
    const sleep = (ms) => new Promise(resolve => { const t = setTimeout(resolve, ms); t.unref(); });
    let telegramEnabled = false;
    if (config.enabled && config.tgReady) {
        const me = await transport.telegram('getMe', {});
        if (!me.ok || !me.result?.is_bot || String(me.result.username).toLowerCase() !== config.tg.username.toLowerCase())
            throw Error('BOT_USERNAME_TOKEN_MISMATCH');
        const info = await transport.telegram('getWebhookInfo', {});
        if (!info.ok || info.result?.url)
            throw Error('DEDICATED_BOT_HAS_WEBHOOK_DO_NOT_TAKE_OVER');
        telegramEnabled = true;
    }
    const chainLoop = async () => { while (!stopped) {
        try {
            if (config.enabled) {
                if (indexer)
                    await indexer.tick();
                await jobs.recover();
                await jobs.queue();
                for (let i = 0; i < 20 && !stopped; i++)
                    if (!await jobs.deliverOne())
                        break;
            }
            await store_1.db.rateLimit.upsert({ where: { key: 'worker-heartbeat' }, create: { key: 'worker-heartbeat', count: 1, expiresAt: new Date(Date.now() + 45000) }, update: { expiresAt: new Date(Date.now() + 45000) } });
        }
        catch {
            console.error('NST_ALERTS_WORKER_TICK_FAILED');
        }
        await sleep(5000);
    } };
    const telegramLoop = async () => { while (!stopped && telegramEnabled) {
        try {
            const cursor = await store_1.db.chainCursor.findUnique({ where: { id: 'tg-offset' } });
            const result = await transport.telegram('getUpdates', { offset: cursor?.blockNumber || 0, timeout: 25, allowed_updates: ['message', 'my_chat_member'] });
            if (!result.ok)
                throw Error('TG_POLL_FAILED');
            for (const update of result.result || []) {
                await bindings.telegramUpdate(update);
                await store_1.db.chainCursor.upsert({ where: { id: 'tg-offset' }, create: { id: 'tg-offset', blockNumber: Number(update.update_id) + 1, blockHash: 'telegram' }, update: { blockNumber: Number(update.update_id) + 1 } });
            }
        }
        catch {
            console.error('NST_ALERTS_TG_POLL_FAILED');
            await sleep(5000);
        }
    } };
    const stop = () => { stopped = true; };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    // Keep a referenced heartbeat even when unconfigured, with no outbound calls.
    const keepAlive = setInterval(() => { }, 30000);
    console.log(JSON.stringify({ service: 'nst-alerts-worker', enabled: config.enabled, ready: config.ready, telegram: telegramEnabled }));
    await Promise.all([chainLoop(), telegramLoop()]);
    clearInterval(keepAlive);
    await store_1.db.$disconnect();
    reader?.provider.destroy();
}
if (require.main === module)
    startWorker().catch(() => { console.error('NST_ALERTS_WORKER_START_FAILED'); process.exitCode = 1; });
