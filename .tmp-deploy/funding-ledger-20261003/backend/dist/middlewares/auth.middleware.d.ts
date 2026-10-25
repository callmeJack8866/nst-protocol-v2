/**
 * JWT 认证中间件 — Feed Engine
 *
 * 功能:
 * - JWT Token 验证（从 Authorization: Bearer <token> 提取）
 * - 解析 payload 并注入 req.user
 * - 可选认证（不阻止无 token 请求）和强制认证两种模式
 * - 管理员权限验证
 *
 * @module middlewares/auth.middleware
 */
import { Request, Response, NextFunction } from 'express';
/** JWT Payload 类型 */
export interface JwtPayload {
    /** 喂价员 ID */
    sub: string;
    /** 钱包地址（小写） */
    address: string;
    /** 签发时间 */
    iat?: number;
    /** 过期时间 */
    exp?: number;
}
/** 扩展 Express Request 类型 */
declare global {
    namespace Express {
        interface Request {
            /** JWT 解析后的用户信息 */
            user?: JwtPayload;
        }
    }
}
/**
 * 签发 JWT Token
 * @param feederId 喂价员 ID
 * @param address 钱包地址
 * @returns JWT Token 字符串
 */
export declare function signToken(feederId: string, address: string): string;
/**
 * 验证并解析 JWT Token
 * @param token JWT Token 字符串
 * @returns 解析后的 payload 或 null
 */
export declare function verifyToken(token: string): JwtPayload | null;
/**
 * 强制认证中间件
 * 无有效 Token 返回 401
 */
export declare function requireAuth(req: Request, res: Response, next: NextFunction): void;
/**
 * 可选认证中间件
 * 有 Token 则解析，无 Token 也允许通过
 */
export declare function optionalAuth(req: Request, res: Response, next: NextFunction): void;
/**
 * 管理员认证中间件
 * 检查 JWT Token 并验证管理员白名单
 */
export declare function adminAuth(req: Request, res: Response, next: NextFunction): void;
//# sourceMappingURL=auth.middleware.d.ts.map