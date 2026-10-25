"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateReward = calculateReward;
exports.calculateRank = calculateRank;
exports.updateFeederRank = updateFeederRank;
exports.updateFeederStats = updateFeederStats;
exports.getXpToNextRank = getXpToNextRank;
const database_1 = __importDefault(require("../config/database"));
/**
 * 等级经验值系统服务
 */
// 等级经验值阈值
const RANK_XP_THRESHOLDS = {
    'F': 0,
    'E': 500, // 方案 §4.6: 500 XP
    'D': 2000, // 方案 §4.6: 2,000 XP
    'C': 5000, // 方案 §4.6: 5,000 XP
    'B': 15000, // 方案 §4.6: 15,000 XP
    'A': 50000, // 方案 §4.6: 50,000 XP
    'S': 150000 // 方案 §4.6: 150,000 XP
};
const RANK_ORDER = ['F', 'E', 'D', 'C', 'B', 'A', 'S'];
/**
 * 根据偏差计算奖励和经验值
 */
function calculateReward(baseReward, deviation, feederRank) {
    // 偏差容忍度
    if (deviation <= 0.05) {
        // 极度精准：全额奖励 + 额外 XP（方案 §4.6: +25 XP）
        return {
            reward: baseReward * 1.1,
            xp: 25
        };
    }
    else if (deviation <= 0.1) {
        // 精准：全额奖励
        return {
            reward: baseReward,
            xp: 20
        };
    }
    else if (deviation <= 0.3) {
        // 可接受：部分奖励
        return {
            reward: baseReward * 0.7,
            xp: 10
        };
    }
    else if (deviation <= 0.5) {
        // 警告：少量奖励
        return {
            reward: baseReward * 0.3,
            xp: 5,
            penaltyReason: 'deviation_warning'
        };
    }
    else if (deviation <= 1.0) {
        // 不合格：无奖励 + 扣 XP
        return {
            reward: 0,
            xp: -20,
            penaltyReason: 'deviation_unacceptable'
        };
    }
    else {
        // 严重偏差：惩罚
        return {
            reward: 0,
            xp: -50,
            penaltyReason: 'deviation_severe'
        };
    }
}
/**
 * 根据 XP 计算新等级
 */
function calculateRank(currentXp) {
    for (let i = RANK_ORDER.length - 1; i >= 0; i--) {
        const rank = RANK_ORDER[i];
        if (currentXp >= RANK_XP_THRESHOLDS[rank]) {
            return rank;
        }
    }
    return 'F';
}
/**
 * 更新喂价员经验值和等级
 */
async function updateFeederRank(feederId, xpChange) {
    const feeder = await database_1.default.feeder.findUnique({
        where: { id: feederId }
    });
    if (!feeder) {
        throw new Error('Feeder not found');
    }
    const oldRank = feeder.rank;
    const newXp = Math.max(0, feeder.xp + xpChange);
    const newRank = calculateRank(newXp);
    const oldRankIndex = RANK_ORDER.indexOf(oldRank);
    const newRankIndex = RANK_ORDER.indexOf(newRank);
    const rankUp = newRankIndex > oldRankIndex;
    const rankDown = newRankIndex < oldRankIndex;
    await database_1.default.feeder.update({
        where: { id: feederId },
        data: {
            xp: newXp,
            rank: newRank
        }
    });
    // 记录升降级日志
    if (rankUp) {
        console.log(`🎉 Feeder ${feederId} ranked up: ${oldRank} → ${newRank}`);
    }
    else if (rankDown) {
        console.log(`⚠️ Feeder ${feederId} ranked down: ${oldRank} → ${newRank}`);
    }
    return { newXp, newRank, rankUp, rankDown, oldRank };
}
/**
 * 更新喂价员统计数据
 */
async function updateFeederStats(feederId, deviation) {
    const feeder = await database_1.default.feeder.findUnique({
        where: { id: feederId }
    });
    if (!feeder)
        return;
    const newTotalFeeds = feeder.totalFeeds + 1;
    // 计算新的平均偏差
    const newAvgDeviation = (feeder.avgDeviation * feeder.totalFeeds + deviation) / newTotalFeeds;
    // 计算新的准确率 (偏差 < 0.3% 视为准确)
    const isAccurate = deviation <= 0.3;
    const accurateCount = feeder.accuracyRate * feeder.totalFeeds / 100;
    const newAccurateCount = isAccurate ? accurateCount + 1 : accurateCount;
    const newAccuracyRate = (newAccurateCount / newTotalFeeds) * 100;
    await database_1.default.feeder.update({
        where: { id: feederId },
        data: {
            totalFeeds: newTotalFeeds,
            avgDeviation: newAvgDeviation,
            accuracyRate: newAccuracyRate
        }
    });
}
/**
 * 获取下一等级所需经验
 */
function getXpToNextRank(currentXp, currentRank) {
    const currentIndex = RANK_ORDER.indexOf(currentRank);
    if (currentIndex >= RANK_ORDER.length - 1) {
        return 0; // 已是最高级
    }
    const nextRank = RANK_ORDER[currentIndex + 1];
    return RANK_XP_THRESHOLDS[nextRank] - currentXp;
}
//# sourceMappingURL=rank.service.js.map