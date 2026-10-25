/**
 * 赛季结算服务 - 月末自动结算排名和发放奖励
 */

import prisma from '../config/database';
import { mintSeasonChampionNFT } from './nft-badge.service';

// 赛季奖励配置
const SEASON_REWARDS: Record<string, { feed: number; xp: number; nft: boolean }> = {
    '1': { feed: 5000, xp: 2000, nft: true },
    '2': { feed: 3000, xp: 1500, nft: true },
    '3': { feed: 3000, xp: 1500, nft: true },
    '4-10': { feed: 1500, xp: 1000, nft: false },
    '11-50': { feed: 500, xp: 500, nft: false },
    '51-100': { feed: 200, xp: 300, nft: false }
};

/**
 * 获取排名对应的奖励
 */
function getRewardForRank(rank: number): { feed: number; xp: number; nft: boolean } | null {
    if (rank === 1) return SEASON_REWARDS['1'];
    if (rank === 2 || rank === 3) return SEASON_REWARDS['2'];
    if (rank >= 4 && rank <= 10) return SEASON_REWARDS['4-10'];
    if (rank >= 11 && rank <= 50) return SEASON_REWARDS['11-50'];
    if (rank >= 51 && rank <= 100) return SEASON_REWARDS['51-100'];
    return null;
}

/**
 * 生成赛季快照
 */
export async function generateSeasonSnapshot(seasonCode: string): Promise<void> {
    console.log(`📸 Generating season snapshot for ${seasonCode}...`);

    const season = await prisma.season.findUnique({
        where: { code: seasonCode }
    });

    if (!season) {
        throw new Error(`Season ${seasonCode} not found`);
    }

    const rows = await prisma.feedHistory.groupBy({
        by: ['feederId'],
        where: {
            createdAt: { gte: season.startDate, lte: season.endDate }
        },
        _count: { id: true },
        _sum: { xpEarned: true },
        _avg: { deviation: true }
    });

    const activeFeeders = await prisma.feeder.findMany({
        where: {
            id: { in: rows.map(row => row.feederId) },
            isBanned: false
        },
        select: { id: true }
    });
    const activeIds = new Set(activeFeeders.map(feeder => feeder.id));
    const stats = rows
        .filter(row => activeIds.has(row.feederId))
        .map(row => ({
            feederId: row.feederId,
            feeds: row._count.id,
            totalXp: row._sum.xpEarned ?? 0,
            avgDeviation: row._avg.deviation ?? 0,
            accuracy: row._count.id > 0 ? Number((100 - Math.abs(row._avg.deviation ?? 0)).toFixed(2)) : 0
        }));

    // 生成综合排名快照
    const overallSnapshots = [...stats]
        .sort((a, b) => b.totalXp - a.totalXp)
        .map((stat, index) => ({
        season: seasonCode,
        seasonId: season.id,
        feederId: stat.feederId,
        rank: index + 1,
        rankType: 'OVERALL',
        totalXp: stat.totalXp,
        feeds: stat.feeds,
        accuracy: stat.accuracy,
        avgSpeed: null,
        reward: getRewardForRank(index + 1)?.feed || null
    }));

    // 生成喂价数量排名快照
    const feedsSnapshots = [...stats]
        .sort((a, b) => b.feeds - a.feeds)
        .map((stat, index) => ({
        season: seasonCode,
        seasonId: season.id,
        feederId: stat.feederId,
        rank: index + 1,
        rankType: 'FEEDS',
        totalXp: stat.totalXp,
        feeds: stat.feeds,
        accuracy: stat.accuracy,
        avgSpeed: null,
        reward: null
    }));

    // 生成准确率排名快照
    const accuracySnapshots = [...stats]
        .sort((a, b) => Math.abs(a.avgDeviation) - Math.abs(b.avgDeviation))
        .map((stat, index) => ({
        season: seasonCode,
        seasonId: season.id,
        feederId: stat.feederId,
        rank: index + 1,
        rankType: 'ACCURACY',
        totalXp: stat.totalXp,
        feeds: stat.feeds,
        accuracy: stat.accuracy,
        avgSpeed: null,
        reward: null
    }));

    // 批量创建快照
    const allSnapshots = [...overallSnapshots, ...feedsSnapshots, ...accuracySnapshots];
    for (const snapshot of allSnapshots) {
        await prisma.seasonSnapshot.upsert({
            where: {
                season_feederId_rankType: {
                    season: snapshot.season,
                    feederId: snapshot.feederId,
                    rankType: snapshot.rankType
                }
            },
            create: snapshot as any,
            update: snapshot as any
        });
    }

    console.log(`✅ Created/updated ${allSnapshots.length} snapshots for season ${seasonCode}`);
}

/**
 * 结算赛季奖励
 */
export async function settleSeasonRewards(seasonCode: string): Promise<{ settled: number; totalFeed: number; totalXp: number }> {
    console.log(`💰 Settling rewards for season ${seasonCode}...`);

    const season = await prisma.season.findUnique({
        where: { code: seasonCode }
    });

    if (!season) {
        throw new Error(`Season ${seasonCode} not found`);
    }

    // 获取综合排名前100名
    const topFeeders = await prisma.seasonSnapshot.findMany({
        where: {
            season: seasonCode,
            rankType: 'OVERALL',
            rank: { lte: 100 }
        },
        orderBy: { rank: 'asc' }
    });

    let settledCount = 0;
    let totalFeedRewarded = 0;
    let totalXpRewarded = 0;

    for (const snapshot of topFeeders) {
        const reward = getRewardForRank(snapshot.rank);
        if (!reward) continue;

        // 更新喂价员 XP
        await prisma.feeder.update({
            where: { id: snapshot.feederId },
            data: {
                xp: { increment: reward.xp }
            }
        });

        // 更新快照奖励记录
        await prisma.seasonSnapshot.update({
            where: { id: snapshot.id },
            data: { reward: reward.feed }
        });

        totalFeedRewarded += reward.feed;
        totalXpRewarded += reward.xp;
        settledCount++;

        // 为前3名铸造赛季冠军 NFT
        if (reward.nft && snapshot.rank <= 3) {
            const feeder = await prisma.feeder.findUnique({
                where: { id: snapshot.feederId },
                select: { address: true, xp: true, totalFeeds: true, accuracyRate: true }
            });

            if (feeder?.address) {
                mintSeasonChampionNFT(
                    feeder.address,
                    seasonCode,
                    snapshot.rank,
                    {
                        xp: feeder.xp,
                        feeds: feeder.totalFeeds,
                        accuracy: feeder.accuracyRate
                    }
                ).then(result => {
                    if (result.success) {
                        console.log(`  🏆 Champion NFT minted for rank #${snapshot.rank}: TX ${result.txHash}`);
                    } else {
                        console.warn(`  ⚠️ Champion NFT mint failed for rank #${snapshot.rank}: ${result.error}`);
                    }
                }).catch(err => {
                    console.error(`  ❌ Champion NFT error for rank #${snapshot.rank}:`, err);
                });
            }
        }

        console.log(`  🎁 Rank #${snapshot.rank}: +${reward.xp} XP, +${reward.feed} FEED`);
    }

    // 更新赛季状态为已结算
    await prisma.season.update({
        where: { code: seasonCode },
        data: { status: 'SETTLED' }
    });

    console.log(`✅ Settled ${settledCount} rewards: ${totalFeedRewarded} FEED, ${totalXpRewarded} XP`);

    return {
        settled: settledCount,
        totalFeed: totalFeedRewarded,
        totalXp: totalXpRewarded
    };
}

/**
 * 创建新赛季
 */
export async function createNewSeason(): Promise<any> {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const code = `${year}-${String(month).padStart(2, '0')}`;

    // 检查是否已存在
    const existing = await prisma.season.findUnique({
        where: { code }
    });

    if (existing) {
        console.log(`Season ${code} already exists`);
        return existing;
    }

    const startDate = new Date(year, now.getMonth(), 1);
    const endDate = new Date(year, now.getMonth() + 1, 0, 23, 59, 59);

    const season = await prisma.season.create({
        data: {
            name: `${year}年${month}月赛季`,
            code,
            startDate,
            endDate,
            status: 'ACTIVE',
            rewardConfig: JSON.stringify(SEASON_REWARDS)
        }
    });

    console.log(`🆕 Created new season: ${season.name}`);
    return season;
}

/**
 * 结束当前赛季
 */
export async function endCurrentSeason(): Promise<void> {
    const activeSeason = await prisma.season.findFirst({
        where: { status: 'ACTIVE' }
    });

    if (!activeSeason) {
        console.log('No active season to end');
        return;
    }

    // 更新状态为已结束
    await prisma.season.update({
        where: { id: activeSeason.id },
        data: { status: 'ENDED' }
    });

    console.log(`🏁 Ended season: ${activeSeason.name}`);
}

/**
 * 运行月末结算流程
 */
export async function runMonthEndSettlement(): Promise<void> {
    console.log('🚀 Starting month-end settlement process...');
    console.log('='.repeat(50));

    try {
        // 1. 获取当前活跃赛季
        const activeSeason = await prisma.season.findFirst({
            where: { status: 'ACTIVE' }
        });

        if (!activeSeason) {
            console.log('⚠️ No active season found');
            return;
        }

        console.log(`📅 Processing season: ${activeSeason.name}`);

        // 2. 生成快照
        await generateSeasonSnapshot(activeSeason.code);

        // 3. 结算奖励
        const result = await settleSeasonRewards(activeSeason.code);
        console.log(`📊 Settlement result: ${JSON.stringify(result)}`);

        // 4. 创建下一个赛季
        await createNewSeason();

        console.log('='.repeat(50));
        console.log('✅ Month-end settlement completed successfully!');

    } catch (error) {
        console.error('❌ Settlement error:', error);
        throw error;
    }
}

/**
 * 手动触发结算（管理员使用）
 */
export async function manualSettlement(seasonCode: string): Promise<any> {
    console.log(`🔧 Manual settlement triggered for ${seasonCode}`);

    await generateSeasonSnapshot(seasonCode);
    const result = await settleSeasonRewards(seasonCode);

    return result;
}

export default {
    generateSeasonSnapshot,
    settleSeasonRewards,
    createNewSeason,
    endCurrentSeason,
    runMonthEndSettlement,
    manualSettlement
};
