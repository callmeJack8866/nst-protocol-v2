"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const ethers_1 = require("ethers");
const database_1 = __importDefault(require("../config/database"));
const consensus_service_1 = require("../services/consensus.service");
const penalty_service_1 = require("../services/penalty.service");
const rate_limiter_1 = require("../config/rate-limiter");
const index_1 = require("../index");
const nst_callback_service_1 = require("../services/nst-callback.service");
const protocol_store_service_1 = require("../services/protocol-store.service");
const blockchain_service_1 = require("../services/blockchain.service");
const auth_middleware_1 = require("../middlewares/auth.middleware");
const qualification_service_1 = require("../services/qualification.service");
const order_expiry_service_1 = require("../services/order-expiry.service");
const order_assignment_service_1 = require("../services/order-assignment.service");
const source_participant_service_1 = require("../services/source-participant.service");
const router = (0, express_1.Router)();
const FEED_EIP712_DOMAIN = { name: 'FeedEngine', version: '1' };
const COMMIT_TYPED_DATA = {
    CommitPrice: [
        { name: 'orderId', type: 'bytes32' },
        { name: 'feeder', type: 'address' },
        { name: 'priceHash', type: 'bytes32' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
    ],
};
const REVEAL_TYPED_DATA = {
    RevealPrice: [
        { name: 'orderId', type: 'bytes32' },
        { name: 'feeder', type: 'address' },
        { name: 'price', type: 'uint256' },
        { name: 'salt', type: 'string' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
    ],
};
function allowOffchainFeed() {
    return process.env.ALLOW_OFFCHAIN_FEED === 'true';
}
async function verifyCommitRelayProof(params) {
    const { proof } = params;
    if (!proof?.signature || proof.nonce === undefined || proof.deadline === undefined) {
        throw new Error('Missing commit signature proof');
    }
    const ctx = await (0, blockchain_service_1.getFeedConsensusChainContext)();
    const recovered = ethers_1.ethers.verifyTypedData({ ...FEED_EIP712_DOMAIN, chainId: ctx.chainId, verifyingContract: ctx.verifyingContract }, COMMIT_TYPED_DATA, {
        orderId: ethers_1.ethers.id(params.orderId),
        feeder: params.feeder,
        priceHash: params.priceHash,
        nonce: proof.nonce.toString(),
        deadline: proof.deadline.toString(),
    }, proof.signature);
    if (recovered.toLowerCase() !== params.feeder.toLowerCase()) {
        throw new Error('Invalid commit signature');
    }
}
async function verifyRevealRelayProof(params) {
    const { proof } = params;
    if (!proof?.signature || proof.nonce === undefined || proof.deadline === undefined) {
        throw new Error('Missing reveal signature proof');
    }
    const ctx = await (0, blockchain_service_1.getFeedConsensusChainContext)();
    const recovered = ethers_1.ethers.verifyTypedData({ ...FEED_EIP712_DOMAIN, chainId: ctx.chainId, verifyingContract: ctx.verifyingContract }, REVEAL_TYPED_DATA, {
        orderId: ethers_1.ethers.id(params.orderId),
        feeder: params.feeder,
        price: ethers_1.ethers.parseUnits(params.price.toString(), 18).toString(),
        salt: params.salt,
        nonce: proof.nonce.toString(),
        deadline: proof.deadline.toString(),
    }, proof.signature);
    if (recovered.toLowerCase() !== params.feeder.toLowerCase()) {
        throw new Error('Invalid reveal signature');
    }
}
/**
 * 动态超时配置 — 方案 §6.5
 * 不同订单类型有不同的抢单和喂价超时时间
 * @param grabTimeoutMin 抢单窗口（分钟）
 * @param feedTimeoutMin 喂价截止（分钟）
 */
const FEED_TYPE_TIMEOUTS = {
    'INITIAL': { grabTimeoutMin: 5, feedTimeoutMin: 10 }, // 初始喂价
    'DYNAMIC': { grabTimeoutMin: 2, feedTimeoutMin: 5 }, // 动态喂价
    'SETTLEMENT': { grabTimeoutMin: 3, feedTimeoutMin: 8 }, // 结算喂价
    'ARBITRATION': { grabTimeoutMin: 10, feedTimeoutMin: 30 }, // 仲裁喂价
};
/**
 * 根据 feedType 计算订单过期时间
 * @param feedType 喂价类型
 * @returns 过期时间 Date
 */
function calculateExpiresAt(feedType) {
    const config = FEED_TYPE_TIMEOUTS[feedType] || FEED_TYPE_TIMEOUTS['INITIAL'];
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + config.feedTimeoutMin);
    return expiresAt;
}
function computeCommitHash(price, salt) {
    const normalizedPrice = ethers_1.ethers.parseUnits(price.toString(), 18);
    return ethers_1.ethers.solidityPackedKeccak256(['uint256', 'string'], [normalizedPrice, salt]);
}
const REFERENCE_PRICE_MAP = {
    '600519.SH': 1750,
    'BTC/USDT': 68000,
    'AAPL': 195,
    'NVDA': 125,
    'TSLA': 185,
    'ETH/USDT': 2450,
    'GOLD': 2150,
};
function normalizePrice(value) {
    if (value === null || value === undefined || value === '')
        return null;
    const parsed = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
function resolveOrderPrices(order) {
    const referencePrice = normalizePrice(order.referencePrice) ??
        normalizePrice(order.refPrice) ??
        REFERENCE_PRICE_MAP[order.symbol] ??
        null;
    return {
        referencePrice,
        suggestedPrice: normalizePrice(order.suggestedPrice) ?? referencePrice,
    };
}
/**
 * GET /api/orders
 * 获取订单列表（支持筛选）
 */
router.get('/', async (req, res) => {
    try {
        await (0, order_expiry_service_1.expirePastDueOrders)();
        const releasedAssignments = await (0, order_assignment_service_1.releaseAbandonedAssignments)();
        releasedAssignments.forEach(released => {
            index_1.io.emit('order:update', {
                orderId: released.orderId,
                status: released.status,
                assignmentReleased: true,
            });
        });
        const { status, market, country, exchange, zone, matchProfile } = req.query;
        const address = req.headers['x-wallet-address'];
        // 构建查询条件
        const where = {};
        if (status)
            where.status = status;
        if (market)
            where.market = market;
        if (country)
            where.country = country;
        if (exchange)
            where.exchange = exchange;
        // 按区域筛选（名义本金）
        if (zone === 'beginner') {
            where.notionalAmount = { lt: 100000 };
        }
        else if (zone === 'competitive') {
            where.notionalAmount = { gte: 100000, lt: 1000000 };
        }
        else if (zone === 'master') {
            where.notionalAmount = { gte: 1000000 };
        }
        // Default list behavior should show the market. Profile matching is opt-in
        // so tasks outside the current feeder preferences do not disappear.
        if (matchProfile === 'true' && address) {
            const feeder = await database_1.default.feeder.findUnique({
                where: { address: address.toLowerCase() }
            });
            if (feeder) {
                // Prisma Json 类型已自动反序列化
                const toArray = (val) => Array.isArray(val) ? val : [];
                const countries = toArray(feeder.countries);
                const exchanges = toArray(feeder.exchanges);
                const assetTypes = toArray(feeder.assetTypes);
                if (countries.length > 0) {
                    where.country = { in: countries };
                }
                if (exchanges.length > 0) {
                    where.exchange = { in: exchanges };
                }
                if (assetTypes.length > 0) {
                    where.market = { in: assetTypes };
                }
            }
        }
        const orders = await database_1.default.order.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take: 50,
            include: {
                submissions: {
                    select: {
                        feederId: true,
                        committedAt: true
                    }
                }
            }
        });
        const ordersWithRuntimeFields = await (0, protocol_store_service_1.attachRuntimeOrderFields)(orders);
        // 计算剩余时间
        const now = new Date();
        const ordersWithTime = ordersWithRuntimeFields.map(order => ({
            ...order,
            ...resolveOrderPrices(order),
            timeRemaining: Math.max(0, Math.floor((order.expiresAt.getTime() - now.getTime()) / 1000))
        }));
        res.json({ success: true, orders: ordersWithTime });
    }
    catch (error) {
        console.error('Get orders error:', error);
        res.status(500).json({ error: 'Failed to get orders' });
    }
});
/**
 * GET /api/orders/:id
 * 获取订单详情
 */
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const releasedAssignments = await (0, order_assignment_service_1.releaseAbandonedAssignments)(id);
        releasedAssignments.forEach(released => {
            index_1.io.emit('order:update', {
                orderId: released.orderId,
                status: released.status,
                assignmentReleased: true,
            });
        });
        const order = await database_1.default.order.findUnique({
            where: { id },
            include: {
                submissions: {
                    include: {
                        feeder: {
                            select: { address: true, nickname: true, rank: true }
                        }
                    }
                }
            }
        });
        if (!order) {
            return res.status(404).json({ error: 'Order not found' });
        }
        const effectiveOrder = await (0, order_expiry_service_1.expireOrderIfPastDue)(order);
        const [orderWithRuntimeFields] = await (0, protocol_store_service_1.attachRuntimeOrderFields)([effectiveOrder]);
        res.json({ success: true, order: { ...orderWithRuntimeFields, ...resolveOrderPrices(orderWithRuntimeFields) } });
    }
    catch (error) {
        console.error('Get order error:', error);
        res.status(500).json({ error: 'Failed to get order' });
    }
});
/**
 * POST /api/orders/:id/grab
 * 抢单
 */
router.post('/:id/grab', auth_middleware_1.requireAuth, rate_limiter_1.grabRateLimit, async (req, res) => {
    try {
        const { id } = req.params;
        const address = req.user.address;
        const releasedAssignments = await (0, order_assignment_service_1.releaseAbandonedAssignments)(id);
        releasedAssignments.forEach(released => {
            index_1.io.emit('order:update', {
                orderId: released.orderId,
                status: released.status,
                assignmentReleased: true,
            });
        });
        // Expiration wins over qualification and idempotent continuation checks.
        const loadedOrder = await database_1.default.order.findUnique({
            where: { id },
            include: { submissions: true }
        });
        if (!loadedOrder) {
            return res.status(404).json({ error: 'Order not found' });
        }
        const order = await (0, order_expiry_service_1.expireOrderIfPastDue)(loadedOrder);
        if (order.status === 'EXPIRED') {
            index_1.io.emit('order:update', { orderId: id, status: 'EXPIRED', timeRemaining: 0 });
            return res.status(410).json((0, order_expiry_service_1.expiredOrderResponse)());
        }
        // 查找喂价员
        const feeder = await database_1.default.feeder.findUnique({
            where: { address: address.toLowerCase() },
            include: {
                stakeRecords: {
                    where: { status: 'ACTIVE' },
                },
            },
        });
        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }
        try {
            await (0, source_participant_service_1.assertIndependentFeeder)(order, feeder.address);
        }
        catch (error) {
            if (error instanceof source_participant_service_1.SourceParticipantNotEligibleError) {
                return res.status(403).json({
                    error: error.message,
                    code: error.code,
                    action: 'SWITCH_TO_INDEPENDENT_FEEDER_WALLET',
                });
            }
            console.error('Source participant verification failed:', error);
            return res.status(503).json({
                error: '暂时无法核验来源订单参与方，请稍后重试',
                code: 'SOURCE_PARTICIPANT_CHECK_UNAVAILABLE',
            });
        }
        // ============================
        // P0 验证：封禁、质押、限额、等级
        // ============================
        // 1. 封禁检查
        const banStatus = await (0, penalty_service_1.checkBanStatus)(feeder.id);
        if (banStatus.banned) {
            return res.status(403).json({
                error: '您已被禁止抢单',
                banUntil: banStatus.banUntil,
                reason: banStatus.reason
            });
        }
        // 2. 真实任务等级由经验进度与有效质押/许可证共同决定。
        const qualification = await (0, qualification_service_1.getFeederQualification)({
            id: feeder.id,
            rank: feeder.rank,
            xp: feeder.xp,
            stakeType: feeder.stakeType,
            stakeRecords: feeder.stakeRecords,
        });
        if (!qualification.eligible || !qualification.effectiveRank) {
            return res.status(403).json({
                error: '质押不足，无法抢单',
                currentStake: qualification.currentStake,
                minRequired: qualification_service_1.STAKE_REQUIREMENTS.F.minStake,
                experienceRank: qualification.experienceRank,
                effectiveRank: null,
                acceptedQualificationPaths: ['FEED', 'USDT', 'NFT_LICENSE'],
            });
        }
        const rankReq = qualification_service_1.STAKE_REQUIREMENTS[qualification.effectiveRank];
        // 3. 每日抢单上限检查
        if (rankReq && rankReq.dailyLimit !== Infinity) {
            const todayStart = new Date(new Date().toDateString());
            const todayGrabs = await database_1.default.priceSubmission.count({
                where: {
                    feederId: feeder.id,
                    createdAt: { gte: todayStart }
                }
            });
            if (todayGrabs >= rankReq.dailyLimit) {
                return res.status(429).json({
                    error: '今日抢单已达上限',
                    currentCount: todayGrabs,
                    dailyLimit: rankReq.dailyLimit,
                    rank: qualification.effectiveRank
                });
            }
        }
        // 4. 分区权限必须使用实际资格等级，而不是仅看经验等级。
        if (!(0, qualification_service_1.canAccessOrderNotional)(qualification.effectiveRank, order.notionalAmount)) {
            return res.status(403).json({
                error: order.notionalAmount >= 1_000_000
                    ? '大师区订单仅限 A/S 级资格'
                    : '竞技区订单需要 D 级或以上资格',
                experienceRank: qualification.experienceRank,
                effectiveRank: qualification.effectiveRank,
                taskAccess: qualification.taskAccess,
            });
        }
        // 已抢过的订单允许幂等进入喂价界面，避免刷新后无法继续填价。
        const existingSubmission = order.submissions.find(s => s.feederId === feeder.id);
        if (existingSubmission) {
            if (['GRABBED', 'FEEDING'].includes(order.status)) {
                return res.json({ success: true, submission: existingSubmission, newStatus: order.status });
            }
            return res.status(400).json({ error: `Order is not available for feeding in status ${order.status}` });
        }
        if (order.status !== 'OPEN' && order.status !== 'GRABBED') {
            return res.status(400).json({ error: 'Order not available for grabbing' });
        }
        // 检查是否已达到所需喂价员数量
        if (order.submissions.length >= order.requiredFeeders) {
            return res.status(400).json({ error: 'Order already fully grabbed' });
        }
        // 创建提交记录
        const submission = await database_1.default.priceSubmission.create({
            data: {
                orderId: id,
                feederId: feeder.id
            }
        });
        // 更新订单状态
        const newStatus = order.submissions.length + 1 >= order.requiredFeeders ? 'FEEDING' : 'GRABBED';
        const updatedOrder = await database_1.default.order.update({
            where: { id },
            data: { status: newStatus }
        });
        // 广播订单更新
        index_1.io.emit('order:grabbed', { orderId: id, feederId: feeder.id, newStatus });
        (0, nst_callback_service_1.sendProtocolWebhook)(updatedOrder, 'feed_request.grabbed', {
            orderId: id,
            feederId: feeder.id,
            status: newStatus
        }).catch(err => console.warn(`Protocol grabbed webhook failed for ${id}:`, err?.message || err));
        res.json({ success: true, submission, newStatus });
    }
    catch (error) {
        console.error('Grab order error:', error);
        res.status(500).json({ error: 'Failed to grab order' });
    }
});
/**
 * POST /api/orders/:id/submit
 * 提交价格哈希 (Commit 阶段)
 */
router.post('/:id/submit', auth_middleware_1.requireAuth, rate_limiter_1.submitRateLimit, async (req, res) => {
    try {
        const { id } = req.params;
        const { priceHash, screenshot, relay } = req.body;
        const address = req.user.address;
        if (!address || !priceHash) {
            return res.status(400).json({ error: 'Missing required fields' });
        }
        const feeder = await database_1.default.feeder.findUnique({
            where: { address: address.toLowerCase() }
        });
        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }
        const [loadedOrder, submissionRecord] = await Promise.all([
            database_1.default.order.findUnique({
                where: { id },
                select: {
                    id: true,
                    status: true,
                    expiresAt: true,
                    symbol: true,
                    notionalAmount: true,
                    requiredFeeders: true,
                }
            }),
            database_1.default.priceSubmission.findUnique({
                where: {
                    orderId_feederId: { orderId: id, feederId: feeder.id }
                }
            })
        ]);
        if (!loadedOrder) {
            return res.status(404).json({ error: 'Order not found' });
        }
        const order = await (0, order_expiry_service_1.expireOrderIfPastDue)(loadedOrder);
        if (order.status === 'EXPIRED') {
            index_1.io.emit('order:update', { orderId: id, status: 'EXPIRED', timeRemaining: 0 });
            return res.status(410).json((0, order_expiry_service_1.expiredOrderResponse)());
        }
        if (['SETTLED', 'DISPUTED', 'CANCELLED'].includes(order.status)) {
            return res.status(400).json({ error: `Order is not available for commit in status ${order.status}` });
        }
        if (!submissionRecord) {
            return res.status(400).json({ error: 'Must grab order before committing price hash' });
        }
        if (submissionRecord.committedAt) {
            return res.status(400).json({ error: 'Price hash already committed for this order' });
        }
        let commitTxHash = null;
        if (relay?.signature) {
            await verifyCommitRelayProof({
                orderId: id,
                feeder: feeder.address,
                priceHash,
                proof: relay,
            });
            commitTxHash = await (0, blockchain_service_1.submitPriceHashForOnChain)({
                orderId: id,
                feeder: feeder.address,
                priceHash,
                nonce: relay.nonce,
                deadline: relay.deadline,
                signature: relay.signature,
                symbol: order.symbol,
                notionalAmount: order.notionalAmount,
                quorum: order.requiredFeeders,
            });
        }
        else if (!allowOffchainFeed()) {
            return res.status(428).json({
                error: 'On-chain commit signature required',
                code: 'FEED_COMMIT_SIGNATURE_REQUIRED',
                action: 'SIGN_COMMIT_TYPED_DATA',
            });
        }
        const submission = await database_1.default.priceSubmission.update({
            where: {
                orderId_feederId: { orderId: id, feederId: feeder.id }
            },
            data: {
                priceHash,
                screenshot,
                commitTxHash,
                committedAt: new Date()
            }
        });
        // 广播提交事件
        index_1.io.emit('order:committed', { orderId: id, feederId: feeder.id, txHash: commitTxHash });
        res.json({ success: true, submission, txHash: commitTxHash });
    }
    catch (error) {
        console.error('Submit price error:', error);
        const message = error instanceof Error ? error.message : '';
        if (message.includes('FeedConsensus relayer not configured')) {
            return res.status(503).json({
                error: 'Feed relayer service is not configured',
                code: 'FEED_RELAYER_NOT_CONFIGURED',
                action: 'CHECK_RELAYER_CONFIGURATION',
            });
        }
        if (message.includes('signature') || message.includes('Signature')) {
            return res.status(400).json({
                error: 'Invalid commit signature',
                code: 'FEED_INVALID_SIGNATURE',
                action: 'SIGN_COMMIT_TYPED_DATA',
            });
        }
        res.status(502).json({ error: 'Failed to submit price on-chain' });
    }
});
/**
 * POST /api/orders/:id/reveal
 * 揭示价格 (Reveal 阶段)
 */
router.post('/:id/reveal', auth_middleware_1.requireAuth, async (req, res) => {
    try {
        const { id } = req.params;
        const { price, salt, relay } = req.body;
        const address = req.user.address;
        if (!address || price === undefined || price === null || !salt) {
            return res.status(400).json({ error: 'Missing required fields' });
        }
        const feeder = await database_1.default.feeder.findUnique({
            where: { address: address.toLowerCase() }
        });
        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }
        // ============================
        // Commit-Reveal 哈希验证
        // ============================
        // 1. 获取 commit 阶段存储的 priceHash
        const existingSubmission = await database_1.default.priceSubmission.findUnique({
            where: {
                orderId_feederId: { orderId: id, feederId: feeder.id }
            }
        });
        if (!existingSubmission) {
            return res.status(404).json({ error: 'No submission found. Must grab order first.' });
        }
        if (!existingSubmission.priceHash) {
            return res.status(400).json({ error: 'No price hash committed. Must submit hash first.' });
        }
        if (existingSubmission.revealedPrice !== null) {
            return res.status(400).json({ error: 'Price already revealed' });
        }
        const loadedOrder = await database_1.default.order.findUnique({
            where: { id },
            include: { submissions: true }
        });
        if (!loadedOrder) {
            return res.status(404).json({ error: 'Order not found' });
        }
        const order = await (0, order_expiry_service_1.expireOrderIfPastDue)(loadedOrder);
        if (order.status === 'EXPIRED') {
            index_1.io.emit('order:update', { orderId: id, status: 'EXPIRED', timeRemaining: 0 });
            return res.status(410).json((0, order_expiry_service_1.expiredOrderResponse)());
        }
        if (['SETTLED', 'DISPUTED', 'CANCELLED'].includes(order.status)) {
            return res.status(400).json({ error: `Order is not available for reveal in status ${order.status}` });
        }
        const computedHash = computeCommitHash(price, salt);
        if (computedHash !== existingSubmission.priceHash) {
            return res.status(400).json({ error: 'Commit hash verification failed' });
        }
        let revealTxHash = null;
        if (relay?.signature) {
            await verifyRevealRelayProof({
                orderId: id,
                feeder: feeder.address,
                price,
                salt,
                proof: relay,
            });
            revealTxHash = await (0, blockchain_service_1.revealPriceForOnChain)({
                orderId: id,
                feeder: feeder.address,
                price,
                salt,
                nonce: relay.nonce,
                deadline: relay.deadline,
                signature: relay.signature,
            });
        }
        else if (!allowOffchainFeed()) {
            return res.status(428).json({
                error: 'On-chain reveal signature required',
                code: 'FEED_REVEAL_SIGNATURE_REQUIRED',
                action: 'SIGN_REVEAL_TYPED_DATA',
            });
        }
        // 3. 哈希验证通过，更新提交记录
        const submission = await database_1.default.priceSubmission.update({
            where: {
                orderId_feederId: { orderId: id, feederId: feeder.id }
            },
            data: {
                revealedPrice: parseFloat(price),
                salt,
                revealTxHash,
                revealedAt: new Date()
            }
        });
        let consensusResult = null;
        const refreshedOrder = await database_1.default.order.findUnique({
            where: { id },
            include: { submissions: true }
        });
        if (refreshedOrder) {
            const allRevealed = refreshedOrder.submissions.every(s => s.revealedPrice !== null);
            if (allRevealed && refreshedOrder.submissions.length >= refreshedOrder.requiredFeeders) {
                // 使用共识服务处理（包含正确算法和成就检测）
                let result;
                try {
                    result = await (0, consensus_service_1.processOrderConsensus)(id);
                }
                catch (error) {
                    if (error instanceof consensus_service_1.ExternalSettlementPendingError) {
                        const pendingSubmission = await database_1.default.priceSubmission.findUnique({
                            where: {
                                orderId_feederId: { orderId: id, feederId: feeder.id }
                            }
                        });
                        return res.status(202).json({
                            success: true,
                            submission: pendingSubmission || submission,
                            consensus: null,
                            settlementPending: true,
                            status: 'CONSENSUS',
                            code: error.code,
                            message: 'Consensus reached. Waiting for the external protocol to confirm settlement.',
                        });
                    }
                    throw error;
                }
                if (result) {
                    consensusResult = result;
                    // 广播共识达成
                    index_1.io.emit('order:consensus', { orderId: id, consensusPrice: result.consensusPrice, status: 'CONSENSUS' });
                    index_1.io.emit('order:settled', { orderId: id, consensusPrice: result.consensusPrice, status: 'SETTLED' });
                }
            }
        }
        const freshSubmission = await database_1.default.priceSubmission.findUnique({
            where: {
                orderId_feederId: { orderId: id, feederId: feeder.id }
            }
        });
        res.json({ success: true, submission: freshSubmission || submission, consensus: consensusResult, txHash: revealTxHash });
    }
    catch (error) {
        console.error('Reveal price error:', error);
        const message = error instanceof Error ? error.message : '';
        if (message.includes('FeedConsensus relayer not configured')) {
            return res.status(503).json({
                error: 'Feed relayer service is not configured',
                code: 'FEED_RELAYER_NOT_CONFIGURED',
                action: 'CHECK_RELAYER_CONFIGURATION',
            });
        }
        if (message.includes('signature') || message.includes('Signature')) {
            return res.status(400).json({
                error: 'Invalid reveal signature',
                code: 'FEED_INVALID_SIGNATURE',
                action: 'SIGN_REVEAL_TYPED_DATA',
            });
        }
        res.status(502).json({ error: 'Failed to reveal price on-chain' });
    }
});
/**
 * "无法喂价" 原因类型
 */
const UNABLE_TO_FEED_REASONS = [
    'SUSPENSION', // 标的停牌
    'NO_DATA', // 数据源无数据
    'INVALID_CODE', // 代码错误/不存在
    'MARKET_CLOSED', // 市场休市
    'OTHER' // 其他
];
/**
 * POST /api/orders/:id/unable-to-feed
 * 喂价员报告无法喂价
 */
router.post('/:id/unable-to-feed', async (req, res) => {
    try {
        const { id } = req.params;
        const { reason, description, evidence } = req.body;
        const address = req.headers['x-wallet-address'];
        if (!address) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        if (!reason || !UNABLE_TO_FEED_REASONS.includes(reason)) {
            return res.status(400).json({
                error: 'Invalid reason',
                validReasons: UNABLE_TO_FEED_REASONS
            });
        }
        const feeder = await database_1.default.feeder.findUnique({
            where: { address: address.toLowerCase() }
        });
        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }
        // 查找该喂价员的提交记录
        const submission = await database_1.default.priceSubmission.findUnique({
            where: {
                orderId_feederId: { orderId: id, feederId: feeder.id }
            }
        });
        if (!submission) {
            return res.status(404).json({ error: 'No submission found for this order' });
        }
        // 更新提交记录，标记为无法喂价
        await database_1.default.priceSubmission.update({
            where: { id: submission.id },
            data: {
                // 使用特殊值标记无法喂价
                priceHash: `UNABLE:${reason}`,
                screenshot: evidence || null,
                committedAt: new Date()
            }
        });
        // 记录无法喂价报告（如果有 UnableFeedReport 模型）
        // 这里假设使用 FeedHistory 记录特殊情况
        await database_1.default.feedHistory.create({
            data: {
                feederId: feeder.id,
                orderId: id,
                symbol: 'N/A',
                market: 'N/A',
                price: 0,
                deviation: 0,
                reward: 0,
                xpEarned: 0
            }
        }).catch(() => {
            // 忽略创建失败
        });
        // 通知系统需要重新分配喂价员
        index_1.io.emit('order:unable-to-feed', {
            orderId: id,
            feederId: feeder.id,
            reason,
            description
        });
        res.json({
            success: true,
            message: 'Unable to feed reported successfully',
            reason,
            status: 'PENDING_REVIEW'
        });
    }
    catch (error) {
        console.error('Unable to feed report error:', error);
        res.status(500).json({ error: 'Failed to report unable to feed' });
    }
});
/**
 * GET /api/orders/:id/observers
 * 观察者模式 — 未抢到的喂价员可以查看订单实时状态 (只读)
 * 方案 §5.2: 增加透明度和学习机会
 */
router.get('/:id/observers', async (req, res) => {
    try {
        const { id } = req.params;
        const address = req.headers['x-wallet-address'];
        const order = await database_1.default.order.findUnique({
            where: { id },
            include: {
                submissions: {
                    select: {
                        feederId: true,
                        priceHash: true,
                        revealedPrice: true,
                        committedAt: true,
                        revealedAt: true,
                        // 不暴露具体价格给观察者（在揭示前）
                    },
                },
                observers: {
                    select: { feederId: true, createdAt: true },
                },
            },
        });
        if (!order) {
            return res.status(404).json({ error: 'Order not found' });
        }
        // 如果有登录的喂价员，记录为观察者
        if (address) {
            const feeder = await database_1.default.feeder.findUnique({
                where: { address: address.toLowerCase() },
            });
            if (feeder) {
                await database_1.default.orderObserver.upsert({
                    where: { orderId_feederId: { orderId: id, feederId: feeder.id } },
                    update: {},
                    create: { orderId: id, feederId: feeder.id },
                }).catch(() => { });
            }
        }
        // 对观察者隐藏尚未揭示的价格
        const safeSubmissions = order.submissions.map(s => ({
            feederId: s.feederId,
            hasCommitted: !!s.priceHash,
            hasRevealed: s.revealedPrice !== null,
            revealedPrice: s.revealedPrice, // reveal 后可见
            committedAt: s.committedAt,
            revealedAt: s.revealedAt,
        }));
        res.json({
            success: true,
            order: {
                id: order.id,
                symbol: order.symbol,
                market: order.market,
                status: order.status,
                feedType: order.feedType,
                requiredFeeders: order.requiredFeeders,
                currentSubmissions: safeSubmissions.length,
                submissions: safeSubmissions,
                observerCount: order.observers.length,
                finalPrice: order.finalPrice,
            },
        });
    }
    catch (error) {
        console.error('Get observers error:', error);
        res.status(500).json({ error: 'Failed to get observer data' });
    }
});
/**
 * POST /api/orders/batch/submit
 * 批量提交价格哈希 (Commit 阶段) — 方案 §6.8
 * 喂价员可一次为多个订单提交报价，最多 10 个
 *
 * @body { submissions: Array<{ orderId: string; priceHash: string }> }
 */
router.post('/batch/submit', rate_limiter_1.submitRateLimit, async (req, res) => {
    try {
        const address = req.headers['x-wallet-address'];
        const { submissions } = req.body;
        if (!address) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        if (!Array.isArray(submissions) || submissions.length === 0) {
            return res.status(400).json({ error: 'Submissions array is required' });
        }
        if (submissions.length > 10) {
            return res.status(400).json({ error: '每次最多批量提交 10 个订单' });
        }
        const feeder = await database_1.default.feeder.findUnique({
            where: { address: address.toLowerCase() }
        });
        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }
        // 逐条处理，返回成功/失败
        const results = await Promise.allSettled(submissions.map(async (sub) => {
            const loadedOrder = await database_1.default.order.findUnique({
                where: { id: sub.orderId }
            });
            if (!loadedOrder)
                throw new Error(`Order ${sub.orderId} not found`);
            const order = await (0, order_expiry_service_1.expireOrderIfPastDue)(loadedOrder);
            if (order.status === 'EXPIRED') {
                throw new Error(`Order ${sub.orderId} already expired`);
            }
            if (!['GRABBED', 'FEEDING'].includes(order.status)) {
                throw new Error(`Order ${sub.orderId} status is ${order.status}, expected GRABBED or FEEDING`);
            }
            // 检查是否已提交
            const existingSub = await database_1.default.priceSubmission.findFirst({
                where: { orderId: sub.orderId, feederId: feeder.id }
            });
            if (!existingSub)
                throw new Error(`Order ${sub.orderId} must be grabbed before commit`);
            if (existingSub.priceHash)
                throw new Error(`Order ${sub.orderId} already submitted`);
            // 创建或更新提交记录
            const submission = await database_1.default.priceSubmission.upsert({
                where: {
                    orderId_feederId: { orderId: sub.orderId, feederId: feeder.id }
                },
                create: {
                    orderId: sub.orderId,
                    feederId: feeder.id,
                    priceHash: sub.priceHash,
                    committedAt: new Date()
                },
                update: {
                    priceHash: sub.priceHash,
                    committedAt: new Date()
                }
            });
            return { orderId: sub.orderId, status: 'committed', submissionId: submission.id };
        }));
        const summary = results.map((result, i) => {
            if (result.status === 'fulfilled') {
                return result.value;
            }
            else {
                return {
                    orderId: submissions[i].orderId,
                    status: 'failed',
                    error: result.reason?.message || 'Unknown error'
                };
            }
        });
        const successCount = summary.filter(s => s.status === 'committed').length;
        res.json({
            success: true,
            batchSize: submissions.length,
            successCount,
            failCount: submissions.length - successCount,
            results: summary
        });
    }
    catch (error) {
        console.error('Batch submit error:', error);
        res.status(500).json({ error: 'Failed to batch submit' });
    }
});
exports.default = router;
//# sourceMappingURL=order.controller.js.map