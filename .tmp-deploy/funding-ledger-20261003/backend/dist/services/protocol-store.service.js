"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureProtocolRuntimeSchema = ensureProtocolRuntimeSchema;
exports.normalizeProtocolClient = normalizeProtocolClient;
exports.normalizeProtocolApiKey = normalizeProtocolApiKey;
exports.normalizeRuntimeOrder = normalizeRuntimeOrder;
exports.findProtocolClientById = findProtocolClientById;
exports.findProtocolClientBySlug = findProtocolClientBySlug;
exports.listProtocolClients = listProtocolClients;
exports.createProtocolClientRecord = createProtocolClientRecord;
exports.updateProtocolClientRecord = updateProtocolClientRecord;
exports.upsertProtocolClientRecord = upsertProtocolClientRecord;
exports.findProtocolApiKeyByHash = findProtocolApiKeyByHash;
exports.createProtocolApiKeyRecord = createProtocolApiKeyRecord;
exports.revokeProtocolApiKeyRecord = revokeProtocolApiKeyRecord;
exports.touchProtocolApiKey = touchProtocolApiKey;
exports.countApiUsageLogs = countApiUsageLogs;
exports.findApiUsageLog = findApiUsageLog;
exports.createApiUsageLog = createApiUsageLog;
exports.listApiUsageLogs = listApiUsageLogs;
exports.createWebhookDeliveryRecord = createWebhookDeliveryRecord;
exports.updateWebhookDeliveryRecord = updateWebhookDeliveryRecord;
exports.attachRuntimeOrderFields = attachRuntimeOrderFields;
exports.findExistingRuntimeOrder = findExistingRuntimeOrder;
exports.createRuntimeOrder = createRuntimeOrder;
exports.getRuntimeOrderById = getRuntimeOrderById;
exports.getClientRuntimeOrder = getClientRuntimeOrder;
exports.listClientRuntimeOrders = listClientRuntimeOrders;
exports.updateRuntimeOrderIpfsHash = updateRuntimeOrderIpfsHash;
const crypto_1 = __importDefault(require("crypto"));
const database_1 = __importDefault(require("../config/database"));
let schemaReady = false;
function now() {
    return new Date();
}
function id() {
    return crypto_1.default.randomUUID();
}
function toDb(value) {
    if (typeof value === 'boolean')
        return value ? 1 : 0;
    return value ?? null;
}
function toBool(value) {
    return value === true || value === 1 || value === '1' || value === 'true';
}
function toDate(value) {
    if (!value)
        return null;
    if (value instanceof Date)
        return value;
    if (typeof value === 'number')
        return new Date(value);
    const parsed = new Date(String(value));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}
async function query(sql, ...params) {
    return database_1.default.$queryRawUnsafe(sql, ...params.map(toDb));
}
async function exec(sql, ...params) {
    return database_1.default.$executeRawUnsafe(sql, ...params.map(toDb));
}
function hasProtocolDelegates() {
    const client = database_1.default;
    return Boolean(client.protocolClient && client.protocolApiKey && client.apiUsageLog && client.webhookDelivery);
}
async function isSQLiteRuntime() {
    try {
        await query('SELECT sqlite_version() AS version');
        return true;
    }
    catch {
        return false;
    }
}
async function tableExists(tableName) {
    const rows = await query("SELECT name FROM sqlite_master WHERE type='table' AND name = ?", tableName);
    return rows.length > 0;
}
async function columnExists(tableName, columnName) {
    const rows = await query(`PRAGMA table_info("${tableName}")`);
    return rows.some((row) => row.name === columnName);
}
async function addColumnIfMissing(tableName, columnName, definition) {
    if (!(await columnExists(tableName, columnName))) {
        await exec(`ALTER TABLE "${tableName}" ADD COLUMN "${columnName}" ${definition}`);
    }
}
async function ensureProtocolRuntimeSchema() {
    if (hasProtocolDelegates())
        return;
    if (schemaReady)
        return;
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
function normalizeProtocolClient(row) {
    if (!row)
        return null;
    return {
        ...row,
        allowOverrides: toBool(row.allowOverrides),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
    };
}
function normalizeProtocolApiKey(row) {
    if (!row)
        return null;
    return {
        ...row,
        expiresAt: toDate(row.expiresAt),
        lastUsedAt: toDate(row.lastUsedAt),
        revokedAt: toDate(row.revokedAt),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
    };
}
function normalizeRuntimeOrder(row) {
    if (!row)
        return null;
    return {
        ...row,
        expiresAt: toDate(row.expiresAt),
        settledAt: toDate(row.settledAt),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
    };
}
async function findProtocolClientById(clientId) {
    if (hasProtocolDelegates()) {
        return database_1.default.protocolClient.findUnique({ where: { id: clientId } });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query('SELECT * FROM "ProtocolClient" WHERE "id" = ? LIMIT 1', clientId);
    return normalizeProtocolClient(rows[0]);
}
async function findProtocolClientBySlug(slug) {
    if (hasProtocolDelegates()) {
        return database_1.default.protocolClient.findUnique({ where: { slug } });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query('SELECT * FROM "ProtocolClient" WHERE "slug" = ? LIMIT 1', slug);
    return normalizeProtocolClient(rows[0]);
}
async function listProtocolClients() {
    if (hasProtocolDelegates()) {
        return database_1.default.protocolClient.findMany({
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
    return clients.map((client) => ({
        ...client,
        apiKeys: keys
            .filter((key) => key.clientId === client.id)
            .map(normalizeProtocolApiKey),
    }));
}
async function createProtocolClientRecord(data) {
    if (hasProtocolDelegates()) {
        return database_1.default.protocolClient.create({ data });
    }
    await ensureProtocolRuntimeSchema();
    const clientId = id();
    const createdAt = now();
    await exec(`INSERT INTO "ProtocolClient" ("id", "name", "slug", "status", "contactEmail", "allowedCallbackHosts", "webhookSecret", "dailyQuota", "minuteQuota", "allowOverrides", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, clientId, data.name, data.slug, data.status || 'ACTIVE', data.contactEmail || null, data.allowedCallbackHosts || '[]', data.webhookSecret || null, Number(data.dailyQuota) || 1000, Number(data.minuteQuota) || 60, Boolean(data.allowOverrides), createdAt, createdAt);
    return findProtocolClientById(clientId);
}
async function updateProtocolClientRecord(clientId, data) {
    if (hasProtocolDelegates()) {
        return database_1.default.protocolClient.update({ where: { id: clientId }, data });
    }
    await ensureProtocolRuntimeSchema();
    const entries = Object.entries(data).filter(([, value]) => value !== undefined);
    if (entries.length === 0)
        return findProtocolClientById(clientId);
    const setSql = entries.map(([key]) => `"${key}" = ?`).concat('"updatedAt" = ?').join(', ');
    await exec(`UPDATE "ProtocolClient" SET ${setSql} WHERE "id" = ?`, ...entries.map(([, value]) => value), now(), clientId);
    return findProtocolClientById(clientId);
}
async function upsertProtocolClientRecord(data) {
    const existing = await findProtocolClientBySlug(data.slug);
    if (existing) {
        return updateProtocolClientRecord(existing.id, { status: data.status || 'ACTIVE' });
    }
    return createProtocolClientRecord(data);
}
async function findProtocolApiKeyByHash(keyHash) {
    if (hasProtocolDelegates()) {
        return database_1.default.protocolApiKey.findUnique({
            where: { keyHash },
            include: { client: true },
        });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query(`SELECT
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
         LIMIT 1`, keyHash);
    const row = rows[0];
    if (!row)
        return null;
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
async function createProtocolApiKeyRecord(data) {
    if (hasProtocolDelegates()) {
        return database_1.default.protocolApiKey.create({ data });
    }
    await ensureProtocolRuntimeSchema();
    const apiKeyId = id();
    const createdAt = now();
    await exec(`INSERT INTO "ProtocolApiKey" ("id", "clientId", "name", "keyHash", "keyPrefix", "status", "expiresAt", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, apiKeyId, data.clientId, data.name, data.keyHash, data.keyPrefix, data.status || 'ACTIVE', data.expiresAt || null, createdAt, createdAt);
    const rows = await query('SELECT * FROM "ProtocolApiKey" WHERE "id" = ? LIMIT 1', apiKeyId);
    return normalizeProtocolApiKey(rows[0]);
}
async function revokeProtocolApiKeyRecord(apiKeyId) {
    if (hasProtocolDelegates()) {
        return database_1.default.protocolApiKey.update({
            where: { id: apiKeyId },
            data: { status: 'REVOKED', revokedAt: new Date() },
        });
    }
    await ensureProtocolRuntimeSchema();
    await exec(`UPDATE "ProtocolApiKey" SET "status" = 'REVOKED', "revokedAt" = ?, "updatedAt" = ? WHERE "id" = ?`, now(), now(), apiKeyId);
    const rows = await query('SELECT * FROM "ProtocolApiKey" WHERE "id" = ? LIMIT 1', apiKeyId);
    return normalizeProtocolApiKey(rows[0]);
}
async function touchProtocolApiKey(apiKeyId) {
    if (hasProtocolDelegates()) {
        await database_1.default.protocolApiKey.update({
            where: { id: apiKeyId },
            data: { lastUsedAt: new Date() },
        });
        return;
    }
    await ensureProtocolRuntimeSchema();
    await exec('UPDATE "ProtocolApiKey" SET "lastUsedAt" = ?, "updatedAt" = ? WHERE "id" = ?', now(), now(), apiKeyId);
}
async function countApiUsageLogs(clientId, since) {
    if (hasProtocolDelegates()) {
        return database_1.default.apiUsageLog.count({
            where: { clientId, createdAt: { gte: since } },
        });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query('SELECT COUNT(*) AS count FROM "ApiUsageLog" WHERE "clientId" = ? AND "createdAt" >= ?', clientId, since);
    return Number(rows[0]?.count || 0);
}
async function findApiUsageLog(clientId, requestId) {
    if (hasProtocolDelegates()) {
        return database_1.default.apiUsageLog.findUnique({
            where: { clientId_requestId: { clientId, requestId } },
        });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query('SELECT * FROM "ApiUsageLog" WHERE "clientId" = ? AND "requestId" = ? LIMIT 1', clientId, requestId);
    return rows[0] || null;
}
async function createApiUsageLog(data) {
    if (hasProtocolDelegates()) {
        await database_1.default.apiUsageLog.create({ data });
        return;
    }
    await ensureProtocolRuntimeSchema();
    await exec(`INSERT INTO "ApiUsageLog" ("id", "clientId", "apiKeyId", "requestId", "method", "path", "statusCode", "errorCode", "ip", "userAgent", "requestHash", "responseTimeMs", "createdAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id(), data.clientId, data.apiKeyId || null, data.requestId, data.method, data.path, data.statusCode, data.errorCode || null, data.ip || null, data.userAgent || null, data.requestHash || null, data.responseTimeMs || null, now());
}
async function listApiUsageLogs(clientId, limit) {
    if (hasProtocolDelegates()) {
        return database_1.default.apiUsageLog.findMany({
            where: { clientId },
            orderBy: { createdAt: 'desc' },
            take: limit,
        });
    }
    await ensureProtocolRuntimeSchema();
    return query('SELECT * FROM "ApiUsageLog" WHERE "clientId" = ? ORDER BY "createdAt" DESC LIMIT ?', clientId, limit);
}
async function createWebhookDeliveryRecord(data) {
    if (hasProtocolDelegates()) {
        return database_1.default.webhookDelivery.create({ data });
    }
    await ensureProtocolRuntimeSchema();
    const deliveryId = id();
    const createdAt = now();
    await exec(`INSERT INTO "WebhookDelivery" ("id", "clientId", "orderId", "event", "callbackUrl", "payloadHash", "status", "attempts", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, deliveryId, data.clientId || null, data.orderId || null, data.event, data.callbackUrl, data.payloadHash, data.status || 'PENDING', data.attempts || 0, createdAt, createdAt);
    const rows = await query('SELECT * FROM "WebhookDelivery" WHERE "id" = ? LIMIT 1', deliveryId);
    return rows[0];
}
async function updateWebhookDeliveryRecord(deliveryId, data) {
    if (hasProtocolDelegates()) {
        await database_1.default.webhookDelivery.update({ where: { id: deliveryId }, data });
        return;
    }
    await ensureProtocolRuntimeSchema();
    const entries = Object.entries(data).filter(([, value]) => value !== undefined);
    if (entries.length === 0)
        return;
    const setSql = entries.map(([key]) => `"${key}" = ?`).concat('"updatedAt" = ?').join(', ');
    await exec(`UPDATE "WebhookDelivery" SET ${setSql} WHERE "id" = ?`, ...entries.map(([, value]) => value), now(), deliveryId);
}
async function attachRuntimeOrderFields(orders) {
    if (hasProtocolDelegates())
        return orders;
    await ensureProtocolRuntimeSchema();
    const ids = orders.map((order) => order.id).filter((value) => Boolean(value));
    if (ids.length === 0)
        return orders;
    const placeholders = ids.map(() => '?').join(', ');
    const rows = await query(`SELECT "id", "protocolClientId", "referencePrice", "suggestedPrice", "referenceSource" FROM "Order" WHERE "id" IN (${placeholders})`, ...ids);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return orders.map((order) => ({ ...order, ...(order.id ? byId.get(order.id) : null) }));
}
async function findExistingRuntimeOrder(client, externalOrderId, feedType) {
    if (hasProtocolDelegates()) {
        return database_1.default.order.findFirst({
            where: {
                externalOrderId,
                feedType,
                OR: [
                    { protocolClientId: client.id },
                    { sourceProtocol: client.name },
                ],
            },
        });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query(`SELECT * FROM "Order"
         WHERE "externalOrderId" = ? AND "feedType" = ? AND ("protocolClientId" = ? OR "sourceProtocol" = ?)
         ORDER BY "createdAt" DESC LIMIT 1`, externalOrderId, feedType, client.id, client.name);
    return normalizeRuntimeOrder(rows[0]);
}
async function createRuntimeOrder(data) {
    if (hasProtocolDelegates()) {
        return database_1.default.order.create({ data: data });
    }
    await ensureProtocolRuntimeSchema();
    const orderId = id();
    const createdAt = now();
    await exec(`INSERT INTO "Order" (
            "id", "symbol", "market", "country", "exchange", "feedType",
            "notionalAmount", "requiredFeeders", "consensusThreshold", "specialConditions",
            "rewardAmount", "feeAmount", "grabTimeout", "feedTimeout", "expiresAt", "status",
            "ipfsHash", "finalPrice", "settledAt", "txHash",
            "protocolClientId", "sourceProtocol", "externalOrderId", "externalRequestId",
            "referencePrice", "suggestedPrice", "referenceSource", "callbackUrl",
            "createdAt", "updatedAt"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, orderId, data.symbol, data.market, data.country, data.exchange, data.feedType, data.notionalAmount, data.requiredFeeders, data.consensusThreshold, data.specialConditions || '[]', data.rewardAmount, data.feeAmount || 5, data.grabTimeout || 300, data.feedTimeout || 600, data.expiresAt, data.status || 'OPEN', data.ipfsHash || null, data.finalPrice || null, data.settledAt || null, data.txHash || null, data.protocolClientId || null, data.sourceProtocol || null, data.externalOrderId || null, data.externalRequestId || null, data.referencePrice || null, data.suggestedPrice || null, data.referenceSource || null, data.callbackUrl || null, createdAt, createdAt);
    return getRuntimeOrderById(orderId);
}
async function getRuntimeOrderById(orderId) {
    if (hasProtocolDelegates()) {
        return database_1.default.order.findUnique({ where: { id: orderId } });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query('SELECT * FROM "Order" WHERE "id" = ? LIMIT 1', orderId);
    return normalizeRuntimeOrder(rows[0]);
}
async function getClientRuntimeOrder(client, orderId) {
    if (hasProtocolDelegates()) {
        return database_1.default.order.findFirst({
            where: {
                id: orderId,
                OR: [
                    { protocolClientId: client.id },
                    { sourceProtocol: client.name },
                ],
            },
        });
    }
    await ensureProtocolRuntimeSchema();
    const rows = await query(`SELECT * FROM "Order" WHERE "id" = ? AND ("protocolClientId" = ? OR "sourceProtocol" = ?) LIMIT 1`, orderId, client.id, client.name);
    return normalizeRuntimeOrder(rows[0]);
}
async function listClientRuntimeOrders(client, input) {
    if (hasProtocolDelegates()) {
        const where = {
            OR: [
                { protocolClientId: client.id },
                { sourceProtocol: client.name },
            ],
        };
        if (input.status)
            where.status = input.status;
        if (input.since)
            where.createdAt = { gte: new Date(input.since) };
        const [orders, total] = await Promise.all([
            database_1.default.order.findMany({ where, orderBy: { createdAt: 'desc' }, take: input.limit, skip: input.offset }),
            database_1.default.order.count({ where }),
        ]);
        return { orders, total };
    }
    await ensureProtocolRuntimeSchema();
    const filters = ['("protocolClientId" = ? OR "sourceProtocol" = ?)'];
    const params = [client.id, client.name];
    if (input.status) {
        filters.push('"status" = ?');
        params.push(input.status);
    }
    if (input.since) {
        filters.push('"createdAt" >= ?');
        params.push(new Date(input.since));
    }
    const where = filters.join(' AND ');
    const orders = await query(`SELECT * FROM "Order" WHERE ${where} ORDER BY "createdAt" DESC LIMIT ? OFFSET ?`, ...params, input.limit, input.offset);
    const counts = await query(`SELECT COUNT(*) AS count FROM "Order" WHERE ${where}`, ...params);
    return { orders: orders.map(normalizeRuntimeOrder), total: Number(counts[0]?.count || 0) };
}
async function updateRuntimeOrderIpfsHash(orderId, ipfsHash) {
    if (hasProtocolDelegates()) {
        await database_1.default.order.update({ where: { id: orderId }, data: { ipfsHash } });
        return;
    }
    await ensureProtocolRuntimeSchema();
    await exec('UPDATE "Order" SET "ipfsHash" = ?, "updatedAt" = ? WHERE "id" = ?', ipfsHash, now(), orderId);
}
//# sourceMappingURL=protocol-store.service.js.map