"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const ethers_1 = require("ethers");
const database_1 = __importDefault(require("../config/database"));
const blockchain_service_1 = require("../services/blockchain.service");
const auth_middleware_1 = require("../middlewares/auth.middleware");
const index_1 = require("../index");
const router = (0, express_1.Router)();
router.post('/sync-stake', auth_middleware_1.requireAuth, async (req, res) => {
    try {
        const address = req.user.address.toLowerCase();
        const onChainStake = await (0, blockchain_service_1.getOnChainStake)(address);
        const feeder = await database_1.default.feeder.upsert({
            where: { address },
            create: { address, stakedAmount: onChainStake },
            update: { stakedAmount: onChainStake },
        });
        res.json({
            success: true,
            feeder: {
                id: feeder.id,
                address: feeder.address,
                stakedAmount: feeder.stakedAmount,
                onChainStake,
            },
        });
    }
    catch (error) {
        console.error('Sync stake error:', error);
        res.status(500).json({ error: 'Failed to sync stake' });
    }
});
router.post('/sync-nfts', auth_middleware_1.requireAuth, async (req, res) => {
    try {
        const address = req.user.address.toLowerCase();
        const feeder = await database_1.default.feeder.upsert({
            where: { address },
            create: { address },
            update: {},
        });
        const tokenIds = await (0, blockchain_service_1.getUserNFTLicenses)(address);
        for (const tokenId of tokenIds) {
            await database_1.default.feederLicense.upsert({
                where: { tokenId },
                create: {
                    tokenId,
                    name: `Feeder License #${tokenId}`,
                    tier: 'BRONZE',
                    maxRank: 'D',
                    dailyLimit: 30,
                    feeDiscount: 0,
                    ownerId: feeder.id,
                    ownerAddress: address,
                },
                update: {
                    ownerId: feeder.id,
                    ownerAddress: address,
                    lastTransferAt: new Date(),
                },
            });
        }
        const licenses = await database_1.default.feederLicense.findMany({
            where: { ownerAddress: address },
            orderBy: { tokenId: 'asc' },
        });
        res.json({ success: true, licenses, onChainTokenIds: tokenIds });
    }
    catch (error) {
        console.error('Sync NFTs error:', error);
        res.status(500).json({ error: 'Failed to sync NFTs' });
    }
});
router.post('/verify-nft', auth_middleware_1.requireAuth, async (req, res) => {
    try {
        const { tokenId } = req.body;
        const address = req.user.address;
        if (!tokenId)
            return res.status(400).json({ error: 'Token ID required' });
        const isOwner = await (0, blockchain_service_1.verifyNFTOwnership)(tokenId, address);
        res.json({ success: true, tokenId, address, isOwner });
    }
    catch (error) {
        console.error('Verify NFT error:', error);
        res.status(500).json({ error: 'Failed to verify NFT' });
    }
});
router.post('/submit-price', auth_middleware_1.requireAuth, async (req, res) => {
    try {
        const { orderId, priceHash } = req.body;
        const address = req.user.address;
        if (!orderId || !priceHash)
            return res.status(400).json({ error: 'orderId and priceHash required' });
        const feeder = await database_1.default.feeder.findUnique({ where: { address: address.toLowerCase() } });
        if (!feeder)
            return res.status(404).json({ error: 'Feeder not found' });
        const submission = await database_1.default.priceSubmission.findFirst({ where: { orderId, feederId: feeder.id } });
        if (!submission)
            return res.status(403).json({ error: 'Not authorized to submit for this order' });
        const txHash = await (0, blockchain_service_1.submitPriceHashOnChain)(orderId, priceHash);
        if (txHash) {
            await database_1.default.priceSubmission.update({
                where: { id: submission.id },
                data: { priceHash, commitTxHash: txHash, committedAt: new Date() },
            });
            index_1.io.emit('order:committed', { orderId, feederId: feeder.id, txHash });
        }
        res.json({
            success: true,
            txHash,
            message: txHash ? 'Price hash submitted on-chain' : 'On-chain submission skipped (contract not configured)',
        });
    }
    catch (error) {
        console.error('Submit price error:', error);
        res.status(500).json({ error: 'Failed to submit price' });
    }
});
router.post('/reveal-price', auth_middleware_1.requireAuth, async (req, res) => {
    try {
        const { orderId, price, salt } = req.body;
        const address = req.user.address;
        if (!orderId || !price || !salt)
            return res.status(400).json({ error: 'orderId, price, and salt required' });
        const feeder = await database_1.default.feeder.findUnique({ where: { address: address.toLowerCase() } });
        if (!feeder)
            return res.status(404).json({ error: 'Feeder not found' });
        const txHash = await (0, blockchain_service_1.revealPriceOnChain)(orderId, parseFloat(price), salt);
        if (txHash) {
            await database_1.default.priceSubmission.updateMany({
                where: { orderId, feederId: feeder.id },
                data: { revealedPrice: parseFloat(price), salt, revealTxHash: txHash, revealedAt: new Date() },
            });
            index_1.io.emit('order:revealed', { orderId, feederId: feeder.id, txHash });
        }
        res.json({
            success: true,
            txHash,
            message: txHash ? 'Price revealed on-chain' : 'On-chain reveal skipped (contract not configured)',
        });
    }
    catch (error) {
        console.error('Reveal price error:', error);
        res.status(500).json({ error: 'Failed to reveal price' });
    }
});
router.get('/feeder-info', auth_middleware_1.requireAuth, async (req, res) => {
    try {
        const address = req.user.address;
        const [onChainInfo, pendingReward, feedBalance, usdtBalance, nativeBalance, banned] = await Promise.all([
            (0, blockchain_service_1.getFeederOnChainInfo)(address),
            (0, blockchain_service_1.getPendingRewards)(address),
            (0, blockchain_service_1.getFeedBalance)(address),
            (0, blockchain_service_1.getUsdtBalance)(address),
            (0, blockchain_service_1.getNativeBalance)(address),
            (0, blockchain_service_1.isFeederBanned)(address),
        ]);
        res.json({
            success: true,
            chainData: {
                ...onChainInfo,
                pendingRewards: pendingReward,
                feedBalance,
                usdtBalance,
                nativeBalance,
                isBanned: banned,
            },
        });
    }
    catch (error) {
        console.error('Get feeder chain info error:', error);
        res.status(500).json({ error: 'Failed to get chain info' });
    }
});
router.get('/pending-rewards', auth_middleware_1.requireAuth, async (req, res) => {
    try {
        const address = req.user.address;
        const [pendingRewards, feedBalance, usdtBalance, nativeBalance] = await Promise.all([
            (0, blockchain_service_1.getPendingRewards)(address),
            (0, blockchain_service_1.getFeedBalance)(address),
            (0, blockchain_service_1.getUsdtBalance)(address),
            (0, blockchain_service_1.getNativeBalance)(address),
        ]);
        res.json({ success: true, pendingRewards, feedBalance, usdtBalance, nativeBalance });
    }
    catch (error) {
        console.error('Get pending rewards error:', error);
        res.status(500).json({ error: 'Failed to get pending rewards' });
    }
});
router.get('/feed-signing-context/:orderId', auth_middleware_1.requireAuth, async (req, res) => {
    try {
        const address = req.user.address.toLowerCase();
        const deadline = Math.floor(Date.now() / 1000) + 10 * 60;
        const ctx = await (0, blockchain_service_1.getFeedConsensusChainContext)(address);
        res.json({
            success: true,
            domain: {
                name: 'FeedEngine',
                version: '1',
                chainId: ctx.chainId,
                verifyingContract: ctx.verifyingContract,
            },
            orderId: req.params.orderId,
            orderIdBytes32: ethers_1.ethers.id(req.params.orderId),
            feeder: address,
            nonce: ctx.nonce,
            deadline: deadline.toString(),
        });
    }
    catch (error) {
        console.error('Get feed signing context error:', error);
        res.status(500).json({ error: error.message || 'Failed to get signing context' });
    }
});
router.get('/status', auth_middleware_1.optionalAuth, async (_req, res) => {
    try {
        res.json({
            success: true,
            status: {
                network: process.env.NODE_ENV === 'production' ? 'bsc-mainnet' : 'bsc-testnet',
                chainId: process.env.NODE_ENV === 'production' ? 56 : 97,
                rpcUrl: process.env.NODE_ENV === 'production' ? process.env.BSC_RPC_URL : process.env.BSC_TESTNET_RPC_URL,
                environment: process.env.NODE_ENV,
            },
        });
    }
    catch (error) {
        console.error('Get chain status error:', error);
        res.status(500).json({ error: 'Failed to get chain status' });
    }
});
router.get('/contracts', (_req, res) => {
    res.json({
        success: true,
        contracts: {
            FEED_TOKEN: blockchain_service_1.CONTRACT_ADDRESSES.FEED_TOKEN,
            FEEDER_LICENSE: blockchain_service_1.CONTRACT_ADDRESSES.FEEDER_LICENSE,
            FEED_CONSENSUS: blockchain_service_1.CONTRACT_ADDRESSES.FEED_CONSENSUS,
            REWARD_PENALTY: blockchain_service_1.CONTRACT_ADDRESSES.REWARD_PENALTY,
            FEED_ENGINE: blockchain_service_1.CONTRACT_ADDRESSES.FEED_ENGINE,
            USDT_TOKEN: blockchain_service_1.CONTRACT_ADDRESSES.USDT_TOKEN,
            PLATFORM_WALLET: process.env.PLATFORM_WALLET || '',
            DAO_TREASURY_WALLET: process.env.DAO_TREASURY_WALLET || '',
        },
        network: process.env.NODE_ENV === 'production' ? 'bsc-mainnet' : 'bsc-testnet',
    });
});
exports.default = router;
//# sourceMappingURL=chain.controller.js.map