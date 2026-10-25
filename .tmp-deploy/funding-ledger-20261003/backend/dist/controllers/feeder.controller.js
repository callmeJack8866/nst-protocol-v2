"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const database_1 = __importDefault(require("../config/database"));
const cache_1 = require("../config/cache");
const router = (0, express_1.Router)();
async function getMergedFeederHistory(feederId, limit, skip = 0) {
    const settledHistory = await database_1.default.feedHistory.findMany({
        where: { feederId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
    });
    const settledOrderIds = new Set(settledHistory.map(item => item.orderId));
    const revealedSubmissions = await database_1.default.priceSubmission.findMany({
        where: {
            feederId,
            revealedPrice: { not: null },
            orderId: { notIn: [...settledOrderIds] }
        },
        orderBy: [
            { revealedAt: 'desc' },
            { createdAt: 'desc' }
        ],
        take: limit,
        include: {
            order: {
                select: {
                    symbol: true,
                    market: true
                }
            }
        }
    });
    const pendingHistory = revealedSubmissions.map(submission => ({
        id: `submission:${submission.id}`,
        feederId: submission.feederId,
        orderId: submission.orderId,
        symbol: submission.order?.symbol || 'UNKNOWN',
        market: submission.order?.market || 'UNKNOWN',
        price: submission.revealedPrice ?? 0,
        deviation: submission.deviation ?? 0,
        reward: submission.rewardEarned ?? 0,
        xpEarned: submission.xpEarned ?? 0,
        createdAt: submission.revealedAt || submission.createdAt,
        pendingSettlement: submission.rewardEarned === null || submission.deviation === null
    }));
    return [...settledHistory, ...pendingHistory]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, limit);
}
/**
 * GET /api/feeders/me
 * 获取当前喂价员详细信息
 */
router.get('/me', async (req, res) => {
    try {
        const address = req.headers['x-wallet-address'];
        if (!address) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        const feeder = await database_1.default.feeder.findUnique({
            where: { address: address.toLowerCase() },
            include: {
                history: {
                    take: 20,
                    orderBy: { createdAt: 'desc' }
                },
                dailyTasks: {
                    where: {
                        date: new Date(new Date().toDateString())
                    }
                }
            }
        });
        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }
        const history = await getMergedFeederHistory(feeder.id, 20);
        res.json({ success: true, feeder: { ...feeder, history }, history });
    }
    catch (error) {
        console.error('Get feeder error:', error);
        res.status(500).json({ error: 'Failed to get feeder' });
    }
});
/**
 * PUT /api/feeders/preferences
 * 更新偏好设置
 */
router.put('/preferences', async (req, res) => {
    try {
        const address = req.headers['x-wallet-address'];
        const { countries, exchanges, assetTypes } = req.body;
        if (!address) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        const feeder = await database_1.default.feeder.update({
            where: { address: address.toLowerCase() },
            data: {
                countries: countries || [],
                exchanges: exchanges || [],
                assetTypes: assetTypes || []
            }
        });
        res.json({ success: true, feeder });
    }
    catch (error) {
        console.error('Update preferences error:', error);
        res.status(500).json({ error: 'Failed to update preferences' });
    }
});
/**
 * GET /api/feeders/history
 * 获取喂价历史
 */
router.get('/history', async (req, res) => {
    try {
        const address = req.headers['x-wallet-address'];
        const { page = 1, limit = 20 } = req.query;
        if (!address) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        const feeder = await database_1.default.feeder.findUnique({
            where: { address: address.toLowerCase() }
        });
        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }
        const skip = (Number(page) - 1) * Number(limit);
        const history = await getMergedFeederHistory(feeder.id, Number(limit), skip);
        const [settledTotal, revealedTotal] = await Promise.all([
            database_1.default.feedHistory.count({ where: { feederId: feeder.id } }),
            database_1.default.priceSubmission.count({
                where: {
                    feederId: feeder.id,
                    revealedPrice: { not: null }
                }
            })
        ]);
        const total = Math.max(settledTotal, revealedTotal);
        res.json({
            success: true,
            history,
            pagination: {
                page: Number(page),
                limit: Number(limit),
                total,
                totalPages: Math.ceil(total / Number(limit))
            }
        });
    }
    catch (error) {
        console.error('Get history error:', error);
        res.status(500).json({ error: 'Failed to get history' });
    }
});
/**
 * GET /api/feeders/leaderboard
 * 获取排行榜
 */
router.get('/leaderboard', async (req, res) => {
    try {
        const { type = 'xp', limit = 50 } = req.query;
        const cacheKey = `${cache_1.CACHE_PREFIX.LEADERBOARD}${type}:${limit}`;
        const leaderboard = await (0, cache_1.cacheOrFetch)(cacheKey, async () => {
            let orderBy = { xp: 'desc' };
            if (type === 'feeds')
                orderBy = { totalFeeds: 'desc' };
            if (type === 'accuracy')
                orderBy = { accuracyRate: 'desc' };
            if (type === 'staking')
                orderBy = { stakedAmount: 'desc' };
            const feeders = await database_1.default.feeder.findMany({
                where: { isBanned: false },
                orderBy,
                take: Number(limit),
                select: {
                    id: true,
                    address: true,
                    nickname: true,
                    rank: true,
                    xp: true,
                    totalFeeds: true,
                    accuracyRate: true,
                    stakedAmount: true
                }
            });
            return feeders.map((feeder, index) => ({
                ...feeder,
                position: index + 1
            }));
        }, cache_1.CACHE_TTL.LONG); // 30分钟缓存
        res.json({ success: true, leaderboard });
    }
    catch (error) {
        console.error('Get leaderboard error:', error);
        res.status(500).json({ error: 'Failed to get leaderboard' });
    }
});
/**
 * GET /api/feeders/daily-tasks
 * 获取每日任务进度
 */
router.get('/daily-tasks', async (req, res) => {
    try {
        const address = req.headers['x-wallet-address'];
        if (!address) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        const feeder = await database_1.default.feeder.findUnique({
            where: { address: address.toLowerCase() }
        });
        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }
        const today = new Date(new Date().toDateString());
        let dailyTask = await database_1.default.dailyTask.findUnique({
            where: {
                feederId_date: { feederId: feeder.id, date: today }
            }
        });
        // 如果今天没有记录，创建一个
        if (!dailyTask) {
            dailyTask = await database_1.default.dailyTask.create({
                data: {
                    feederId: feeder.id,
                    date: today
                }
            });
        }
        res.json({ success: true, dailyTask });
    }
    catch (error) {
        console.error('Get daily tasks error:', error);
        res.status(500).json({ error: 'Failed to get daily tasks' });
    }
});
exports.default = router;
//# sourceMappingURL=feeder.controller.js.map