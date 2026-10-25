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
/** 缓存前缀常量 */
export declare const CACHE_PREFIX: {
    readonly ORDER: "cache:order:";
    readonly ORDER_LIST: "cache:orders:";
    readonly FEEDER: "cache:feeder:";
    readonly LEADERBOARD: "cache:leaderboard:";
    readonly SEASON: "cache:season:";
    readonly ACHIEVEMENT: "cache:achievement:";
    readonly RATE_LIMIT: "rl:";
};
/** 默认 TTL（秒） */
export declare const CACHE_TTL: {
    readonly SHORT: 30;
    readonly MEDIUM: 300;
    readonly LONG: 1800;
    readonly DAY: 86400;
};
/**
 * 从缓存获取数据
 * @param key 缓存键
 * @returns 缓存值或 null
 */
export declare function cacheGet<T = any>(key: string): Promise<T | null>;
/**
 * 写入缓存
 * @param key 缓存键
 * @param value 缓存值（自动 JSON 序列化）
 * @param ttl 过期时间（秒），默认 5 分钟
 */
export declare function cacheSet(key: string, value: any, ttl?: number): Promise<void>;
/**
 * 删除指定缓存键
 * @param key 缓存键
 */
export declare function cacheDel(key: string): Promise<void>;
/**
 * 按前缀批量失效缓存
 * @param pattern 匹配模式（如 "cache:order:*"）
 */
export declare function cacheInvalidatePattern(pattern: string): Promise<number>;
/**
 * 缓存或获取：先查缓存，未命中则查库并写入缓存
 * @param key 缓存键
 * @param fetcher 数据获取函数
 * @param ttl 过期时间（秒）
 * @returns 数据
 */
export declare function cacheOrFetch<T>(key: string, fetcher: () => Promise<T>, ttl?: number): Promise<T>;
/**
 * 失效订单相关缓存
 * @param orderId 订单 ID（可选，不传则清除所有订单缓存）
 */
export declare function invalidateOrderCache(orderId?: string): Promise<void>;
/**
 * 失效喂价员相关缓存
 * @param feederId 喂价员 ID
 */
export declare function invalidateFeederCache(feederId: string): Promise<void>;
/**
 * 失效排行榜缓存
 */
export declare function invalidateLeaderboardCache(): Promise<void>;
declare const _default: {
    get: typeof cacheGet;
    set: typeof cacheSet;
    del: typeof cacheDel;
    invalidatePattern: typeof cacheInvalidatePattern;
    getOrFetch: typeof cacheOrFetch;
    invalidateOrderCache: typeof invalidateOrderCache;
    invalidateFeederCache: typeof invalidateFeederCache;
    invalidateLeaderboardCache: typeof invalidateLeaderboardCache;
    CACHE_PREFIX: {
        readonly ORDER: "cache:order:";
        readonly ORDER_LIST: "cache:orders:";
        readonly FEEDER: "cache:feeder:";
        readonly LEADERBOARD: "cache:leaderboard:";
        readonly SEASON: "cache:season:";
        readonly ACHIEVEMENT: "cache:achievement:";
        readonly RATE_LIMIT: "rl:";
    };
    CACHE_TTL: {
        readonly SHORT: 30;
        readonly MEDIUM: 300;
        readonly LONG: 1800;
        readonly DAY: 86400;
    };
};
export default _default;
//# sourceMappingURL=cache.d.ts.map