import { ethers } from 'ethers';
import prisma from '../config/database';
import { calculateReward, updateFeederRank, updateFeederStats } from './rank.service';
import { detectAndUnlockAchievements } from './achievement-detection.service';
import { evaluateAndExecutePenalty } from './penalty.service';
import { getFeedConsensusContract, getRewardPenaltyContract, getNstOptionsCoreContract } from './blockchain.service';
import { buildCallbackPayload, sendProtocolWebhook } from './nst-callback.service';
import { executeRewardDistribution } from './reward-distribution.service';

/**
 * 鍏辫瘑璁＄畻鏈嶅姟
 */

interface ConsensusResult {
    consensusPrice: number;
    deviations: { feederId: string; deviation: number; reward: number; xp: number }[];
    isValid: boolean;
}

/**
 * 璁＄畻鍏辫瘑浠锋牸锛堜腑浣嶆暟锛?
 */
export function calculateMedianPrice(prices: number[]): number {
    if (prices.length === 0) return 0;

    const sorted = [...prices].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);

    if (sorted.length % 2 === 0) {
        return (sorted[mid - 1] + sorted[mid]) / 2;
    }
    return sorted[mid];
}

/**
 * 鍘绘帀鏈€楂樻渶浣庡悗璁＄畻骞冲潎鍊?
 */
export function calculateTrimmedMean(prices: number[]): number {
    if (prices.length <= 2) return calculateMedianPrice(prices);

    const sorted = [...prices].sort((a, b) => a - b);
    // 鍘绘帀鏈€楂樺拰鏈€浣?
    const trimmed = sorted.slice(1, -1);

    const sum = trimmed.reduce((acc, p) => acc + p, 0);
    return sum / trimmed.length;
}

/**
 * 鍘绘帀鏈€楂樻渶浣庡悗璁＄畻涓綅鏁?
 */
export function calculateTrimmedMedian(prices: number[]): number {
    if (prices.length <= 2) return calculateMedianPrice(prices);

    const sorted = [...prices].sort((a, b) => a - b);
    // 鍘绘帀鏈€楂樺拰鏈€浣?
    const trimmed = sorted.slice(1, -1);

    return calculateMedianPrice(trimmed);
}

/**
 * 鍏辫瘑绠楁硶绫诲瀷
 */
export type ConsensusAlgorithm = 'MEDIAN' | 'TRIMMED_MEAN' | 'TRIMMED_MEDIAN';

/**
 * 鏍规嵁鍚嶄箟鏈噾閫夋嫨鍏辫瘑绠楁硶
 * <10涓? 涓綅鏁?
 * 10-100涓? 涓綅鏁?
 * 100-500涓? 鍘绘帀鏈€楂樻渶浣庡悗骞冲潎
 * >500涓? 鍘绘帀鏈€楂樻渶浣庡悗涓綅鏁?
 */
export function selectConsensusAlgorithm(notionalAmount: number): ConsensusAlgorithm {
    if (notionalAmount >= 5000000) return 'TRIMMED_MEDIAN';
    if (notionalAmount >= 1000000) return 'TRIMMED_MEAN';
    return 'MEDIAN';
}

/**
 * 鑾峰彇鍏辫瘑鍠備环鍛樻暟閲忚姹?
 */
export function getRequiredFeeders(notionalAmount: number): { count: number; threshold: string } {
    if (notionalAmount >= 5000000) return { count: 10, threshold: '7/10' };
    if (notionalAmount >= 1000000) return { count: 7, threshold: '5/7' };
    if (notionalAmount >= 100000) return { count: 5, threshold: '3/5' };
    return { count: 3, threshold: '2/3' };
}

/**
 * 璁＄畻鍏辫瘑浠锋牸锛堟牴鎹畻娉曠被鍨嬶級
 */
export function calculateConsensusPrice(prices: number[], algorithm: ConsensusAlgorithm): number {
    switch (algorithm) {
        case 'TRIMMED_MEAN':
            return calculateTrimmedMean(prices);
        case 'TRIMMED_MEDIAN':
            return calculateTrimmedMedian(prices);
        case 'MEDIAN':
        default:
            return calculateMedianPrice(prices);
    }
}

/**
 * 璁＄畻鍋忓樊鐧惧垎姣?
 */
export function calculateDeviation(price: number, consensusPrice: number): number {
    if (consensusPrice === 0) return 0;
    return Math.abs((price - consensusPrice) / consensusPrice) * 100;
}

/**
 * 澶勭悊璁㈠崟鍏辫瘑
 */
export async function processOrderConsensus(orderId: string): Promise<ConsensusResult | null> {
    const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: {
            submissions: {
                where: { revealedPrice: { not: null } }
            }
        }
    });

    if (!order) {
        throw new Error('Order not found');
    }

    // 妫€鏌ユ槸鍚︽墍鏈変汉閮藉凡鎻ず浠锋牸
    if (order.submissions.length < order.requiredFeeders) {
        return null;
    }

    const allRevealed = order.submissions.every(s => s.revealedPrice !== null);
    if (!allRevealed) {
        return null;
    }

    // 鑾峰彇鎵€鏈変环鏍?
    const prices = order.submissions.map(s => s.revealedPrice!);

    // 鏍规嵁鍚嶄箟鏈噾閫夋嫨绠楁硶
    const algorithm = selectConsensusAlgorithm(order.notionalAmount);
    const consensusPrice = calculateConsensusPrice(prices, algorithm);

    // 璁＄畻姣忎釜鍠備环鍛樼殑鍋忓樊鍜屽鍔?
    const deviations: ConsensusResult['deviations'] = [];

    for (const submission of order.submissions) {
        const deviation = calculateDeviation(submission.revealedPrice!, consensusPrice);

        // 鑾峰彇鍠備环鍛樹俊鎭?
        const feeder = await prisma.feeder.findUnique({
            where: { id: submission.feederId }
        });

        if (!feeder) continue;

        // 璁＄畻濂栧姳
        const rewardResult = calculateReward(order.rewardAmount / order.requiredFeeders, deviation, feeder.rank);

        // 鏇存柊鎻愪氦璁板綍
        await prisma.priceSubmission.update({
            where: { id: submission.id },
            data: {
                deviation,
                rewardEarned: rewardResult.reward,
                xpEarned: rewardResult.xp
            }
        });

        // 鏇存柊鍠備环鍛樼姸鎬?
        await updateFeederRank(submission.feederId, rewardResult.xp);
        await updateFeederStats(submission.feederId, deviation);

        // 鎯╃綒妫€娴嬶細鍋忓樊瓒呰繃1%鏃惰Е鍙戝垎绾ф儵缃?
        if (deviation > 1.0) {
            evaluateAndExecutePenalty(submission.feederId, deviation, orderId).catch(err => {
                console.error(`Penalty execution error for feeder ${submission.feederId}:`, err);
            });
        }

        // 璁板綍鍘嗗彶
        await prisma.feedHistory.create({
            data: {
                feederId: submission.feederId,
                orderId: order.id,
                symbol: order.symbol,
                market: order.market,
                price: submission.revealedPrice!,
                deviation,
                reward: rewardResult.reward,
                xpEarned: rewardResult.xp
            }
        });

        // 鏇存柊姣忔棩浠诲姟
        await updateDailyTask(submission.feederId);

        // 妫€娴嬪苟瑙ｉ攣鎴愬氨锛堝紓姝ユ墽琛岋紝涓嶉樆濉炰富娴佺▼锛?
        detectAndUnlockAchievements(submission.feederId).catch(err => {
            console.error('Achievement detection error:', err);
        });

        deviations.push({
            feederId: submission.feederId,
            deviation,
            reward: rewardResult.reward,
            xp: rewardResult.xp
        });
    }

    // 鏇存柊璁㈠崟鐘舵€?
    await prisma.order.update({
        where: { id: orderId },
        data: {
            status: 'SETTLED',
            finalPrice: consensusPrice,
            settledAt: new Date()
        }
    });

    // ============================
    // 瀹樻柟鍗忚 Webhook锛氬叡璇嗕环鏍奸€氱煡
    // ============================
    if (order.callbackUrl) {
        const payload = buildCallbackPayload(order, consensusPrice, deviations);
        if (payload) {
            sendProtocolWebhook(order, 'feed_request.consensus_reached', payload).catch(err => {
                console.error(`鈿狅笍 Protocol callback failed for order ${orderId}:`, err);
            });
        }
    }

    executeRewardDistribution(
        orderId,
        order.rewardAmount,
        deviations.map(d => d.feederId)
    ).catch(err => {
        console.error(`鈿狅笍 Reward distribution record failed for order ${orderId}:`, err);
    });

    // ============================
    // NST 閾句笂鍥炲啓锛氳皟鐢?OptionsCore.processFeedCallback()
    // ============================
    if ((order as any).sourceProtocol === 'NST' && (order as any).externalRequestId) {
        writebackToNstContract((order as any).externalRequestId, consensusPrice).catch((err: any) => {
            console.error(`鈿狅笍 NST on-chain writeback failed for order ${orderId}:`, err);
        });
    }

    // ============================
    // 閾句笂鍚屾锛氬叡璇嗘彁浜?+ 濂栧姳鍒嗛厤 (70/10/10/10)
    // ============================
    distributeRewardsOnChain(orderId, order, deviations, consensusPrice).catch(err => {
        console.error(`鈿狅笍 Chain reward distribution failed for order ${orderId}:`, err);
    });

    return {
        consensusPrice,
        deviations,
        isValid: true
    };
}

/**
 * 鏇存柊姣忔棩浠诲姟杩涘害
 */
async function updateDailyTask(feederId: string): Promise<void> {
    const today = new Date(new Date().toDateString());

    const task = await prisma.dailyTask.upsert({
        where: {
            feederId_date: { feederId, date: today }
        },
        create: {
            feederId,
            date: today,
            feedCount: 1,
            target1: true
        },
        update: {
            feedCount: { increment: 1 }
        }
    });

    // 妫€鏌ヤ换鍔″畬鎴愭儏鍐?
    const updates: any = {};
    if (task.feedCount >= 1 && !task.target1) updates.target1 = true;
    if (task.feedCount >= 3 && !task.target3) updates.target3 = true;
    if (task.feedCount >= 5 && !task.target5) updates.target5 = true;

    if (Object.keys(updates).length > 0) {
        await prisma.dailyTask.update({
            where: { id: task.id },
            data: updates
        });
    }
}

/**
 * 閾句笂鍚屾锛氬叡璇嗘彁浜?+ 濂栧姳鍒嗛厤 (70/10/10/10)
 *
 * 娴佺▼:
 * 1. FeedConsensus.submitConsensus(orderId, consensusPrice) 鈥?鎻愪氦鍏辫瘑浠锋牸
 * 2. FeedConsensus.settleOrder(orderId) 鈥?缁撶畻璁㈠崟
 * 3. RewardPenalty.distributeRewards(orderId, feeders[], totalReward) 鈥?閾句笂鍒嗛厤
 *
 * 閾句笂 RewardPenalty 鍚堢害灏嗚嚜鍔ㄦ寜 70/10/10/10 姣斾緥鍒嗛厤:
 *   70% 鈫?鍠備环鍛? |  10% 鈫?骞冲彴  |  10% 鈫?DAO  |  10% 鈫?閿€姣?
 *
 * @param orderId 鏁版嵁搴撹鍗?ID
 * @param order 璁㈠崟瀵硅薄(鍚?submissions)
 * @param deviations 鍠備环鍛樺亸宸粨鏋?
 * @param consensusPrice 鍏辫瘑浠锋牸
 */
async function distributeRewardsOnChain(
    orderId: string,
    order: any,
    deviations: { feederId: string; deviation: number; reward: number; xp: number }[],
    consensusPrice: number
): Promise<void> {
    const consensusContract = getFeedConsensusContract();
    const rewardContract = getRewardPenaltyContract();

    if (!consensusContract || !rewardContract) {
        console.warn('鈿狅笍 Chain contracts not available, skipping on-chain distribution');
        return;
    }

    const orderIdBytes32 = ethers.id(orderId);

    try {
        // 1. 鎻愪氦鍏辫瘑浠锋牸鍒?FeedConsensus
        const priceWei = ethers.parseUnits(consensusPrice.toString(), 18);
        const submitTx = await consensusContract.submitConsensus(orderIdBytes32, priceWei);
        await submitTx.wait();
        console.log(`鉁?Consensus submitted on-chain: order=${orderId}, price=${consensusPrice}`);

        // 2. 缁撶畻璁㈠崟
        const settleTx = await consensusContract.settleOrder(orderIdBytes32);
        await settleTx.wait();
        console.log(`鉁?Order settled on-chain: ${orderId}`);

    } catch (error) {
        console.error(`鈿狅笍 FeedConsensus chain sync failed (non-fatal):`, error);
        // 閾句笂鍏辫瘑鎻愪氦澶辫触涓嶉樆濉炲鍔卞垎閰?
    }

    try {
        // 3. 鏀堕泦鍠備环鍛樺湴鍧€鍒楄〃
        const feederAddresses: string[] = [];
        for (const d of deviations) {
            const feeder = await prisma.feeder.findUnique({
                where: { id: d.feederId },
                select: { address: true }
            });
            if (feeder) {
                feederAddresses.push(feeder.address);
            }
        }

        if (feederAddresses.length === 0) {
            console.warn('鈿狅笍 No feeder addresses found, skipping on-chain distribution');
            return;
        }

        // 4. 璋冪敤 RewardPenalty.distributeRewards() 鍋氶摼涓?70/10/10/10 鍒嗛厤
        const totalRewardWei = ethers.parseUnits(order.rewardAmount.toString(), 18);
        const distributeTx = await rewardContract.distributeRewards(
            orderIdBytes32,
            feederAddresses,
            totalRewardWei
        );
        const receipt = await distributeTx.wait();
        console.log(`鉁?Rewards distributed on-chain: order=${orderId}, feeders=${feederAddresses.length}, tx=${receipt.hash}`);

        // 5. 鏇存柊鏁版嵁搴撹褰曢摼涓婁氦鏄撳搱甯?
        await prisma.order.update({
            where: { id: orderId },
            data: { txHash: receipt.hash }
        });

    } catch (error) {
        console.error(`鈿狅笍 RewardPenalty distribution failed (non-fatal):`, error);
        // 閾句笂鍒嗛厤澶辫触涓嶅奖鍝嶆暟鎹簱宸插畬鎴愮殑缁撶畻
    }
}

/**
 * NST 閾句笂鍥炲啓锛氬皢鍏辫瘑浠锋牸閫氳繃 FeedProtocol.submitFeed 鍐欏洖 NST
 *
 * 娴佺▼: FeedProtocol.submitFeed(requestId, price)
 *   鈫?FeedProtocol.finalizeFeed() (鑷姩)
 *   鈫?OptionsCore.processFeedCallback() (鑷姩鍥炶皟)
 *
 * 浣跨敤 NST_FEED_SUBMITTER_PRIVATE_KEY 閰嶇疆鐨?EOA 閽卞寘绛惧悕浜ゆ槗
 * 璇ラ挶鍖呭繀椤诲湪 FeedProtocol 鍚堢害涓婃敞鍐屼负娲昏穬鍠備环鍛?
 *
 * @param nstRequestId NST FeedProtocol 鐨?requestId
 * @param consensusPrice 鍏辫瘑浠锋牸锛堟诞鐐规暟锛?
 */
async function writebackToNstContract(
    nstRequestId: string,
    consensusPrice: number
): Promise<void> {
    const feedProtocolAddress = process.env.NST_FEED_PROTOCOL_CONTRACT;
    const submitterKey = process.env.NST_FEED_SUBMITTER_PRIVATE_KEY;
    const rpcUrl = process.env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com';

    if (!feedProtocolAddress) {
        console.warn('鈿狅笍 NST FeedProtocol address not configured, skipping writeback');
        return;
    }
    if (!submitterKey) {
        console.warn('鈿狅笍 NST_FEED_SUBMITTER_PRIVATE_KEY not configured, skipping writeback');
        return;
    }

    // submitFeed ABI
    const FEED_PROTOCOL_ABI = [
        'function submitFeed(uint256 requestId, uint256 price) external',
    ];

    try {
        const provider = new ethers.JsonRpcProvider(rpcUrl);
        const wallet = new ethers.Wallet(submitterKey, provider);
        const feedProtocol = new ethers.Contract(feedProtocolAddress, FEED_PROTOCOL_ABI, wallet);

        // NST 浣跨敤 18 decimals 绮惧害
        const priceWei = ethers.parseUnits(consensusPrice.toFixed(8), 18);

        console.log(`馃敆 [NST Writeback] requestId=${nstRequestId}, price=${consensusPrice}, submitter=${wallet.address}`);

        const tx = await feedProtocol.submitFeed(
            BigInt(nstRequestId),
            priceWei
        );
        const receipt = await tx.wait();

        console.log(`鉁?[NST Writeback] FeedProtocol.submitFeed success! tx=${receipt.hash}`);
    } catch (error: any) {
        console.error(`鉂?[NST Writeback] Failed:`, error?.reason || error?.message || error);
        throw error;
    }
}


