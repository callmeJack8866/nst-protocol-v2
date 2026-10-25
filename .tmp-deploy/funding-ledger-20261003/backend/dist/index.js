"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.io = void 0;
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const http_1 = require("http");
const socket_io_1 = require("socket.io");
const dotenv_1 = __importDefault(require("dotenv"));
// 加载环境变量
dotenv_1.default.config();
// 导入路由
const auth_controller_1 = __importDefault(require("./controllers/auth.controller"));
const order_controller_1 = __importDefault(require("./controllers/order.controller"));
const feeder_controller_1 = __importDefault(require("./controllers/feeder.controller"));
const arbitration_controller_1 = __importDefault(require("./controllers/arbitration.controller"));
const staking_controller_1 = __importDefault(require("./controllers/staking.controller"));
const admin_controller_1 = __importDefault(require("./controllers/admin.controller"));
const chain_controller_1 = __importDefault(require("./controllers/chain.controller"));
const training_controller_1 = __importDefault(require("./controllers/training.controller"));
const season_controller_1 = __importDefault(require("./controllers/season.controller"));
const achievement_controller_1 = __importDefault(require("./controllers/achievement.controller"));
const nst_controller_1 = __importDefault(require("./controllers/nst.controller"));
const protocol_controller_1 = __importDefault(require("./controllers/protocol.controller"));
// 导入服务
const websocket_1 = require("./websocket");
const blockchain_service_1 = require("./services/blockchain.service");
const event_listener_service_1 = require("./services/event-listener.service");
const nst_sync_service_1 = require("./services/nst-sync.service");
const cron_service_1 = require("./services/cron.service");
const nft_badge_service_1 = require("./services/nft-badge.service");
const training_seed_1 = require("./seeds/training.seed");
const rate_limiter_1 = require("./config/rate-limiter");
const redis_1 = require("./config/redis");
const auth_middleware_1 = require("./middlewares/auth.middleware");
const protocol_store_service_1 = require("./services/protocol-store.service");
function getAllowedOrigins() {
    const configuredOrigins = process.env.FRONTEND_URL
        ? process.env.FRONTEND_URL.split(',').map(origin => origin.trim()).filter(Boolean)
        : ['http://localhost:5173', 'http://localhost:5174', 'http://localhost:3000'];
    const expandedOrigins = new Set(configuredOrigins);
    configuredOrigins.forEach((origin) => {
        if (origin.includes('localhost')) {
            expandedOrigins.add(origin.replace('localhost', '127.0.0.1'));
        }
        if (origin.includes('127.0.0.1')) {
            expandedOrigins.add(origin.replace('127.0.0.1', 'localhost'));
        }
    });
    return Array.from(expandedOrigins);
}
const app = (0, express_1.default)();
const httpServer = (0, http_1.createServer)(app);
const allowedOrigins = getAllowedOrigins();
const io = new socket_io_1.Server(httpServer, {
    cors: {
        origin: allowedOrigins,
        methods: ['GET', 'POST']
    }
});
exports.io = io;
// 中间件 - CORS 必须在 helmet 之前，否则 preflight 请求会被阻止
app.use((0, cors_1.default)({
    origin: allowedOrigins,
    credentials: true
}));
app.use((0, helmet_1.default)({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginOpenerPolicy: false,
}));
app.use(express_1.default.json());
// 全局速率限制 (方案 §16.2: 防机器人)
app.use('/api/', rate_limiter_1.globalRateLimit);
// 全局 JWT 解析（可选认证：有 token 自动解析，无 token 也通过）
// 解析后自动设置 req.user + req.headers['x-wallet-address']，向后兼容所有控制器
app.use('/api/', auth_middleware_1.optionalAuth);
// 健康检查（含 Redis 状态）
app.get('/health', async (req, res) => {
    const redisCheck = await (0, redis_1.redisHealthCheck)();
    res.json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        services: {
            redis: redisCheck,
        },
    });
});
// API 路由
app.use('/api/auth', auth_controller_1.default);
app.use('/api/orders', order_controller_1.default);
app.use('/api/feeders', feeder_controller_1.default);
app.use('/api/arbitration', arbitration_controller_1.default);
app.use('/api/staking', staking_controller_1.default);
app.use('/api/admin', admin_controller_1.default);
app.use('/api/chain', chain_controller_1.default);
app.use('/api/training', training_controller_1.default);
app.use('/api/seasons', season_controller_1.default);
app.use('/api/achievements', achievement_controller_1.default);
app.use('/api/v1', protocol_controller_1.default);
app.use('/api/nst', nst_controller_1.default);
// WebSocket 设置
(0, websocket_1.setupWebSocket)(io);
// 初始化区块链服务
(0, blockchain_service_1.initBlockchain)();
(0, event_listener_service_1.initEventListener)();
(0, nst_sync_service_1.startNstSync)(); // NST 订单定时同步（event listener 备份）
// 错误处理中间件
app.use((err, req, res, next) => {
    console.error('Error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
});
// 启动服务器
const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || undefined;
async function startServer() {
    await (0, protocol_store_service_1.ensureProtocolRuntimeSchema)();
    httpServer.listen(Number(PORT), HOST, () => {
        console.log(`🚀 Feed Engine Backend running on ${HOST || '0.0.0.0'}:${PORT}`);
        console.log(`📡 WebSocket server ready`);
        console.log(`⛓️ Blockchain services initialized`);
        console.log(`📦 Redis: ${(0, redis_1.isRedisAvailable)() ? '✅ 已连接' : '⚠️ 未连接（使用内存降级）'}`);
        // 启动定时任务调度器
        (0, cron_service_1.startScheduler)();
        // 初始化 NFT 服务
        (0, nft_badge_service_1.initNFTService)();
        // 初始化培训数据（仅首次启动时创建）
        (0, training_seed_1.seedTrainingData)().catch(err => {
            console.error('培训数据初始化失败:', err);
        });
    });
}
startServer().catch((error) => {
    console.error('Feed Engine Backend startup failed:', error);
    process.exit(1);
});
// ============ 优雅关闭 ============
const shutdown = async (signal) => {
    console.log(`\n🛑 收到 ${signal}，正在关闭...`);
    try {
        await (0, redis_1.closeRedis)();
        httpServer.close(() => {
            console.log('✅ HTTP 服务器已关闭');
            process.exit(0);
        });
    }
    catch (err) {
        console.error('关闭失败:', err);
        process.exit(1);
    }
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
//# sourceMappingURL=index.js.map