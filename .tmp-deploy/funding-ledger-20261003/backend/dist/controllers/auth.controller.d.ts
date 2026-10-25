/**
 * 钱包认证控制器 — EIP-4361 SIWE (Sign-In with Ethereum)
 *
 * 流程:
 * 1. GET  /api/auth/nonce    → 获取 nonce（Redis 存储，5分钟过期）
 * 2. POST /api/auth/verify   → 提交签名验证 + JWT 签发
 * 3. POST /api/auth/register → 设置喂价员偏好
 * 4. GET  /api/auth/profile  → 获取当前用户信息（需 JWT）
 * 5. POST /api/auth/refresh  → 刷新 JWT Token
 * 6. POST /api/auth/logout   → 登出（可选：失效 token）
 *
 * @module controllers/auth.controller
 */
declare const router: import("express-serve-static-core").Router;
export default router;
//# sourceMappingURL=auth.controller.d.ts.map