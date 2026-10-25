/**
 * NFT 徽章铸造服务
 * 处理成就徽章和特殊 NFT 的铸造
 */
interface BadgeMetadata {
    name: string;
    description: string;
    image: string;
    attributes: {
        trait_type: string;
        value: string | number;
    }[];
}
/**
 * 初始化 NFT 服务
 */
export declare function initNFTService(): boolean;
/**
 * 生成徽章 Token ID
 * 格式: [类型2位][稀有度1位][唯一ID5位]
 */
export declare function generateBadgeTokenId(category: string, rarity: string, uniqueId: number): bigint;
/**
 * 生成徽章元数据
 */
export declare function generateBadgeMetadata(achievement: {
    code: string;
    name: string;
    description: string;
    icon: string;
    category: string;
    rarity: string;
}, unlockedBy: string, unlockedAt: Date): BadgeMetadata;
/**
 * 铸造成就徽章
 */
export declare function mintAchievementBadge(recipientAddress: string, achievement: {
    id: string;
    code: string;
    name: string;
    description: string;
    icon: string;
    category: string;
    rarity: string;
}, unlockedAt: Date): Promise<{
    success: boolean;
    txHash?: string;
    tokenId?: string;
    error?: string;
}>;
/**
 * 铸造赛季冠军 NFT
 */
export declare function mintSeasonChampionNFT(recipientAddress: string, seasonCode: string, rank: number, stats: {
    xp: number;
    feeds: number;
    accuracy: number;
}): Promise<{
    success: boolean;
    txHash?: string;
    tokenId?: string;
    error?: string;
}>;
/**
 * 检查地址是否拥有某徽章
 */
export declare function checkBadgeOwnership(address: string, tokenId: bigint): Promise<boolean>;
/**
 * 获取地址的徽章数量
 */
export declare function getBadgeCount(address: string): Promise<number>;
declare const _default: {
    initNFTService: typeof initNFTService;
    generateBadgeTokenId: typeof generateBadgeTokenId;
    generateBadgeMetadata: typeof generateBadgeMetadata;
    mintAchievementBadge: typeof mintAchievementBadge;
    mintSeasonChampionNFT: typeof mintSeasonChampionNFT;
    checkBadgeOwnership: typeof checkBadgeOwnership;
    getBadgeCount: typeof getBadgeCount;
};
export default _default;
//# sourceMappingURL=nft-badge.service.d.ts.map