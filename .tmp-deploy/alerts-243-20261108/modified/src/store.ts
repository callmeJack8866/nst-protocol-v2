import { PrismaClient } from '@prisma/client';
export const db = new PrismaClient({ log: ['error'] });
export async function initializeDatabase(client = db) { await client.$queryRawUnsafe('PRAGMA journal_mode=WAL'); await client.$queryRawUnsafe('PRAGMA busy_timeout=5000'); }
export async function limit(client: PrismaClient, key: string, maximum: number, seconds: number, now = new Date()) {
  const expiresAt = new Date(now.getTime() + seconds * 1000);
  const allowed = await client.$transaction(async tx => {
    await tx.rateLimit.deleteMany({ where: { key, expiresAt: { lte: now } } });
    const row = await tx.rateLimit.upsert({ where: { key }, create: { key, count: 1, expiresAt }, update: { count: { increment: 1 } } });
    return row.count <= maximum;
  });
  if (!allowed) throw Object.assign(Error('RATE_LIMITED'), { status: 429 });
}
