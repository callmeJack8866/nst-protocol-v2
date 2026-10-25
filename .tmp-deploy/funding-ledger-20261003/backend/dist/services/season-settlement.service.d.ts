/**
 * 赛季结算服务 - 月末自动结算排名和发放奖励
 */
/**
 * 生成赛季快照
 */
export declare function generateSeasonSnapshot(seasonCode: string): Promise<void>;
/**
 * 结算赛季奖励
 */
export declare function settleSeasonRewards(seasonCode: string): Promise<{
    settled: number;
    totalFeed: number;
    totalXp: number;
}>;
/**
 * 创建新赛季
 */
export declare function createNewSeason(): Promise<any>;
/**
 * 结束当前赛季
 */
export declare function endCurrentSeason(): Promise<void>;
/**
 * 运行月末结算流程
 */
export declare function runMonthEndSettlement(): Promise<void>;
/**
 * 手动触发结算（管理员使用）
 */
export declare function manualSettlement(seasonCode: string): Promise<any>;
declare const _default: {
    generateSeasonSnapshot: typeof generateSeasonSnapshot;
    settleSeasonRewards: typeof settleSeasonRewards;
    createNewSeason: typeof createNewSeason;
    endCurrentSeason: typeof endCurrentSeason;
    runMonthEndSettlement: typeof runMonthEndSettlement;
    manualSettlement: typeof manualSettlement;
};
export default _default;
//# sourceMappingURL=season-settlement.service.d.ts.map