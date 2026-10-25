"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const database_1 = __importDefault(require("../config/database"));
const index_1 = require("../index");
const ipfs_service_1 = require("../services/ipfs.service");
const protocol_auth_service_1 = require("../services/protocol-auth.service");
const nst_callback_service_1 = require("../services/nst-callback.service");
const protocol_store_service_1 = require("../services/protocol-store.service");
const router = (0, express_1.Router)();
// 管理员地址白名单（可从环境变量或数据库配置）
const ADMIN_ADDRESSES = (process.env.ADMIN_ADDRESSES || '').toLowerCase().split(',').filter(Boolean);
/**
 * 管理员验证中间件
 */
function adminAuth(req, res, next) {
    const address = req.headers['x-wallet-address'];
    if (!address) {
        return res.status(401).json({ error: 'Not authenticated' });
    }
    // 开发模式下允许所有请求
    if (process.env.NODE_ENV === 'development') {
        return next();
    }
    if (!ADMIN_ADDRESSES.includes(address.toLowerCase())) {
        return res.status(403).json({ error: 'Admin access required' });
    }
    next();
}
/**
 * GET /api/admin/stats
 * 获取系统统计数据
 */
router.get('/stats', adminAuth, async (req, res) => {
    try {
        const [totalFeeders, totalOrders, openOrders, settledOrders, totalArbitrations, pendingArbitrations] = await Promise.all([
            database_1.default.feeder.count(),
            database_1.default.order.count(),
            database_1.default.order.count({ where: { status: 'OPEN' } }),
            database_1.default.order.count({ where: { status: 'SETTLED' } }),
            database_1.default.arbitrationCase.count(),
            database_1.default.arbitrationCase.count({ where: { status: { in: ['PENDING', 'VOTING'] } } })
        ]);
        // 按等级统计喂价员
        const feedersByRank = await database_1.default.feeder.groupBy({
            by: ['rank'],
            _count: { id: true }
        });
        // 按市场统计订单
        const ordersByMarket = await database_1.default.order.groupBy({
            by: ['market'],
            _count: { id: true },
            _sum: { notionalAmount: true }
        });
        // 今日统计
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayOrders = await database_1.default.order.count({
            where: { createdAt: { gte: today } }
        });
        const todaySettled = await database_1.default.order.count({
            where: { settledAt: { gte: today } }
        });
        res.json({
            success: true,
            stats: {
                feeders: {
                    total: totalFeeders,
                    byRank: feedersByRank.reduce((acc, item) => {
                        acc[item.rank] = item._count.id;
                        return acc;
                    }, {})
                },
                orders: {
                    total: totalOrders,
                    open: openOrders,
                    settled: settledOrders,
                    todayCreated: todayOrders,
                    todaySettled: todaySettled,
                    byMarket: ordersByMarket.map(item => ({
                        market: item.market,
                        count: item._count.id,
                        totalNotional: item._sum.notionalAmount || 0
                    }))
                },
                arbitrations: {
                    total: totalArbitrations,
                    pending: pendingArbitrations
                }
            }
        });
    }
    catch (error) {
        console.error('Get stats error:', error);
        res.status(500).json({ error: 'Failed to get stats' });
    }
});
/**
 * POST /api/admin/orders
 * 创建喂价订单（管理员/NST协议调用）
 */
router.post('/orders', adminAuth, async (req, res) => {
    try {
        const { symbol, market, country, exchange, feedType, notionalAmount, specialConditions, rewardAmount, feeAmount, grabTimeout, feedTimeout, sourceProtocol, callbackUrl } = req.body;
        // 验证必填字段
        if (!symbol || !market || !country || !exchange || !feedType || !notionalAmount) {
            return res.status(400).json({ error: 'Missing required fields' });
        }
        // 根据名义本金确定所需喂价员数量和共识门槛
        const { requiredFeeders, consensusThreshold } = calculateConsensusConfig(notionalAmount);
        // 计算过期时间
        const expiresAt = new Date();
        expiresAt.setSeconds(expiresAt.getSeconds() + (grabTimeout || 300));
        // 创建订单
        const order = await database_1.default.order.create({
            data: {
                symbol,
                market,
                country,
                exchange,
                feedType: feedType || 'SETTLEMENT',
                notionalAmount: parseFloat(notionalAmount),
                requiredFeeders,
                consensusThreshold,
                specialConditions: specialConditions || [],
                rewardAmount: rewardAmount || calculateReward(notionalAmount, feedType),
                feeAmount: feeAmount || ({ 'INITIAL': 5, 'DYNAMIC': 5, 'SETTLEMENT': 10, 'FINAL': 10, 'ARBITRATION': 20 }[feedType] || 5),
                grabTimeout: grabTimeout || 300,
                feedTimeout: feedTimeout || 600,
                expiresAt,
                sourceProtocol: sourceProtocol || null,
                callbackUrl: callbackUrl || null,
                status: 'OPEN'
            }
        });
        // 上传到 IPFS
        try {
            const ipfsHash = await (0, ipfs_service_1.uploadOrderToIPFS)({
                id: order.id,
                symbol: order.symbol,
                market: order.market,
                feedType: order.feedType,
                notionalAmount: order.notionalAmount,
                specialConditions: specialConditions || [],
                createdAt: order.createdAt
            });
            await database_1.default.order.update({
                where: { id: order.id },
                data: { ipfsHash }
            });
        }
        catch (ipfsError) {
            console.warn('IPFS upload failed:', ipfsError);
        }
        // 广播新订单
        index_1.io.emit('order:new', order);
        index_1.io.to(`market:${market}`).emit('order:new', order);
        res.json({ success: true, order });
    }
    catch (error) {
        console.error('Create order error:', error);
        res.status(500).json({ error: 'Failed to create order' });
    }
});
/**
 * POST /api/admin/orders/batch
 * 批量创建订单
 */
router.post('/orders/batch', adminAuth, async (req, res) => {
    try {
        const { orders } = req.body;
        if (!Array.isArray(orders) || orders.length === 0) {
            return res.status(400).json({ error: 'Orders array required' });
        }
        if (orders.length > 100) {
            return res.status(400).json({ error: 'Maximum 100 orders per batch' });
        }
        const createdOrders = [];
        for (const orderData of orders) {
            const { requiredFeeders, consensusThreshold } = calculateConsensusConfig(orderData.notionalAmount);
            const expiresAt = new Date();
            expiresAt.setSeconds(expiresAt.getSeconds() + (orderData.grabTimeout || 300));
            const order = await database_1.default.order.create({
                data: {
                    symbol: orderData.symbol,
                    market: orderData.market,
                    country: orderData.country,
                    exchange: orderData.exchange,
                    feedType: orderData.feedType || 'SETTLEMENT',
                    notionalAmount: parseFloat(orderData.notionalAmount),
                    requiredFeeders,
                    consensusThreshold,
                    specialConditions: orderData.specialConditions || [],
                    rewardAmount: orderData.rewardAmount || calculateReward(orderData.notionalAmount, orderData.feedType),
                    feeAmount: orderData.feeAmount || 5,
                    grabTimeout: orderData.grabTimeout || 300,
                    feedTimeout: orderData.feedTimeout || 600,
                    expiresAt,
                    sourceProtocol: orderData.sourceProtocol || null,
                    callbackUrl: orderData.callbackUrl || null,
                    status: 'OPEN'
                }
            });
            createdOrders.push(order);
        }
        // 广播批量订单
        index_1.io.emit('orders:batch', { count: createdOrders.length });
        res.json({ success: true, orders: createdOrders, count: createdOrders.length });
    }
    catch (error) {
        console.error('Batch create orders error:', error);
        res.status(500).json({ error: 'Failed to create orders' });
    }
});
/**
 * PUT /api/admin/orders/:id/cancel
 * 取消订单
 */
router.put('/orders/:id/cancel', adminAuth, async (req, res) => {
    try {
        const { id } = req.params;
        const { reason } = req.body;
        const order = await database_1.default.order.findUnique({
            where: { id }
        });
        if (!order) {
            return res.status(404).json({ error: 'Order not found' });
        }
        if (!['OPEN', 'GRABBED'].includes(order.status)) {
            return res.status(400).json({ error: 'Cannot cancel order in current status' });
        }
        const updated = await database_1.default.order.update({
            where: { id },
            data: { status: 'CANCELLED' }
        });
        index_1.io.emit('order:cancelled', { orderId: id, reason });
        res.json({ success: true, order: updated });
    }
    catch (error) {
        console.error('Cancel order error:', error);
        res.status(500).json({ error: 'Failed to cancel order' });
    }
});
/**
 * GET /api/admin/feeders
 * 获取喂价员列表（管理视角）
 */
router.get('/feeders', adminAuth, async (req, res) => {
    try {
        const { rank, isBanned, page = '1', limit = '50' } = req.query;
        const where = {};
        if (rank)
            where.rank = rank;
        if (isBanned === 'true')
            where.isBanned = true;
        if (isBanned === 'false')
            where.isBanned = false;
        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const [feeders, total] = await Promise.all([
            database_1.default.feeder.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                skip: (pageNum - 1) * limitNum,
                take: limitNum,
                include: {
                    _count: {
                        select: {
                            submissions: true,
                            stakeRecords: true
                        }
                    }
                }
            }),
            database_1.default.feeder.count({ where })
        ]);
        res.json({
            success: true,
            feeders,
            pagination: {
                page: pageNum,
                limit: limitNum,
                total,
                pages: Math.ceil(total / limitNum)
            }
        });
    }
    catch (error) {
        console.error('Get feeders error:', error);
        res.status(500).json({ error: 'Failed to get feeders' });
    }
});
/**
 * PUT /api/admin/feeders/:id/ban
 * 封禁喂价员
 */
router.put('/feeders/:id/ban', adminAuth, async (req, res) => {
    try {
        const { id } = req.params;
        const { reason, days } = req.body;
        const banUntil = days ? new Date(Date.now() + days * 24 * 60 * 60 * 1000) : null;
        const feeder = await database_1.default.feeder.update({
            where: { id },
            data: {
                isBanned: true,
                banUntil
            }
        });
        res.json({ success: true, feeder, message: `Banned until ${banUntil || 'permanently'}` });
    }
    catch (error) {
        console.error('Ban feeder error:', error);
        res.status(500).json({ error: 'Failed to ban feeder' });
    }
});
/**
 * PUT /api/admin/feeders/:id/unban
 * 解封喂价员
 */
router.put('/feeders/:id/unban', adminAuth, async (req, res) => {
    try {
        const { id } = req.params;
        const feeder = await database_1.default.feeder.update({
            where: { id },
            data: {
                isBanned: false,
                banUntil: null
            }
        });
        res.json({ success: true, feeder });
    }
    catch (error) {
        console.error('Unban feeder error:', error);
        res.status(500).json({ error: 'Failed to unban feeder' });
    }
});
/**
 * POST /api/admin/licenses/mint
 * 铸造 NFT 执照（记录到数据库）
 */
router.post('/licenses/mint', adminAuth, async (req, res) => {
    try {
        const { tokenId, name, tier, maxRank, dailyLimit, feeDiscount, ownerAddress } = req.body;
        if (!tokenId || !tier || !maxRank) {
            return res.status(400).json({ error: 'Missing required fields' });
        }
        const license = await database_1.default.feederLicense.create({
            data: {
                tokenId,
                name: name || `${tier} Feeder License #${tokenId}`,
                tier,
                maxRank,
                dailyLimit: dailyLimit || 100,
                feeDiscount: feeDiscount || 0,
                ownerAddress: ownerAddress?.toLowerCase() || null
            }
        });
        res.json({ success: true, license });
    }
    catch (error) {
        if (error.code === 'P2002') {
            return res.status(400).json({ error: 'License with this token ID already exists' });
        }
        console.error('Mint license error:', error);
        res.status(500).json({ error: 'Failed to mint license' });
    }
});
// ============ 官方协议 Client 管理 ============
function normalizeSlug(value) {
    return value.toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
}
function normalizeHostList(value) {
    if (!value)
        return '[]';
    if (Array.isArray(value))
        return JSON.stringify(value.map(String).filter(Boolean));
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            return JSON.stringify(Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [value]);
        }
        catch {
            return JSON.stringify(value.split(',').map(item => item.trim()).filter(Boolean));
        }
    }
    return '[]';
}
router.get('/protocol-clients', adminAuth, async (_req, res) => {
    try {
        const clients = await (0, protocol_store_service_1.listProtocolClients)();
        res.json({ success: true, clients });
    }
    catch (error) {
        console.error('Get protocol clients error:', error);
        res.status(500).json({ error: 'Failed to get protocol clients' });
    }
});
router.post('/protocol-clients', adminAuth, async (req, res) => {
    try {
        const { name, slug, contactEmail, allowedCallbackHosts, dailyQuota, minuteQuota, allowOverrides, webhookSecret } = req.body;
        if (!name)
            return res.status(400).json({ error: 'name is required' });
        const finalSlug = normalizeSlug(slug || name);
        if (!finalSlug)
            return res.status(400).json({ error: 'valid slug is required' });
        const client = await (0, protocol_store_service_1.createProtocolClientRecord)({
            name,
            slug: finalSlug,
            contactEmail: contactEmail || null,
            allowedCallbackHosts: normalizeHostList(allowedCallbackHosts),
            dailyQuota: Number(dailyQuota) || 1000,
            minuteQuota: Number(minuteQuota) || 60,
            allowOverrides: Boolean(allowOverrides),
            webhookSecret: webhookSecret || null,
            status: 'ACTIVE',
        });
        res.status(201).json({ success: true, client });
    }
    catch (error) {
        if (error?.code === 'P2002' || String(error?.message || '').includes('UNIQUE')) {
            return res.status(409).json({ error: 'Protocol client slug already exists' });
        }
        console.error('Create protocol client error:', error);
        res.status(500).json({ error: 'Failed to create protocol client' });
    }
});
router.patch('/protocol-clients/:id', adminAuth, async (req, res) => {
    try {
        const { id } = req.params;
        const { name, status, contactEmail, allowedCallbackHosts, dailyQuota, minuteQuota, allowOverrides, webhookSecret } = req.body;
        const data = {};
        if (name !== undefined)
            data.name = name;
        if (status !== undefined)
            data.status = status;
        if (contactEmail !== undefined)
            data.contactEmail = contactEmail || null;
        if (allowedCallbackHosts !== undefined)
            data.allowedCallbackHosts = normalizeHostList(allowedCallbackHosts);
        if (dailyQuota !== undefined)
            data.dailyQuota = Number(dailyQuota);
        if (minuteQuota !== undefined)
            data.minuteQuota = Number(minuteQuota);
        if (allowOverrides !== undefined)
            data.allowOverrides = Boolean(allowOverrides);
        if (webhookSecret !== undefined)
            data.webhookSecret = webhookSecret || null;
        const client = await (0, protocol_store_service_1.updateProtocolClientRecord)(id, data);
        res.json({ success: true, client });
    }
    catch (error) {
        console.error('Update protocol client error:', error);
        res.status(500).json({ error: 'Failed to update protocol client' });
    }
});
router.post('/protocol-clients/:id/api-keys', adminAuth, async (req, res) => {
    try {
        const { id } = req.params;
        const { name, expiresAt } = req.body;
        const client = await (0, protocol_store_service_1.findProtocolClientById)(id);
        if (!client)
            return res.status(404).json({ error: 'Protocol client not found' });
        const key = (0, protocol_auth_service_1.generateApiKey)(client.slug);
        const apiKey = await (0, protocol_store_service_1.createProtocolApiKeyRecord)({
            clientId: id,
            name: name || 'Default API key',
            keyHash: key.keyHash,
            keyPrefix: key.keyPrefix,
            expiresAt: expiresAt ? new Date(expiresAt) : null,
            status: 'ACTIVE',
        });
        res.status(201).json({
            success: true,
            apiKey: {
                id: apiKey.id,
                name: apiKey.name,
                keyPrefix: apiKey.keyPrefix,
                status: apiKey.status,
                expiresAt: apiKey.expiresAt,
                createdAt: apiKey.createdAt,
            },
            secret: key.apiKey,
            warning: 'Store this API key now. It will not be shown again.',
        });
    }
    catch (error) {
        console.error('Create protocol API key error:', error);
        res.status(500).json({ error: 'Failed to create protocol API key' });
    }
});
router.put('/protocol-api-keys/:id/revoke', adminAuth, async (req, res) => {
    try {
        const key = await (0, protocol_store_service_1.revokeProtocolApiKeyRecord)(req.params.id);
        res.json({ success: true, apiKey: key });
    }
    catch (error) {
        console.error('Revoke protocol API key error:', error);
        res.status(500).json({ error: 'Failed to revoke protocol API key' });
    }
});
router.get('/protocol-clients/:id/usage', adminAuth, async (req, res) => {
    try {
        const { id } = req.params;
        const limit = Math.min(Number(req.query.limit) || 100, 500);
        const logs = await (0, protocol_store_service_1.listApiUsageLogs)(id, limit);
        res.json({ success: true, logs });
    }
    catch (error) {
        console.error('Get protocol usage error:', error);
        res.status(500).json({ error: 'Failed to get protocol usage' });
    }
});
router.post('/protocol-clients/:id/test-webhook', adminAuth, async (req, res) => {
    try {
        const { id } = req.params;
        const { callbackUrl } = req.body;
        if (!callbackUrl)
            return res.status(400).json({ error: 'callbackUrl is required' });
        const client = await (0, protocol_store_service_1.findProtocolClientById)(id);
        if (!client)
            return res.status(404).json({ error: 'Protocol client not found' });
        const result = await (0, nst_callback_service_1.sendProtocolWebhook)({
            protocolClientId: client.id,
            callbackUrl,
        }, 'feed_request.test', {
            clientId: client.id,
            clientName: client.name,
            message: 'FeedEngine webhook test',
        });
        res.json({ success: true, result });
    }
    catch (error) {
        console.error('Test protocol webhook error:', error);
        res.status(500).json({ error: 'Failed to test webhook' });
    }
});
/**
 * 根据名义本金计算共识配置
 */
function calculateConsensusConfig(notionalAmount) {
    if (notionalAmount >= 5000000) {
        // >500万U — 方案 §6.4
        return { requiredFeeders: 10, consensusThreshold: '7/10' };
    }
    else if (notionalAmount >= 1000000) {
        // 100万-500万U
        return { requiredFeeders: 7, consensusThreshold: '5/7' };
    }
    else if (notionalAmount >= 100000) {
        // 10万-100万U
        return { requiredFeeders: 5, consensusThreshold: '3/5' };
    }
    else {
        // <10万U
        return { requiredFeeders: 3, consensusThreshold: '2/3' };
    }
}
/**
 * 喂价类型奖励倍数 — 方案 §6.4
 */
const FEED_TYPE_REWARD_MULTIPLIER = {
    'INITIAL': 1,
    'DYNAMIC': 1.5, // 方案 §6.2: 动态喂价 1.5x
    'SETTLEMENT': 2,
    'FINAL': 2,
    'ARBITRATION': 3,
};
/**
 * 根据名义本金和喂价类型计算奖励
 */
function calculateReward(notionalAmount, feedType) {
    // 基础奖励 + 按本金比例
    const baseReward = 10; // 10 FEED
    const bonusRate = 0.0001; // 0.01% 的名义本金
    const multiplier = FEED_TYPE_REWARD_MULTIPLIER[feedType || 'INITIAL'] || 1;
    return (baseReward + notionalAmount * bonusRate) * multiplier;
}
// ============ 无法喂价审核与重分配 ============
/**
 * GET /api/admin/unable-to-feed
 * 获取待审核的 "无法喂价" 报告列表
 */
router.get('/unable-to-feed', adminAuth, async (req, res) => {
    try {
        const { status = 'pending' } = req.query;
        // 查找所有标记为 UNABLE 的提交
        const reports = await database_1.default.priceSubmission.findMany({
            where: {
                priceHash: { startsWith: 'UNABLE:' }
            },
            include: {
                order: { select: { id: true, symbol: true, market: true, status: true, requiredFeeders: true } },
                feeder: { select: { id: true, nickname: true, address: true, rank: true } }
            },
            orderBy: { committedAt: 'desc' }
        });
        const formatted = reports.map(r => ({
            submissionId: r.id,
            orderId: r.orderId,
            feederId: r.feederId,
            feederName: r.feeder.nickname,
            feederAddress: r.feeder.address,
            reason: r.priceHash?.replace('UNABLE:', '') || '',
            evidence: r.screenshot,
            reportedAt: r.committedAt,
            orderSymbol: r.order.symbol,
            orderMarket: r.order.market,
            orderStatus: r.order.status,
            // 如果 revealedPrice === -1，标记已审核通过
            reviewed: r.revealedPrice === -1 ? 'APPROVED' : (r.revealedPrice === -2 ? 'REJECTED' : 'PENDING')
        }));
        // 筛选状态
        const filtered = status === 'all' ? formatted : formatted.filter(r => r.reviewed === status.toString().toUpperCase());
        res.json({ success: true, reports: filtered, total: filtered.length });
    }
    catch (error) {
        console.error('Get unable-to-feed reports error:', error);
        res.status(500).json({ error: 'Failed to get reports' });
    }
});
/**
 * PUT /api/admin/unable-to-feed/:submissionId/review
 * 管理员审核 "无法喂价" 报告
 *
 * @body decision: 'approve' | 'reject'
 * @body note: string (可选审核备注)
 *
 * approve: 移除该喂价员的提交，自动补充新喂价员
 * reject:  标记为拒绝，该喂价员需继续喂价（可能触发惩罚）
 */
router.put('/unable-to-feed/:submissionId/review', adminAuth, async (req, res) => {
    try {
        const { submissionId } = req.params;
        const { decision, note } = req.body;
        if (!decision || !['approve', 'reject'].includes(decision)) {
            return res.status(400).json({ error: 'decision must be "approve" or "reject"' });
        }
        const submission = await database_1.default.priceSubmission.findUnique({
            where: { id: submissionId },
            include: { order: true, feeder: true }
        });
        if (!submission) {
            return res.status(404).json({ error: 'Submission not found' });
        }
        if (!submission.priceHash?.startsWith('UNABLE:')) {
            return res.status(400).json({ error: 'This submission is not an unable-to-feed report' });
        }
        if (decision === 'approve') {
            // ============================
            // 审核通过：释放该喂价员 + 自动重分配
            // ============================
            // 1. 标记审核通过 (用 revealedPrice = -1 标记)
            await database_1.default.priceSubmission.update({
                where: { id: submissionId },
                data: {
                    revealedPrice: -1,
                    salt: `REVIEWED:${note || 'approved'}`
                }
            });
            // 2. 删除该提交记录（释放名额）
            await database_1.default.priceSubmission.delete({
                where: { id: submissionId }
            });
            // 3. 尝试自动补充喂价员
            const order = submission.order;
            const result = await tryReassignFeeder(order.id, submission.feederId);
            // 4. 通知
            index_1.io.emit('admin:unable-to-feed-reviewed', {
                submissionId,
                orderId: order.id,
                decision: 'approved',
                reassigned: result.success,
                newFeederId: result.newFeederId
            });
            res.json({
                success: true,
                decision: 'approved',
                reassignment: result,
                message: result.success
                    ? `已审核通过，新喂价员 ${result.newFeederName} 已自动分配`
                    : `已审核通过，但暂无合格替补喂价员。订单当前 ${result.currentCount}/${order.requiredFeeders}`
            });
        }
        else {
            // ============================
            // 审核拒绝：保留提交记录，给予警告
            // ============================
            // 标记为已拒绝 (用 revealedPrice = -2 标记)
            await database_1.default.priceSubmission.update({
                where: { id: submissionId },
                data: {
                    revealedPrice: -2,
                    salt: `REJECTED:${note || 'no valid reason'}`
                }
            });
            // 通知喂价员
            index_1.io.emit('admin:unable-to-feed-reviewed', {
                submissionId,
                orderId: submission.orderId,
                decision: 'rejected',
                note
            });
            res.json({
                success: true,
                decision: 'rejected',
                message: '已拒绝。喂价员需继续喂价或将面临惩罚。'
            });
        }
    }
    catch (error) {
        console.error('Review unable-to-feed error:', error);
        res.status(500).json({ error: 'Failed to review report' });
    }
});
/**
 * 尝试为订单自动补充喂价员
 *
 * @param orderId 订单 ID
 * @param excludeFeederId 排除的喂价员 ID (刚被释放的)
 * @returns 重分配结果
 */
async function tryReassignFeeder(orderId, excludeFeederId) {
    const order = await database_1.default.order.findUnique({
        where: { id: orderId },
        include: { submissions: true }
    });
    if (!order || order.status === 'SETTLED' || order.status === 'CANCELLED') {
        return { success: false, currentCount: 0 };
    }
    const currentCount = order.submissions.length;
    const existingFeederIds = order.submissions.map(s => s.feederId);
    // 查找合格的替补喂价员
    const candidates = await database_1.default.feeder.findMany({
        where: {
            id: { notIn: [...existingFeederIds, excludeFeederId] },
            isBanned: false,
            // 质押足够（F 级最低 100）
            stakedAmount: { gte: 100 }
        },
        orderBy: [
            { accuracyRate: 'desc' },
            { totalFeeds: 'desc' }
        ],
        take: 1
    });
    if (candidates.length === 0) {
        // 无合格替补，降低订单所需人数或保持等待
        if (currentCount >= 1 && order.status === 'FEEDING') {
            // 订单已有足够人在喂，不需额外操作
        }
        else {
            // 将订单回退到 GRABBED 或 OPEN 状态
            const newStatus = currentCount > 0 ? 'GRABBED' : 'OPEN';
            await database_1.default.order.update({
                where: { id: orderId },
                data: { status: newStatus }
            });
        }
        return { success: false, currentCount };
    }
    const newFeeder = candidates[0];
    // 创建新提交记录
    await database_1.default.priceSubmission.create({
        data: {
            orderId,
            feederId: newFeeder.id
        }
    });
    // 通知新喂价员
    index_1.io.emit('feeder:assigned', {
        feederId: newFeeder.id,
        orderId,
        symbol: order.symbol,
        market: order.market
    });
    return {
        success: true,
        newFeederId: newFeeder.id,
        newFeederName: newFeeder.nickname || newFeeder.address,
        currentCount: currentCount + 1
    };
}
exports.default = router;
//# sourceMappingURL=admin.controller.js.map