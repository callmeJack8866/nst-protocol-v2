"use strict";
/**
 * 通用缓存服务 — 基于 Redis
 *
 * 功能:
 * - get/set/del 基本操作
 * - 按前缀批量失效（invalidatePattern）
 * - Redis 不可用时自动降级到内存缓存
 * - 常用业务缓存封装（订单、排行榜、喂价员）
 *
 * @module config/cache
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.CACHE_TTL = exports.CACHE_PREFIX = void 0;
exports.cacheGet = cacheGet;
exports.cacheSet = cacheSet;
exports.cacheDel = cacheDel;
exports.cacheInvalidatePattern = cacheInvalidatePattern;
exports.cacheOrFetch = cacheOrFetch;
exports.invalidateOrderCache = invalidateOrderCache;
exports.invalidateFeederCache = invalidateFeederCache;
exports.invalidateLeaderboardCache = invalidateLeaderboardCache;
const redis_1 = __importStar(require("./redis"));
/** 缓存前缀常量 */
exports.CACHE_PREFIX = {
    ORDER: 'cache:order:',
    ORDER_LIST: 'cache:orders:',
    FEEDER: 'cache:feeder:',
    LEADERBOARD: 'cache:leaderboard:',
    SEASON: 'cache:season:',
    ACHIEVEMENT: 'cache:achievement:',
    RATE_LIMIT: 'rl:',
};
/** 默认 TTL（秒） */
exports.CACHE_TTL = {
    SHORT: 30, // 30 秒 — 订单列表等高频变更数据
    MEDIUM: 300, // 5 分钟 — 喂价员详情
    LONG: 1800, // 30 分钟 — 排行榜
    DAY: 86400, // 1 天 — 赛季、成就定义等
};
// ============ 内存降级缓存 ============
const memoryCache = new Map();
/**
 * 清理过期内存缓存（每 2 分钟）
 */
setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of memoryCache.entries()) {
        if (now >= entry.expiresAt) {
            memoryCache.delete(key);
        }
    }
}, 120_000);
// ============ 核心操作 ============
/**
 * 从缓存获取数据
 * @param key 缓存键
 * @returns 缓存值或 null
 */
async function cacheGet(key) {
    try {
        if ((0, redis_1.isRedisAvailable)()) {
            const data = await redis_1.default.get(key);
            return data ? JSON.parse(data) : null;
        }
        // 降级到内存
        const entry = memoryCache.get(key);
        if (entry && Date.now() < entry.expiresAt) {
            return JSON.parse(entry.value);
        }
        return null;
    }
    catch (err) {
        console.error(`缓存读取失败 [${key}]:`, err);
        return null;
    }
}
/**
 * 写入缓存
 * @param key 缓存键
 * @param value 缓存值（自动 JSON 序列化）
 * @param ttl 过期时间（秒），默认 5 分钟
 */
async function cacheSet(key, value, ttl = exports.CACHE_TTL.MEDIUM) {
    try {
        const serialized = JSON.stringify(value);
        if ((0, redis_1.isRedisAvailable)()) {
            await redis_1.default.setex(key, ttl, serialized);
        }
        else {
            memoryCache.set(key, {
                value: serialized,
                expiresAt: Date.now() + ttl * 1000,
            });
        }
    }
    catch (err) {
        console.error(`缓存写入失败 [${key}]:`, err);
    }
}
/**
 * 删除指定缓存键
 * @param key 缓存键
 */
async function cacheDel(key) {
    try {
        if ((0, redis_1.isRedisAvailable)()) {
            await redis_1.default.del(key);
        }
        memoryCache.delete(key);
    }
    catch (err) {
        console.error(`缓存删除失败 [${key}]:`, err);
    }
}
/**
 * 按前缀批量失效缓存
 * @param pattern 匹配模式（如 "cache:order:*"）
 */
async function cacheInvalidatePattern(pattern) {
    try {
        if (!(0, redis_1.isRedisAvailable)()) {
            // 内存模式：遍历删除
            let count = 0;
            const prefix = pattern.replace('*', '');
            for (const key of memoryCache.keys()) {
                if (key.startsWith(prefix)) {
                    memoryCache.delete(key);
                    count++;
                }
            }
            return count;
        }
        // Redis SCAN 模式删除（避免 KEYS 阻塞）
        let cursor = '0';
        let totalDeleted = 0;
        do {
            const [nextCursor, keys] = await redis_1.default.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
            cursor = nextCursor;
            if (keys.length > 0) {
                await redis_1.default.del(...keys);
                totalDeleted += keys.length;
            }
        } while (cursor !== '0');
        return totalDeleted;
    }
    catch (err) {
        console.error(`缓存批量失效失败 [${pattern}]:`, err);
        return 0;
    }
}
// ============ 业务级缓存封装 ============
/**
 * 缓存或获取：先查缓存，未命中则查库并写入缓存
 * @param key 缓存键
 * @param fetcher 数据获取函数
 * @param ttl 过期时间（秒）
 * @returns 数据
 */
async function cacheOrFetch(key, fetcher, ttl = exports.CACHE_TTL.MEDIUM) {
    const cached = await cacheGet(key);
    if (cached !== null) {
        return cached;
    }
    const data = await fetcher();
    await cacheSet(key, data, ttl);
    return data;
}
/**
 * 失效订单相关缓存
 * @param orderId 订单 ID（可选，不传则清除所有订单缓存）
 */
async function invalidateOrderCache(orderId) {
    if (orderId) {
        await cacheDel(`${exports.CACHE_PREFIX.ORDER}${orderId}`);
    }
    // 订单列表缓存全部失效
    await cacheInvalidatePattern(`${exports.CACHE_PREFIX.ORDER_LIST}*`);
}
/**
 * 失效喂价员相关缓存
 * @param feederId 喂价员 ID
 */
async function invalidateFeederCache(feederId) {
    await cacheDel(`${exports.CACHE_PREFIX.FEEDER}${feederId}`);
    // 排行榜也需要失效
    await cacheInvalidatePattern(`${exports.CACHE_PREFIX.LEADERBOARD}*`);
}
/**
 * 失效排行榜缓存
 */
async function invalidateLeaderboardCache() {
    await cacheInvalidatePattern(`${exports.CACHE_PREFIX.LEADERBOARD}*`);
}
exports.default = {
    get: cacheGet,
    set: cacheSet,
    del: cacheDel,
    invalidatePattern: cacheInvalidatePattern,
    getOrFetch: cacheOrFetch,
    invalidateOrderCache,
    invalidateFeederCache,
    invalidateLeaderboardCache,
    CACHE_PREFIX: exports.CACHE_PREFIX,
    CACHE_TTL: exports.CACHE_TTL,
};
//# sourceMappingURL=cache.js.map