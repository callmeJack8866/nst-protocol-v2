import { Router, Request, Response } from 'express';
import prisma from '../config/database';
import { ethers } from 'ethers';
import { CONTRACT_ADDRESSES } from '../services/blockchain.service';

const router = Router();

// 质押要求配置
const STAKE_REQUIREMENTS: Record<string, { minStake: number; dailyLimit: number }> = {
    'F': { minStake: 100, dailyLimit: 10 },
    'E': { minStake: 500, dailyLimit: 20 },
    'D': { minStake: 1000, dailyLimit: 30 },
    'C': { minStake: 2500, dailyLimit: 50 },
    'B': { minStake: 5000, dailyLimit: 80 },
    'A': { minStake: 10000, dailyLimit: 120 },
    'S': { minStake: 25000, dailyLimit: Infinity }
};

// 解锁冷却期（30天）
const UNLOCK_COOLDOWN_DAYS = 30;

const TRANSFER_TOPIC = ethers.id('Transfer(address,address,uint256)');

function getRpcUrl(): string {
    return process.env.NODE_ENV === 'production'
        ? (process.env.BSC_RPC_URL || '')
        : (process.env.BSC_TESTNET_RPC_URL || process.env.BSC_RPC_URL || '');
}

async function verifyStakeTransaction(input: {
    txHash: string;
    address: string;
    stakeType: string;
    amount?: number;
    nftTokenId?: string;
}): Promise<{ ok: boolean; error?: string; blockNumber?: number }> {
    if (process.env.ALLOW_UNVERIFIED_STAKE_TX === 'true') {
        return { ok: true };
    }

    const rpcUrl = getRpcUrl();
    if (!rpcUrl) return { ok: false, error: 'RPC URL not configured for stake verification' };

    const provider = new ethers.JsonRpcProvider(rpcUrl);
    try {
        const [tx, receipt] = await Promise.all([
            provider.getTransaction(input.txHash),
            provider.getTransactionReceipt(input.txHash),
        ]);

        if (!tx || !receipt) return { ok: false, error: 'Stake transaction not found or not confirmed' };
        if (receipt.status !== 1) return { ok: false, error: 'Stake transaction failed on-chain' };
        if (tx.from.toLowerCase() !== input.address.toLowerCase()) return { ok: false, error: 'Stake transaction sender mismatch' };

        const expectedToken = input.stakeType === 'FEED'
            ? CONTRACT_ADDRESSES.FEED_TOKEN
            : input.stakeType === 'USDT'
                ? CONTRACT_ADDRESSES.USDT_TOKEN
                : CONTRACT_ADDRESSES.FEEDER_LICENSE;
        const allowedTargets = [
            CONTRACT_ADDRESSES.FEED_ENGINE,
            CONTRACT_ADDRESSES.FEEDER_LICENSE,
            CONTRACT_ADDRESSES.FEED_TOKEN,
            CONTRACT_ADDRESSES.USDT_TOKEN,
            process.env.PLATFORM_WALLET,
        ].filter(Boolean).map((value) => value!.toLowerCase());

        if (input.stakeType === 'NFT') {
            if (!expectedToken) return { ok: false, error: 'License NFT contract not configured' };
            const nftLog = receipt.logs.find((log) => {
                if (log.address.toLowerCase() !== expectedToken.toLowerCase()) return false;
                if (log.topics[0] !== TRANSFER_TOPIC || log.topics.length < 4) return false;
                const from = ethers.getAddress(`0x${log.topics[1].slice(26)}`).toLowerCase();
                const to = ethers.getAddress(`0x${log.topics[2].slice(26)}`).toLowerCase();
                const tokenId = BigInt(log.topics[3]).toString();
                return from === input.address.toLowerCase()
                    && allowedTargets.includes(to)
                    && (!input.nftTokenId || tokenId === String(input.nftTokenId));
            });
            if (nftLog) return { ok: true, blockNumber: receipt.blockNumber };
            return { ok: false, error: 'NFT stake transaction does not transfer the license to a FeedEngine target' };
        }

        if (!expectedToken) return { ok: false, error: `${input.stakeType} token contract not configured` };
        const expectedValue = ethers.parseUnits(String(input.amount || 0), 18);
        const tokenLog = receipt.logs.find((log) => {
            if (log.address.toLowerCase() !== expectedToken.toLowerCase()) return false;
            if (log.topics[0] !== TRANSFER_TOPIC || log.topics.length < 3) return false;
            const from = ethers.getAddress(`0x${log.topics[1].slice(26)}`).toLowerCase();
            const to = ethers.getAddress(`0x${log.topics[2].slice(26)}`).toLowerCase();
            const value = BigInt(log.data);
            return from === input.address.toLowerCase() && allowedTargets.includes(to) && value >= expectedValue;
        });

        if (tokenLog) return { ok: true, blockNumber: receipt.blockNumber };

        return { ok: false, error: 'Stake transaction does not transfer to a FeedEngine target' };
    } finally {
        provider.destroy();
    }
}

async function verifyWithdrawTransaction(txHash: string, address: string): Promise<{ ok: boolean; error?: string }> {
    if (process.env.ALLOW_UNVERIFIED_STAKE_TX === 'true') {
        return { ok: true };
    }
    const rpcUrl = getRpcUrl();
    if (!rpcUrl) return { ok: false, error: 'RPC URL not configured for withdraw verification' };

    const provider = new ethers.JsonRpcProvider(rpcUrl);
    try {
        const [tx, receipt] = await Promise.all([
            provider.getTransaction(txHash),
            provider.getTransactionReceipt(txHash),
        ]);
        if (!tx || !receipt) return { ok: false, error: 'Withdraw transaction not found or not confirmed' };
        if (receipt.status !== 1) return { ok: false, error: 'Withdraw transaction failed on-chain' };
        if (tx.from.toLowerCase() !== address.toLowerCase()) return { ok: false, error: 'Withdraw transaction sender mismatch' };
        return { ok: true };
    } finally {
        provider.destroy();
    }
}

/**
 * GET /api/staking/info
 * 获取当前用户的质押信息
 */
router.get('/info', async (req: Request, res: Response) => {
    try {
        const address = req.headers['x-wallet-address'] as string;

        if (!address) {
            return res.status(401).json({ error: 'Not authenticated' });
        }

        const feeder = await prisma.feeder.findUnique({
            where: { address: address.toLowerCase() },
            include: {
                stakeRecords: {
                    orderBy: { createdAt: 'desc' }
                }
            }
        });

        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }

        // 计算总质押金额
        const activeStakes = feeder.stakeRecords.filter(s => s.status === 'ACTIVE');
        const totalStaked = activeStakes.reduce((sum, s) => sum + s.amount, 0);

        // 获取当前等级要求
        const currentRequirement = STAKE_REQUIREMENTS[feeder.rank];
        const nextRank = getNextRank(feeder.rank);
        const nextRequirement = nextRank ? STAKE_REQUIREMENTS[nextRank] : null;

        res.json({
            success: true,
            staking: {
                currentStake: totalStaked,
                stakeType: feeder.stakeType,
                nftLicenseId: feeder.nftLicenseId,
                rank: feeder.rank,
                requirement: currentRequirement,
                nextRankRequirement: nextRequirement ? {
                    rank: nextRank,
                    minStake: nextRequirement.minStake,
                    additionalNeeded: Math.max(0, nextRequirement.minStake - totalStaked)
                } : null,
                records: feeder.stakeRecords
            }
        });
    } catch (error) {
        console.error('Get staking info error:', error);
        res.status(500).json({ error: 'Failed to get staking info' });
    }
});

/**
 * POST /api/staking/stake
 * 质押代币/NFT
 */
router.post('/stake', async (req: Request, res: Response) => {
    try {
        const { stakeType, amount, nftTokenId, txHash } = req.body;
        const address = req.headers['x-wallet-address'] as string;

        if (!address || !stakeType || !txHash) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        if (!['FEED', 'USDT', 'NFT'].includes(stakeType)) {
            return res.status(400).json({ error: 'Invalid stake type' });
        }

        if (stakeType !== 'NFT' && (!amount || amount <= 0)) {
            return res.status(400).json({ error: 'Invalid amount' });
        }

        if (stakeType === 'NFT' && !nftTokenId) {
            return res.status(400).json({ error: 'NFT token ID required' });
        }

        const feeder = await prisma.feeder.findUnique({
            where: { address: address.toLowerCase() }
        });

        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }

        const verifiedTx = await verifyStakeTransaction({
            txHash,
            address: address.toLowerCase(),
            stakeType,
            amount: stakeType === 'NFT' ? undefined : parseFloat(amount),
            nftTokenId
        });
        if (!verifiedTx.ok) {
            return res.status(400).json({ error: verifiedTx.error || 'Stake transaction verification failed' });
        }

        // 创建质押记录
        const stakeRecord = await prisma.stakeRecord.create({
            data: {
                feederId: feeder.id,
                stakeType,
                amount: stakeType === 'NFT' ? 0 : parseFloat(amount),
                nftTokenId: stakeType === 'NFT' ? nftTokenId : null,
                txHash,
                blockNumber: verifiedTx.blockNumber || null,
                status: 'ACTIVE'
            }
        });

        // 更新喂价员质押信息
        const newStakedAmount = feeder.stakedAmount + (stakeType === 'NFT' ? 0 : parseFloat(amount));
        await prisma.feeder.update({
            where: { id: feeder.id },
            data: {
                stakedAmount: newStakedAmount,
                stakeType,
                nftLicenseId: stakeType === 'NFT' ? nftTokenId : feeder.nftLicenseId
            }
        });

        // 如果是 NFT 质押，更新 NFT 状态
        if (stakeType === 'NFT') {
            await prisma.feederLicense.updateMany({
                where: { tokenId: nftTokenId },
                data: {
                    isStaked: true,
                    stakedBy: feeder.id
                }
            });
        }

        res.json({ success: true, record: stakeRecord });
    } catch (error) {
        console.error('Stake error:', error);
        res.status(500).json({ error: 'Failed to stake' });
    }
});

/**
 * POST /api/staking/request-unlock
 * 申请解锁质押（开始 30 天冷却期）
 */
router.post('/request-unlock', async (req: Request, res: Response) => {
    try {
        const { recordId } = req.body;
        const address = req.headers['x-wallet-address'] as string;

        if (!address || !recordId) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        const feeder = await prisma.feeder.findUnique({
            where: { address: address.toLowerCase() }
        });

        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }

        const record = await prisma.stakeRecord.findUnique({
            where: { id: recordId }
        });

        if (!record || record.feederId !== feeder.id) {
            return res.status(404).json({ error: 'Stake record not found' });
        }

        if (record.status !== 'ACTIVE') {
            return res.status(400).json({ error: 'Stake is not active' });
        }

        // 计算解锁后剩余质押
        const remainingStake = feeder.stakedAmount - record.amount;
        const minRequired = STAKE_REQUIREMENTS[feeder.rank]?.minStake || 0;

        if (remainingStake < minRequired) {
            return res.status(400).json({
                error: 'Cannot unlock: remaining stake would be below minimum requirement',
                minRequired,
                remainingAfterUnlock: remainingStake
            });
        }

        // 设置解锁时间
        const unlockAvailableAt = new Date();
        unlockAvailableAt.setDate(unlockAvailableAt.getDate() + UNLOCK_COOLDOWN_DAYS);

        const updated = await prisma.stakeRecord.update({
            where: { id: recordId },
            data: {
                status: 'UNLOCKING',
                unlockRequestedAt: new Date(),
                unlockAvailableAt
            }
        });

        res.json({
            success: true,
            record: updated,
            message: `Unlock requested. Available for withdrawal on ${unlockAvailableAt.toISOString()}`
        });
    } catch (error) {
        console.error('Request unlock error:', error);
        res.status(500).json({ error: 'Failed to request unlock' });
    }
});

/**
 * POST /api/staking/withdraw
 * 提取已解锁的质押
 */
router.post('/withdraw', async (req: Request, res: Response) => {
    try {
        const { recordId, txHash } = req.body;
        const address = req.headers['x-wallet-address'] as string;

        if (!address || !recordId || !txHash) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        const feeder = await prisma.feeder.findUnique({
            where: { address: address.toLowerCase() }
        });

        if (!feeder) {
            return res.status(404).json({ error: 'Feeder not found' });
        }

        const record = await prisma.stakeRecord.findUnique({
            where: { id: recordId }
        });

        if (!record || record.feederId !== feeder.id) {
            return res.status(404).json({ error: 'Stake record not found' });
        }

        if (record.status !== 'UNLOCKING') {
            return res.status(400).json({ error: 'Stake is not in unlocking status' });
        }

        // 检查冷却期是否结束
        if (record.unlockAvailableAt && new Date() < record.unlockAvailableAt) {
            return res.status(400).json({
                error: 'Cooldown period not ended',
                availableAt: record.unlockAvailableAt
            });
        }

        const verifiedTx = await verifyWithdrawTransaction(txHash, address.toLowerCase());
        if (!verifiedTx.ok) {
            return res.status(400).json({ error: verifiedTx.error || 'Withdraw transaction verification failed' });
        }

        // 更新记录
        const updated = await prisma.stakeRecord.update({
            where: { id: recordId },
            data: {
                status: 'WITHDRAWN',
                withdrawnAt: new Date(),
                withdrawTxHash: txHash
            }
        });

        // 更新喂价员质押总额
        await prisma.feeder.update({
            where: { id: feeder.id },
            data: {
                stakedAmount: { decrement: record.amount }
            }
        });

        // 如果是 NFT，释放 NFT
        if (record.stakeType === 'NFT' && record.nftTokenId) {
            await prisma.feederLicense.updateMany({
                where: { tokenId: record.nftTokenId },
                data: {
                    isStaked: false,
                    stakedBy: null
                }
            });
        }

        res.json({ success: true, record: updated });
    } catch (error) {
        console.error('Withdraw error:', error);
        res.status(500).json({ error: 'Failed to withdraw' });
    }
});

/**
 * GET /api/staking/licenses
 * 获取可用的 NFT 执照列表
 */
router.get('/licenses', async (req: Request, res: Response) => {
    try {
        const address = req.headers['x-wallet-address'] as string;

        const where: any = {};
        if (address) {
            where.ownerAddress = address.toLowerCase();
        }

        const licenses = await prisma.feederLicense.findMany({
            where,
            orderBy: { tier: 'asc' }
        });

        res.json({ success: true, licenses });
    } catch (error) {
        console.error('Get licenses error:', error);
        res.status(500).json({ error: 'Failed to get licenses' });
    }
});

/**
 * GET /api/staking/requirements
 * 获取各等级质押要求
 */
router.get('/requirements', async (req: Request, res: Response) => {
    res.json({
        success: true,
        requirements: STAKE_REQUIREMENTS,
        unlockCooldownDays: UNLOCK_COOLDOWN_DAYS
    });
});

/**
 * 获取下一等级
 */
function getNextRank(currentRank: string): string | null {
    const ranks = ['F', 'E', 'D', 'C', 'B', 'A', 'S'];
    const currentIndex = ranks.indexOf(currentRank);
    if (currentIndex < ranks.length - 1) {
        return ranks[currentIndex + 1];
    }
    return null;
}

export default router;
