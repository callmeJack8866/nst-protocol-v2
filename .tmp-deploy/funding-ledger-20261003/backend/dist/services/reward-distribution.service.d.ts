/**
 * 奖励分配服务 — 方案 §10.2
 *
 * 喂价奖励分配比例:
 * - 70% → 喂价员 (feeders)
 * - 10% → 平台运营 (platform)
 * - 10% → DAO 国库 (daoTreasury)
 * - 10% → 代币销毁 (burn)
 */
/**
 * 计算奖励分配明细
 * @param totalReward 总奖励金额 (FEED)
 * @returns 各方分配金额
 */
export declare function calculateDistribution(totalReward: number): {
    feederReward: number;
    platformFee: number;
    daoFee: number;
    burnAmount: number;
    breakdown: {
        total: number;
        feeder: string;
        platform: string;
        dao: string;
        burn: string;
    };
};
/**
 * 在多个喂价员之间均分奖励
 * @param feederReward 喂价员总奖励
 * @param feederIds 喂价员 ID 数组
 * @param weights 权重数组 (可选，默认均分)
 * @returns 每个喂价员分到的金额
 */
export declare function distributeAmongFeeders(feederReward: number, feederIds: string[], weights?: number[]): Record<string, number>;
/**
 * 执行订单奖励分配
 * @param orderId 订单 ID
 * @param totalReward 总奖励
 * @param feederIds 参与喂价的喂价员 ID
 * @returns 分配结果
 */
export declare function executeRewardDistribution(orderId: string, totalReward: number, feederIds: string[]): Promise<{
    success: boolean;
    orderId: string;
    distribution: {
        id: string;
        createdAt: Date;
        updatedAt: Date;
        status: string;
        txHash: string | null;
        orderId: string;
        totalReward: number;
        feederTotal: number;
        platformFee: number;
        daoFee: number;
        burnAmount: number;
        feederShares: string;
        platformWallet: string;
        daoWallet: string;
        burnAddress: string;
        distributedAt: Date | null;
    };
    feederShares: any;
    alreadyDistributed: boolean;
} | {
    success: boolean;
    orderId: string;
    distribution: {
        feederReward: number;
        platformFee: number;
        daoFee: number;
        burnAmount: number;
        breakdown: {
            total: number;
            feeder: string;
            platform: string;
            dao: string;
            burn: string;
        };
    };
    feederShares: Record<string, number>;
    alreadyDistributed?: undefined;
}>;
declare const _default: {
    calculateDistribution: typeof calculateDistribution;
    distributeAmongFeeders: typeof distributeAmongFeeders;
    executeRewardDistribution: typeof executeRewardDistribution;
    REWARD_DISTRIBUTION: {
        readonly FEEDER_PERCENT: 70;
        readonly PLATFORM_PERCENT: 10;
        readonly DAO_PERCENT: 10;
        readonly BURN_PERCENT: 10;
    };
};
export default _default;
//# sourceMappingURL=reward-distribution.service.d.ts.map