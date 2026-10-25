/**
 * 成就检测服务
 * 自动检测并解锁成就，在喂价完成后调用
 */
interface DetectionResult {
    feederId: string;
    newlyUnlocked: {
        code: string;
        name: string;
        xpEarned: number;
        nftMinted: boolean;
    }[];
}
/**
 * 检测里程碑成就（基于总喂价数）
 */
export declare function checkMilestoneAchievements(feederId: string): Promise<string[]>;
/**
 * 检测精准成就（基于连续高精准喂价）
 */
export declare function checkPrecisionAchievements(feederId: string): Promise<string[]>;
/**
 * 检测速度成就（基于快速响应喂价）
 */
export declare function checkSpeedAchievements(feederId: string): Promise<string[]>;
/**
 * 主检测函数 - 在喂价完成后调用
 */
export declare function detectAndUnlockAchievements(feederId: string): Promise<DetectionResult>;
declare const _default: {
    checkMilestoneAchievements: typeof checkMilestoneAchievements;
    checkPrecisionAchievements: typeof checkPrecisionAchievements;
    checkSpeedAchievements: typeof checkSpeedAchievements;
    detectAndUnlockAchievements: typeof detectAndUnlockAchievements;
};
export default _default;
//# sourceMappingURL=achievement-detection.service.d.ts.map