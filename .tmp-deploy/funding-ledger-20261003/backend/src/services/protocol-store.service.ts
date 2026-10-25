import crypto from 'crypto';
import prisma from '../config/database';

type Primitive = string | number | boolean | Date | null | undefined;
let schemaReady = false;

function now() {
    return new Date();
}

function id() {
    return crypto.randomUUID();
}

function toDb(value: Primitive): Primitive {
    if (typeof value === 'boolean') return value ? 1 : 0;
    return value ?? null;
}

function toBool(value: unknown): boolean {
    return value === true || value === 1 || value === '1' || value === 'true';
}

function toDate(value: unknown): Date | null {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value === 'number') return new Date(value);
    const parsed = new Date(String(value));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function query<T = any>(sql: string, ...params: Primitive[]): Promise<T[]> {
    return prisma.$queryRawUnsafe<T[]>(sql, ...params.map(toDb));
}

async function exec(sql: string, ...params: Primitive[]): Promise<number> {
    return prisma.$executeRawUnsafe(sql, ...params.map(toDb));
}

function hasProtocolDelegates(): boolean {
    const client = prisma as any;
    return Boolean(client.protocolClient && client.protocolApiKey && client.apiUsageLog && client.webhookDelivery);
}

async function isSQLiteRuntime(): Promise<boolean> {
    try {
        await query('SELECT sqlite_version() AS version');
        return true;
    } catch {
        return false;
    }
}

async function tableExists(tableName: string): Promise<boolean> {
    const rows = await query<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name = ?",
        tableName,
    );
    return rows.length > 0;
}

async function columnExists(tableName: string, columnName: string): Promise<boolean> {
    const rows = await query<{ name: string }>(`PRAGMA table_info("${tableName}")`);
    return rows.some((row) => row.name === columnName);
}

async function addColumnIfMissing(tableName: string, columnName: string, definition: string): Promise<void> {
    if (!(await columnExists(tableName, columnName))) {
        await exec(`ALTER TABLE "${tableName}" ADD COLUMN "${columnName}" ${definition}`);
    }
}

export async function ensureProtocolRuntimeSchema(): Promise<void> {
    if (hasProtocolDelegates()) return;
    if (schemaReady) return;
    if (!(await isSQLiteRuntime())) {
        throw new Error('Protocol Prisma client is stale and runtime DB is not SQLite. Run prisma generate/migrate before starting production.');
    }

    await addColumnIfMissing('Order', 'protocolClientId', 'TEXT');
    await addColumnIfMissing('Order', 'referencePrice', 'REAL');
    await addColumnIfMissing('Order', 'suggestedPrice', 'REAL');
    await addColumnIfMissing('Order', 'referenceSource', 'TEXT');

    if (!(await tableExists('ProtocolClient'))) {
        await exec(`
            CREATE TABLE "ProtocolClient" (
                "id" TEXT NOT NULL PRIMARY KEY,
                "name" TEXT NOT NULL,
                "slug" TEXT NOT NULL UNIQUE,
                "status" TEXT NOT NULL DEFAULT 'ACTIVE',
                "contactEmail" TEXT,
                "allowedCallbackHosts" TEXT NOT NULL DEFAULT '[]',
                "webhookSecret" TEXT,
                "dailyQuota" INTEGER NOT NULL DEFAULT 1000,
                "minuteQuota" INTEGER NOT NULL DEFAULT 60,
                "allowOverrides" INTEGER NOT NULL DEFAULT 0,
                "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);
    }

    if (!(await tableExists('ProtocolApiKey'))) {
        await exec(`
            CREATE TABLE "ProtocolApiKey" (
                "id" TEXT NOT NULL PRIMARY KEY,
                "clientId" TEXT NOT NULL,
                "name" TEXT NOT NULL,
                "keyHash" TEXT NOT NULL UNIQUE,
                "keyPrefix" TEXT NOT NULL,
                "status" TEXT NOT NULL DEFAULT 'ACTIVE',
                "expiresAt" DATETIME,
                "lastUsedAt" DATETIME,
                "revokedAt" DATETIME,
                "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);
    }

    if (!(await tableExists('ApiUsageLog'))) {
        await exec(`
            CREATE TABLE "ApiUsageLog" (
                "id" TEXT NOT NULL PRIMARY KEY,
                "clientId" TEXT NOT NULL,
                "apiKeyId" TEXT,
                "requestId" TEXT NOT NULL,
                "method" TEXT NOT NULL,
                "path" TEXT NOT NULL,
                "statusCode" INTEGER NOT NULL,
                "errorCode" TEXT,
                "ip" TEXT,
                "userAgent" TEXT,
                "requestHash" TEXT,
                "responseTimeMs" INTEGER,
                "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await exec('CREATE UNIQUE INDEX IF NOT EXISTS "ApiUsageLog_clientId_requestId_key" ON "ApiUsageLog" ("clientId", "requestId")');
    }

    if (!(await tableExists('WebhookDelivery'))) {
        await exec(`
            CREATE TABLE "WebhookDelivery" (
                "id" TEXT NOT NULL PRIMARY KEY,
                "clientId" TEXT,
                "orderId" TEXT,
                "event" TEXT NOT NULL,
                "callbackUrl" TEXT NOT NULL,
                "payloadHash" TEXT NOT NULL,
                "status" TEXT NOT NULL DEFAULT 'PENDING',
                "attempts" INTEGER NOT NULL DEFAULT 0,
                "lastStatusCode" INTEGER,
                "lastError" TEXT,
                "nextRetryAt" DATETIME,
                "deliveredAt" DATETIME,
                "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);
    }

    await exec('CREATE INDEX IF NOT EXISTS "Order_protocolClientId_idx" ON "Order" ("protocolClientId")');
    await exec('CREATE INDEX IF NOT EXISTS "ProtocolClient_status_idx" ON "ProtocolClient" ("status")');
    await exec('CREATE INDEX IF NOT EXISTS "ProtocolApiKey_clientId_idx" ON "ProtocolApiKey" ("clientId")');
    await exec('CREATE INDEX IF NOT EXISTS "ProtocolApiKey_status_idx" ON "ProtocolApiKey" ("status")');
    await exec('CREATE INDEX IF NOT EXISTS "ApiUsageLog_clientId_createdAt_idx" ON "ApiUsageLog" ("clientId", "createdAt")');
    await exec('CREATE INDEX IF NOT EXISTS "WebhookDelivery_status_nextRetryAt_idx" ON "WebhookDelivery" ("status", "nextRetryAt")');
    schemaReady = true;
}

export function normalizeProtocolClient(row: any) {
    if (!row) return null;
    return {
        ...row,
        allowOverrides: toBool(row.allowOverrides),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
    };
}

export function normalizeProtocolApiKey(row: any) {
    if (!row) return null;
    return {
        ...row,
        expiresAt: toDate(row.expiresAt),
        lastUsedAt: toDate(row.lastUsedAt),
        revokedAt: toDate(row.revokedAt),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
    };
}

export function normalizeRuntimeOrder(row: any) {
    if (!row) return null;
    return {
        ...row,
        expiresAt: toDate(row.expiresAt),
        settledAt: toDate(row.settledAt),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
    };
}

export async function findProtocolClientById(clientId: string) {
    if (hasProtocolDelegates()) {
        return (prisma as any).protocolClient.findUnique({ where: { id: clientId } });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query('SELECT * FROM "ProtocolClient" WHERE "id" = ? LIMIT 1', clientId);
    return normalizeProtocolClient(rows[0]);
}

export async function findProtocolClientBySlug(slug: string) {
    if (hasProtocolDelegates()) {
        return (prisma as any).protocolClient.findUnique({ where: { slug } });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query('SELECT * FROM "ProtocolClient" WHERE "slug" = ? LIMIT 1', slug);
    return normalizeProtocolClient(rows[0]);
}

export async function listProtocolClients() {
    if (hasProtocolDelegates()) {
        return (prisma as any).protocolClient.findMany({
            orderBy: { createdAt: 'desc' },
            include: {
                apiKeys: {
                    select: { id: true, name: true, keyPrefix: true, status: true, expiresAt: true, lastUsedAt: true, createdAt: true },
                    orderBy: { createdAt: 'desc' },
                },
            },
        });
    }
    await ensureProtocolRuntimeSchema();
    const clients = (await query('SELECT * FROM "ProtocolClient" ORDER BY "createdAt" DESC')).map(normalizeProtocolClient);
    const keys = await query('SELECT "id", "clientId", "name", "keyPrefix", "status", "expiresAt", "lastUsedAt", "createdAt" FROM "ProtocolApiKey" ORDER BY "createdAt" DESC');
    return clients.map((client: any) => ({
        ...client,
        apiKeys: keys
            .filter((key: any) => key.clientId === client.id)
            .map(normalizeProtocolApiKey),
    }));
}

export async function createProtocolClientRecord(data: Record<string, any>) {
    if (hasProtocolDelegates()) {
        return (prisma as any).protocolClient.create({ data });
    }
    await ensureProtocolRuntimeSchema();
    const clientId = id();
    const createdAt = now();
    await exec(
        `INSERT INTO "ProtocolClient" ("id", "name", "slug", "status", "contactEmail", "allowedCallbackHosts", "webhookSecret", "dailyQuota", "minuteQuota", "allowOverrides", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        clientId,
        data.name,
        data.slug,
        data.status || 'ACTIVE',
        data.contactEmail || null,
        data.allowedCallbackHosts || '[]',
        data.webhookSecret || null,
        Number(data.dailyQuota) || 1000,
        Number(data.minuteQuota) || 60,
        Boolean(data.allowOverrides),
        createdAt,
        createdAt,
    );
    return findProtocolClientById(clientId);
}

export async function updateProtocolClientRecord(clientId: string, data: Record<string, any>) {
    if (hasProtocolDelegates()) {
        return (prisma as any).protocolClient.update({ where: { id: clientId }, data });
    }
    await ensureProtocolRuntimeSchema();
    const entries = Object.entries(data).filter(([, value]) => value !== undefined);
    if (entries.length === 0) return findProtocolClientById(clientId);
    const setSql = entries.map(([key]) => `"${key}" = ?`).concat('"updatedAt" = ?').join(', ');
    await exec(
        `UPDATE "ProtocolClient" SET ${setSql} WHERE "id" = ?`,
        ...entries.map(([, value]) => value as Primitive),
        now(),
        clientId,
    );
    return findProtocolClientById(clientId);
}

export async function upsertProtocolClientRecord(data: Record<string, any>) {
    const existing = await findProtocolClientBySlug(data.slug);
    if (existing) {
        return updateProtocolClientRecord(existing.id, { status: data.status || 'ACTIVE' });
    }
    return createProtocolClientRecord(data);
}

export async function findProtocolApiKeyByHash(keyHash: string) {
    if (hasProtocolDelegates()) {
        return (prisma as any).protocolApiKey.findUnique({
            where: { keyHash },
            include: { client: true },
        });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query(
        `SELECT
            k.*,
            c."id" AS "client_id",
            c."name" AS "client_name",
            c."slug" AS "client_slug",
            c."status" AS "client_status",
            c."contactEmail" AS "client_contactEmail",
            c."allowedCallbackHosts" AS "client_allowedCallbackHosts",
            c."webhookSecret" AS "client_webhookSecret",
            c."dailyQuota" AS "client_dailyQuota",
            c."minuteQuota" AS "client_minuteQuota",
            c."allowOverrides" AS "client_allowOverrides",
            c."createdAt" AS "client_createdAt",
            c."updatedAt" AS "client_updatedAt"
         FROM "ProtocolApiKey" k
         JOIN "ProtocolClient" c ON c."id" = k."clientId"
         WHERE k."keyHash" = ?
         LIMIT 1`,
        keyHash,
    );
    const row: any = rows[0];
    if (!row) return null;
    const key = normalizeProtocolApiKey(row);
    key.client = normalizeProtocolClient({
        id: row.client_id,
        name: row.client_name,
        slug: row.client_slug,
        status: row.client_status,
        contactEmail: row.client_contactEmail,
        allowedCallbackHosts: row.client_allowedCallbackHosts,
        webhookSecret: row.client_webhookSecret,
        dailyQuota: row.client_dailyQuota,
        minuteQuota: row.client_minuteQuota,
        allowOverrides: row.client_allowOverrides,
        createdAt: row.client_createdAt,
        updatedAt: row.client_updatedAt,
    });
    return key;
}

export async function createProtocolApiKeyRecord(data: Record<string, any>) {
    if (hasProtocolDelegates()) {
        return (prisma as any).protocolApiKey.create({ data });
    }
    await ensureProtocolRuntimeSchema();
    const apiKeyId = id();
    const createdAt = now();
    await exec(
        `INSERT INTO "ProtocolApiKey" ("id", "clientId", "name", "keyHash", "keyPrefix", "status", "expiresAt", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        apiKeyId,
        data.clientId,
        data.name,
        data.keyHash,
        data.keyPrefix,
        data.status || 'ACTIVE',
        data.expiresAt || null,
        createdAt,
        createdAt,
    );
    const rows = await query('SELECT * FROM "ProtocolApiKey" WHERE "id" = ? LIMIT 1', apiKeyId);
    return normalizeProtocolApiKey(rows[0]);
}

export async function revokeProtocolApiKeyRecord(apiKeyId: string) {
    if (hasProtocolDelegates()) {
        return (prisma as any).protocolApiKey.update({
            where: { id: apiKeyId },
            data: { status: 'REVOKED', revokedAt: new Date() },
        });
    }
    await ensureProtocolRuntimeSchema();
    await exec(
        `UPDATE "ProtocolApiKey" SET "status" = 'REVOKED', "revokedAt" = ?, "updatedAt" = ? WHERE "id" = ?`,
        now(),
        now(),
        apiKeyId,
    );
    const rows = await query('SELECT * FROM "ProtocolApiKey" WHERE "id" = ? LIMIT 1', apiKeyId);
    return normalizeProtocolApiKey(rows[0]);
}

export async function touchProtocolApiKey(apiKeyId: string) {
    if (hasProtocolDelegates()) {
        await (prisma as any).protocolApiKey.update({
            where: { id: apiKeyId },
            data: { lastUsedAt: new Date() },
        });
        return;
    }
    await ensureProtocolRuntimeSchema();
    await exec('UPDATE "ProtocolApiKey" SET "lastUsedAt" = ?, "updatedAt" = ? WHERE "id" = ?', now(), now(), apiKeyId);
}

export async function countApiUsageLogs(clientId: string, since: Date) {
    if (hasProtocolDelegates()) {
        return (prisma as any).apiUsageLog.count({
            where: { clientId, createdAt: { gte: since } },
        });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query<{ count: bigint | number }>(
        'SELECT COUNT(*) AS count FROM "ApiUsageLog" WHERE "clientId" = ? AND "createdAt" >= ?',
        clientId,
        since,
    );
    return Number(rows[0]?.count || 0);
}

export async function findApiUsageLog(clientId: string, requestId: string) {
    if (hasProtocolDelegates()) {
        return (prisma as any).apiUsageLog.findUnique({
            where: { clientId_requestId: { clientId, requestId } },
        });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query('SELECT * FROM "ApiUsageLog" WHERE "clientId" = ? AND "requestId" = ? LIMIT 1', clientId, requestId);
    return rows[0] || null;
}

export async function createApiUsageLog(data: Record<string, any>) {
    if (hasProtocolDelegates()) {
        await (prisma as any).apiUsageLog.create({ data });
        return;
    }
    await ensureProtocolRuntimeSchema();
    await exec(
        `INSERT INTO "ApiUsageLog" ("id", "clientId", "apiKeyId", "requestId", "method", "path", "statusCode", "errorCode", "ip", "userAgent", "requestHash", "responseTimeMs", "createdAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id(),
        data.clientId,
        data.apiKeyId || null,
        data.requestId,
        data.method,
        data.path,
        data.statusCode,
        data.errorCode || null,
        data.ip || null,
        data.userAgent || null,
        data.requestHash || null,
        data.responseTimeMs || null,
        now(),
    );
}

export async function listApiUsageLogs(clientId: string, limit: number) {
    if (hasProtocolDelegates()) {
        return (prisma as any).apiUsageLog.findMany({
            where: { clientId },
            orderBy: { createdAt: 'desc' },
            take: limit,
        });
    }
    await ensureProtocolRuntimeSchema();
    return query('SELECT * FROM "ApiUsageLog" WHERE "clientId" = ? ORDER BY "createdAt" DESC LIMIT ?', clientId, limit);
}

export async function createWebhookDeliveryRecord(data: Record<string, any>) {
    if (hasProtocolDelegates()) {
        return (prisma as any).webhookDelivery.create({ data });
    }
    await ensureProtocolRuntimeSchema();
    const deliveryId = id();
    const createdAt = now();
    await exec(
        `INSERT INTO "WebhookDelivery" ("id", "clientId", "orderId", "event", "callbackUrl", "payloadHash", "status", "attempts", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        deliveryId,
        data.clientId || null,
        data.orderId || null,
        data.event,
        data.callbackUrl,
        data.payloadHash,
        data.status || 'PENDING',
        data.attempts || 0,
        createdAt,
        createdAt,
    );
    const rows = await query('SELECT * FROM "WebhookDelivery" WHERE "id" = ? LIMIT 1', deliveryId);
    return rows[0];
}

export async function updateWebhookDeliveryRecord(deliveryId: string, data: Record<string, any>) {
    if (hasProtocolDelegates()) {
        await (prisma as any).webhookDelivery.update({ where: { id: deliveryId }, data });
        return;
    }
    await ensureProtocolRuntimeSchema();
    const entries = Object.entries(data).filter(([, value]) => value !== undefined);
    if (entries.length === 0) return;
    const setSql = entries.map(([key]) => `"${key}" = ?`).concat('"updatedAt" = ?').join(', ');
    await exec(
        `UPDATE "WebhookDelivery" SET ${setSql} WHERE "id" = ?`,
        ...entries.map(([, value]) => value as Primitive),
        now(),
        deliveryId,
    );
}

export async function attachRuntimeOrderFields<T extends { id?: string | null }>(orders: T[]): Promise<T[]> {
    if (hasProtocolDelegates()) return orders;
    await ensureProtocolRuntimeSchema();
    const ids = orders.map((order) => order.id).filter((value): value is string => Boolean(value));
    if (ids.length === 0) return orders;
    const placeholders = ids.map(() => '?').join(', ');
    const rows = await query(
        `SELECT "id", "protocolClientId", "referencePrice", "suggestedPrice", "referenceSource" FROM "Order" WHERE "id" IN (${placeholders})`,
        ...ids,
    );
    const byId = new Map(rows.map((row: any) => [row.id, row]));
    return orders.map((order) => ({ ...order, ...(order.id ? byId.get(order.id) : null) }));
}

export async function findExistingRuntimeOrder(client: any, externalOrderId: string, feedType: string) {
    if (hasProtocolDelegates()) {
        return prisma.order.findFirst({
            where: {
                externalOrderId,
                feedType,
                OR: [
                    { protocolClientId: client.id },
                    { sourceProtocol: client.name },
                ],
            } as any,
        });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query(
        `SELECT * FROM "Order"
         WHERE "externalOrderId" = ? AND "feedType" = ? AND ("protocolClientId" = ? OR "sourceProtocol" = ?)
         ORDER BY "createdAt" DESC LIMIT 1`,
        externalOrderId,
        feedType,
        client.id,
        client.name,
    );
    return normalizeRuntimeOrder(rows[0]);
}

export async function createRuntimeOrder(data: Record<string, any>) {
    if (hasProtocolDelegates()) {
        return prisma.order.create({ data: data as any });
    }
    await ensureProtocolRuntimeSchema();
    const orderId = id();
    const createdAt = now();
    await exec(
        `INSERT INTO "Order" (
            "id", "symbol", "market", "country", "exchange", "feedType",
            "notionalAmount", "requiredFeeders", "consensusThreshold", "specialConditions",
            "rewardAmount", "feeAmount", "grabTimeout", "feedTimeout", "expiresAt", "status",
            "ipfsHash", "finalPrice", "settledAt", "txHash",
            "protocolClientId", "sourceProtocol", "externalOrderId", "externalRequestId",
            "referencePrice", "suggestedPrice", "referenceSource", "callbackUrl",
            "createdAt", "updatedAt"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        orderId,
        data.symbol,
        data.market,
        data.country,
        data.exchange,
        data.feedType,
        data.notionalAmount,
        data.requiredFeeders,
        data.consensusThreshold,
        data.specialConditions || '[]',
        data.rewardAmount,
        data.feeAmount || 5,
        data.grabTimeout || 300,
        data.feedTimeout || 600,
        data.expiresAt,
        data.status || 'OPEN',
        data.ipfsHash || null,
        data.finalPrice || null,
        data.settledAt || null,
        data.txHash || null,
        data.protocolClientId || null,
        data.sourceProtocol || null,
        data.externalOrderId || null,
        data.externalRequestId || null,
        data.referencePrice || null,
        data.suggestedPrice || null,
        data.referenceSource || null,
        data.callbackUrl || null,
        createdAt,
        createdAt,
    );
    return getRuntimeOrderById(orderId);
}

export async function getRuntimeOrderById(orderId: string) {
    if (hasProtocolDelegates()) {
        return prisma.order.findUnique({ where: { id: orderId } });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query('SELECT * FROM "Order" WHERE "id" = ? LIMIT 1', orderId);
    return normalizeRuntimeOrder(rows[0]);
}

export async function getClientRuntimeOrder(client: any, orderId: string) {
    if (hasProtocolDelegates()) {
        return prisma.order.findFirst({
            where: {
                id: orderId,
                OR: [
                    { protocolClientId: client.id },
                    { sourceProtocol: client.name },
                ],
            } as any,
        });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query(
        `SELECT * FROM "Order" WHERE "id" = ? AND ("protocolClientId" = ? OR "sourceProtocol" = ?) LIMIT 1`,
        orderId,
        client.id,
        client.name,
    );
    return normalizeRuntimeOrder(rows[0]);
}

export async function listClientRuntimeOrders(client: any, input: { status?: string; since?: string; limit: number; offset: number }) {
    if (hasProtocolDelegates()) {
        const where: any = {
            OR: [
                { protocolClientId: client.id },
                { sourceProtocol: client.name },
            ],
        };
        if (input.status) where.status = input.status;
        if (input.since) where.createdAt = { gte: new Date(input.since) };
        const [orders, total] = await Promise.all([
            prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, take: input.limit, skip: input.offset }),
            prisma.order.count({ where }),
        ]);
        return { orders, total };
    }
    await ensureProtocolRuntimeSchema();
    const filters = ['("protocolClientId" = ? OR "sourceProtocol" = ?)'];
    const params: Primitive[] = [client.id, client.name];
    if (input.status) {
        filters.push('"status" = ?');
        params.push(input.status);
    }
    if (input.since) {
        filters.push('"createdAt" >= ?');
        params.push(new Date(input.since));
    }
    const where = filters.join(' AND ');
    const orders = await query(
        `SELECT * FROM "Order" WHERE ${where} ORDER BY "createdAt" DESC LIMIT ? OFFSET ?`,
        ...params,
        input.limit,
        input.offset,
    );
    const counts = await query<{ count: bigint | number }>(`SELECT COUNT(*) AS count FROM "Order" WHERE ${where}`, ...params);
    return { orders: orders.map(normalizeRuntimeOrder), total: Number(counts[0]?.count || 0) };
}

export async function updateRuntimeOrderIpfsHash(orderId: string, ipfsHash: string) {
    if (hasProtocolDelegates()) {
        await prisma.order.update({ where: { id: orderId }, data: { ipfsHash } });
        return;
    }
    await ensureProtocolRuntimeSchema();
    await exec('UPDATE "Order" SET "ipfsHash" = ?, "updatedAt" = ? WHERE "id" = ?', ipfsHash, now(), orderId);
}
