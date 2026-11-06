"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.db = void 0;
exports.initializeDatabase = initializeDatabase;
exports.limit = limit;
const client_1 = require("@prisma/client");
exports.db = new client_1.PrismaClient({ log: ['error'] });
async function initializeDatabase(client = exports.db) { await client.$queryRawUnsafe('PRAGMA journal_mode=WAL'); await client.$queryRawUnsafe('PRAGMA busy_timeout=5000'); }
async function limit(client, key, maximum, seconds, now = new Date()) {
    const expiresAt = new Date(now.getTime() + seconds * 1000);
    const allowed = await client.$transaction(async (tx) => {
        await tx.rateLimit.deleteMany({ where: { key, expiresAt: { lte: now } } });
        const row = await tx.rateLimit.upsert({ where: { key }, create: { key, count: 1, expiresAt }, update: { count: { increment: 1 } } });
        return row.count <= maximum;
    });
    if (!allowed)
        throw Object.assign(Error('RATE_LIMITED'), { status: 429 });
}
