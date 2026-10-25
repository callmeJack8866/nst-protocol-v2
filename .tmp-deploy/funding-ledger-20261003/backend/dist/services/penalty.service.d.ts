/**
 * 惩罚分级服务
 * 实现方案 §9.2 的四级惩罚机制
 *
 * | 级别   | 偏差范围       | 惩罚内容                                  |
 * |--------|---------------|------------------------------------------|
 * | 轻微   | 1%-5%         | 扣除本单奖励 + 警告                        |
 * | 中等   | 5%-10%        | 质押扣10% + 降1级 + 禁7天                  |
 * | 严重   | >10% 或恶意    | 质押扣30% + 降2级 + 禁30天                 |
 * | 极端   | 串通/重复违规   | 没收全部质押 + 永久封禁                     |
 */
export type PenaltyLevel = 'NONE' | 'MINOR' | 'MODERATE' | 'SEVERE' | 'EXTREME';
export interface PenaltyConfig {
    level: PenaltyLevel;
    stakeSlashPercent: number;
    rankDowngrade: number;
    banDays: number;
    xpPenalty: number;
    description: string;
}
export interface PenaltyResult {
    level: PenaltyLevel;
    executed: boolean;
    slashedAmount: number;
    oldRank: string;
    newRank: string;
    banUntil: Date | null;
    description: string;
}
/**
 * 根据偏差百分比判定惩罚级别
 * @param deviation 偏差百分比 (0-100)
 * @returns 惩罚级别
 */
export declare function evaluatePenalty(deviation: number): PenaltyLevel;
/**
 * 执行惩罚（质押扣除 + 降级 + 禁止抢单）
 * @param feederId 喂价员 ID
 * @param level 惩罚级别
 * @param orderId 关联的订单 ID (用于记录)
 * @returns 惩罚执行结果
 */
export declare function executePenalty(feederId: string, level: PenaltyLevel, orderId?: string): Promise<PenaltyResult>;
/**
 * 评估并执行惩罚（根据偏差自动判定级别）
 * @param feederId 喂价员 ID
 * @param deviation 偏差百分比
 * @param orderId 关联的订单 ID
 * @returns 惩罚结果（如无惩罚则返回 null）
 */
export declare function evaluateAndExecutePenalty(feederId: string, deviation: number, orderId?: string): Promise<PenaltyResult | null>;
/**
 * 检查喂价员是否被禁止
 * @param feederId 喂价员 ID
 * @returns { banned: boolean, banUntil: Date | null, reason: string }
 */
export declare function checkBanStatus(feederId: string): Promise<{
    banned: boolean;
    banUntil: Date | null;
    reason: string;
}>;
/**
 * 获取惩罚配置信息（供前端展示）
 */
export declare function getPenaltyConfigs(): Record<PenaltyLevel, PenaltyConfig>;
//# sourceMappingURL=penalty.service.d.ts.map