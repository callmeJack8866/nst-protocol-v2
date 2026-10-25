/**
 * 根据偏差计算奖励和经验值
 */
export declare function calculateReward(baseReward: number, deviation: number, feederRank: string): {
    reward: number;
    xp: number;
    penaltyReason?: string;
};
/**
 * 根据 XP 计算新等级
 */
export declare function calculateRank(currentXp: number): string;
/**
 * 更新喂价员经验值和等级
 */
export declare function updateFeederRank(feederId: string, xpChange: number): Promise<{
    newXp: number;
    newRank: string;
    rankUp: boolean;
    rankDown: boolean;
    oldRank: string;
}>;
/**
 * 更新喂价员统计数据
 */
export declare function updateFeederStats(feederId: string, deviation: number): Promise<void>;
/**
 * 获取下一等级所需经验
 */
export declare function getXpToNextRank(currentXp: number, currentRank: string): number;
//# sourceMappingURL=rank.service.d.ts.map