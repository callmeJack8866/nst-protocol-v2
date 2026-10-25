/**
 * Redis 客户端配置 — Feed Engine
 *
 * 功能:
 * - 单例 Redis 连接（ioredis）
 * - 自动重连 + 优雅降级
 * - 连接状态查询 + 健康检查
 *
 * @module config/redis
 */
import Redis from 'ioredis';
/** Redis 客户端单例 */
declare const redis: Redis;
/**
 * 检查 Redis 是否可用
 * @returns {boolean} 当前连接状态
 */
export declare function isRedisAvailable(): boolean;
/**
 * 安全关闭 Redis 连接（进程退出时调用）
 */
export declare function closeRedis(): Promise<void>;
/**
 * Redis 健康检查
 * @returns {{ connected: boolean, latency?: number }}
 */
export declare function redisHealthCheck(): Promise<{
    connected: boolean;
    latency?: number;
}>;
export default redis;
//# sourceMappingURL=redis.d.ts.map