"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Jobs = void 0;
const crypto_1 = require("./crypto");
const domain_1 = require("./domain");
class Jobs {
    db;
    config;
    transport;
    read;
    now;
    queueCursor = '';
    constructor(db, config, transport, read, now = () => new Date()) {
        this.db = db;
        this.config = config;
        this.transport = transport;
        this.read = read;
        this.now = now;
    }
    async record(snapshot, eventId, blockHash, initial = false) {
        return this.db.$transaction(async (tx) => {
            if ((await tx.chainEvent.findUnique({ where: { id: eventId } }))?.canonical)
                return;
            const old = await tx.orderSnapshot.findUnique({ where: { id: snapshot.id } }), previous = old ? JSON.parse(old.data) : null;
            await tx.chainEvent.upsert({ where: { id: eventId }, create: { id: eventId, blockNumber: snapshot.blockNumber, blockHash, snapshotId: snapshot.id, data: JSON.stringify(snapshot) }, update: { canonical: true, blockNumber: snapshot.blockNumber, blockHash, data: JSON.stringify(snapshot) } });
            await tx.orderSnapshot.upsert({ where: { id: snapshot.id }, create: { id: snapshot.id, chainId: snapshot.chainId, contract: snapshot.contract, orderId: snapshot.orderId, buyer: snapshot.buyer, seller: snapshot.seller, data: JSON.stringify(snapshot), blockNumber: snapshot.blockNumber }, update: { buyer: snapshot.buyer, seller: snapshot.seller, data: JSON.stringify(snapshot), blockNumber: snapshot.blockNumber, updatedAt: this.now() } });
            const active = await tx.task.findMany({ where: { snapshotId: snapshot.id, state: 'active' } });
            for (const task of active)
                if (!(0, domain_1.taskStillValid)(task.kind, JSON.parse(task.payload), snapshot, task.cycle))
                    await tx.task.update({ where: { id: task.id }, data: { state: 'completed' } });
            for (const intent of (0, domain_1.deriveIntents)(previous, snapshot, this.config.web, eventId, initial)) {
                const id = (0, crypto_1.hash)([snapshot.id, intent.kind, intent.cycle, intent.wallet].join(':'));
                const initialAt = new Date(this.now().getTime() + (intent.kind === 'feed' || intent.kind === 'margin' ? 10000 : 0));
                const deadline = intent.deadline ? new Date(intent.deadline * 1000) : null;
                const remind = intent.actionable && intent.deadline ? new Date((0, domain_1.reminderTime)(intent.startedAt, intent.deadline) * 1000) : null;
                if (deadline && deadline <= this.now())
                    continue;
                const covered = !!remind && remind <= initialAt;
                const priorTask = await tx.task.findUnique({ where: { id } });
                const payload = JSON.stringify({ ...intent.payload, ...(snapshot.observedAt ? { eventTime: snapshot.observedAt } : {}) });
                await tx.task.upsert({ where: { id }, create: { id, snapshotId: snapshot.id, wallet: intent.wallet, kind: intent.kind, cycle: intent.cycle, sourceEventId: eventId, actionable: intent.actionable, startedAt: new Date(intent.startedAt * 1000), deadline, remindAt: remind, payload, initialAt, reminderCovered: covered }, update: { payload, state: 'active' } });
                // Re-mined canonical tasks may resume only work that provably never dispatched.
                // Sent/unknown attempts retain their original deduplication identity.
                if (priorTask?.state === 'orphaned')
                    await tx.outbox.updateMany({ where: { taskId: id, state: 'cancelled', attempts: 0, dispatchedAt: null, errorCode: 'TASK_OR_CHANNEL_NO_LONGER_ACTIVE' }, data: { state: 'queued', errorCode: null, availableAt: this.now() } });
            }
            // A later margin update in the coalescing window supersedes unsent seller price-only alerts.
            if (snapshot.marginDeadline > 0) {
                const priceTasks = await tx.task.findMany({ where: { snapshotId: snapshot.id, kind: 'feed', wallet: snapshot.seller, state: 'active', initialAt: { gt: this.now() } } });
                for (const task of priceTasks)
                    await tx.task.update({ where: { id: task.id }, data: { state: 'completed' } });
            }
        });
    }
    async queue() {
        const tasks = await this.db.task.findMany({ where: { state: 'active', initialAt: { lte: this.now() }, id: { gt: this.queueCursor } }, take: 200, orderBy: { id: 'asc' } });
        this.queueCursor = tasks.at(-1)?.id || '';
        for (const task of tasks) {
            // Channel tests already have their exact requested Outbox rows atomically.
            // Do not fan them out to the wallet's other channels on the next queue pass.
            if (task.kind === 'test')
                continue;
            if (task.deadline && task.deadline <= this.now()) {
                await this.db.task.update({ where: { id: task.id }, data: { state: 'expired' } });
                continue;
            }
            const channels = await this.db.channel.findMany({ where: { wallet: task.wallet, state: 'active' } });
            for (const channel of channels) {
                // A newly bound/replaced channel gets the current actionable task, not old historical results.
                const eventTime = Number(JSON.parse(task.payload).eventTime || 0), occurred = eventTime > 0 ? new Date(eventTime * 1000) : task.createdAt;
                if (!task.actionable && channel.verifiedAt > occurred)
                    continue;
                const initial = await this.db.outbox.findUnique({ where: { taskId_channelId_channelVersion_phase: { taskId: task.id, channelId: channel.id, channelVersion: channel.version, phase: 'initial' } } });
                const phases = ['initial'];
                // Evaluate coverage per channel: failure/unknown on TG must not suppress email's reminder.
                // An initial dispatch already inside the reminder window is the merged urgent reminder.
                if (!task.reminderCovered && task.remindAt && task.remindAt <= this.now() && initial?.state === 'sent' && initial.dispatchedAt && initial.dispatchedAt < task.remindAt)
                    phases.push('reminder');
                for (const phase of phases)
                    await this.db.outbox.upsert({ where: { taskId_channelId_channelVersion_phase: { taskId: task.id, channelId: channel.id, channelVersion: channel.version, phase } }, create: { taskId: task.id, channelId: channel.id, channelVersion: channel.version, phase, availableAt: this.now() }, update: {} });
            }
        }
    }
    async recover() {
        const rows = await this.db.outbox.findMany({ where: { state: 'processing', leaseUntil: { lt: this.now() } } });
        for (const row of rows)
            await this.db.$transaction(async (tx) => { const changed = await tx.outbox.updateMany({ where: { id: row.id, state: 'processing', leaseUntil: { lt: this.now() } }, data: { state: row.dispatchedAt ? 'unknown' : 'queued', errorCode: row.dispatchedAt ? 'PROCESS_LOST_ACK' : null, leaseUntil: null, leaseToken: null } }); if (changed.count && row.dispatchedAt)
                await tx.attempt.create({ data: { outboxId: row.id, state: 'unknown', code: 'PROCESS_LOST_ACK' } }); });
    }
    async deliverOne() {
        const row = await this.db.outbox.findFirst({ where: { state: 'queued', availableAt: { lte: this.now() } }, orderBy: { availableAt: 'asc' } });
        if (!row)
            return false;
        const leaseToken = (0, crypto_1.randomToken)();
        const claimed = await this.db.outbox.updateMany({ where: { id: row.id, state: 'queued' }, data: { state: 'processing', leaseToken, leaseUntil: new Date(this.now().getTime() + 60000) } });
        if (!claimed.count)
            return true;
        const [task, channel] = await Promise.all([this.db.task.findUnique({ where: { id: row.taskId } }), this.db.channel.findUnique({ where: { id: row.channelId } })]);
        const cancel = async (code) => { await this.db.outbox.updateMany({ where: { id: row.id, leaseToken }, data: { state: 'cancelled', errorCode: code, leaseToken: null, leaseUntil: null } }); };
        if (!task || task.state !== 'active' || !channel || channel.state !== 'active' || channel.version !== row.channelVersion || task.deadline && task.deadline <= this.now()) {
            await cancel('TASK_OR_CHANNEL_NO_LONGER_ACTIVE');
            return true;
        }
        let payload = JSON.parse(task.payload);
        try {
            if (task.kind !== 'test') {
                const snapshot = await this.read(payload.orderId);
                if (snapshot.orderId !== payload.orderId || snapshot.chainId !== this.config.chain.id)
                    throw Error('ORDER_STATE_MISMATCH');
                if (!(0, domain_1.taskStillValid)(task.kind, payload, snapshot, task.cycle)) {
                    await this.db.task.update({ where: { id: task.id }, data: { state: 'completed' } });
                    await cancel('TASK_COMPLETED');
                    return true;
                }
                payload = (0, domain_1.currentNotificationPayload)(task.kind, payload, snapshot, task.wallet);
            }
        }
        catch {
            await this.db.outbox.updateMany({ where: { id: row.id, leaseToken }, data: { state: 'queued', availableAt: new Date(this.now().getTime() + 30000), errorCode: 'CHAIN_STATE_UNVERIFIED', leaseUntil: null, leaseToken: null } });
            return true;
        }
        if (payload.deadline && payload.deadline * 1000 <= this.now().getTime()) {
            await cancel('CURRENT_DEADLINE_PASSED');
            return true;
        }
        if (JSON.stringify(payload) !== task.payload)
            await this.db.task.updateMany({ where: { id: task.id, state: 'active' }, data: { payload: JSON.stringify(payload) } });
        const currentChannel = await this.db.channel.findUnique({ where: { id: channel.id } }), currentTask = await this.db.task.findUnique({ where: { id: task.id } });
        if (currentChannel?.state !== 'active' || currentChannel.version !== row.channelVersion || currentTask?.state !== 'active' || currentTask.deadline && currentTask.deadline <= this.now()) {
            await cancel('REVOKED_DURING_STATE_READ');
            return true;
        }
        // Persist dispatch intent before external I/O. A crash after this point is never blindly retried.
        await this.db.outbox.updateMany({ where: { id: row.id, leaseToken }, data: { dispatchedAt: this.now() } });
        const phase = row.phase === 'initial' && task.actionable && task.remindAt && task.remindAt <= this.now() ? 'urgent' : row.phase;
        let result;
        try {
            result = await this.transport.send(channel.kind, (0, crypto_1.open)(this.config.encryptionKey, channel.encrypted), (0, domain_1.renderMessage)(payload, phase), payload.link, payload.subject ? { subject: payload.subject } : undefined);
        }
        catch {
            result = { state: 'unknown', code: 'TRANSPORT_ACK_UNKNOWN' };
        }
        const attempts = row.attempts + 1, delays = [30, 120, 300, 900];
        const retry = result.state === 'failed' && !result.permanent && attempts <= delays.length;
        await this.db.$transaction(async (tx) => {
            await tx.attempt.create({ data: { outboxId: row.id, state: result.state, code: result.code, providerId: result.providerId } });
            await tx.outbox.updateMany({ where: { id: row.id, leaseToken }, data: { state: retry ? 'queued' : result.state, attempts, errorCode: result.code || null, providerId: result.providerId || null, availableAt: new Date(this.now().getTime() + Math.max(delays[attempts - 1] || 0, result.retryAfter || 0) * 1000), dispatchedAt: retry ? null : this.now(), leaseToken: null, leaseUntil: null } });
            if (result.invalidChannel) {
                await tx.channel.updateMany({ where: { id: channel.id, version: row.channelVersion }, data: { state: 'invalid', version: { increment: 1 } } });
                await tx.wallet.update({ where: { address: channel.wallet }, data: { version: { increment: 1 } } });
            }
        });
        return true;
    }
    async test(wallet, kind) {
        const channels = await this.db.channel.findMany({ where: { wallet, kind, state: 'active' } });
        if (!channels.length)
            throw Object.assign(Error('NO_ACTIVE_CHANNEL'), { status: 400 });
        const id = (0, crypto_1.hash)(`test:${wallet}:${(0, crypto_1.randomToken)()}`), payload = { orderId: 0, asset: '交易提醒测试', title: 'NST 测试提醒', action: '这是一条测试消息，无需交易或转账。', responsible: '当前钱包', deadline: null, link: `${this.config.web}/nst/profile#trade-alerts`, status: 0 };
        await this.db.$transaction(async (tx) => { await tx.task.create({ data: { id, snapshotId: 'test', wallet, kind: 'test', cycle: id, actionable: false, startedAt: this.now(), payload: JSON.stringify(payload), initialAt: this.now() } }); for (const channel of channels)
            await tx.outbox.create({ data: { taskId: id, channelId: channel.id, channelVersion: channel.version, phase: 'initial', availableAt: this.now() } }); });
        return { id, state: 'queued' };
    }
}
exports.Jobs = Jobs;
