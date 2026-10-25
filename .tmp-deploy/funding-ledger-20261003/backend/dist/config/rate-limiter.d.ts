/**
 * API 速率限制中间件 — Redis 滑动窗口
 * 方案 §16.2: 行为分析 + 频率限制
 *
 * 策略:
 * - 全局: 每 IP 每分钟 60 次
 * - 抢单: 每用户每分钟 5 次
 * - 提交: 每用户每 10 秒 1 次
 *
 * Redis 不可用时自动降级到内存限流
 *
 * @module config/rate-limiter
 */
import { Request, Response, NextFunction } from 'express';
/**
 * 全局速率限制: 每 IP 每分钟 60 次
 */
export declare function globalRateLimit(req: Request, res: Response, next: NextFunction): void;
/**
 * 抢单速率限制: 每用户每分钟 5 次
 * 防止机器人高频抢单
 */
export declare function grabRateLimit(req: Request, res: Response, next: NextFunction): void;
/**
 * 提交速率限制: 每用户每 10 秒 1 次
 * 防止重复提交
 */
export declare function submitRateLimit(req: Request, res: Response, next: NextFunction): void;
//# sourceMappingURL=rate-limiter.d.ts.map