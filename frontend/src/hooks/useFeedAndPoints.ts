import { useState, useCallback } from 'react';
import { Contract, JsonRpcProvider, parseUnits, formatUnits } from 'ethers';
import { useWalletContext } from '../context/WalletContext';
import { getContractAddresses, getTargetChainConfig, TARGET_CHAIN_ID } from '../contracts/config';
import { ERC20ABI, FeedProtocolABI, OptionsCoreABI, PointsManagerABI, VolumeBasedFeedABI } from '../contracts/abis';
import { assertSufficientTokenBalance, ensureReusableTokenAllowance, getMoneyActionErrorMessage } from '../utils/tokenFunding';
import { decodeFeedRequest } from '../utils/feedRequest';
import { SellerExerciseFeedError } from '../utils/exerciseSellerFeed';

const targetChain = getTargetChainConfig();
const targetReadProvider = new JsonRpcProvider(
    targetChain.rpcUrl,
    targetChain.chainId,
    { batchMaxCount: 1, staticNetwork: true },
);
const targetFallbackReadProviders = (targetChain.rpcFallbackUrls || []).map((rpcUrl) => new JsonRpcProvider(
    rpcUrl,
    targetChain.chainId,
    { batchMaxCount: 1, staticNetwork: true },
));

// Types
export interface FeedRequest {
    requestId: bigint;
    orderId: bigint;
    feedType: number;
    tier: number;
    deadline: bigint;
    createdAt: bigint;
    totalFeeders: bigint;
    submittedCount: bigint;
    finalPrice: bigint;
    finalized: boolean;
    requester?: string;
    failureReason?: string;
    // P2 新增字段
    exerciseDelay?: number;      // T+X 提前行权条件
    feedRule?: number;           // 喂价规则: 0=正常, 1=跟量成交
    suggestedPrice?: string;     // 跟量成交建议价格
}

export interface Feeder {
    feederAddress: string;
    stakedAmount: bigint;
    completedFeeds: bigint;
    rejectedFeeds: bigint;
    registeredAt: bigint;
    isActive: boolean;
    isBlacklisted: boolean;
}

export interface UserPoints {
    totalPoints: bigint;
    claimedPoints: bigint;
    availablePoints: bigint;
    lastUpdateTime: bigint;
}

export interface Airdrop {
    airdropId: bigint;
    totalNSTPool: bigint;
    startTime: bigint;
    endTime: bigint;
    snapshotTotalPoints: bigint;
    isFinalized: boolean;
}

// Feed Protocol Hook
export function useFeedProtocol() {
    const { provider, chainId, account } = useWalletContext();
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const getContract = useCallback(async () => {
        if (!provider || !chainId) return null;

        const addresses = getContractAddresses(chainId);
        if (!addresses.FeedProtocol) return null;

        const signer = await provider.getSigner();
        return new Contract(addresses.FeedProtocol, FeedProtocolABI, signer);
    }, [provider, chainId]);

    const getReadContract = useCallback(async () => {
        if (!chainId || chainId !== TARGET_CHAIN_ID) return null;

        const addresses = getContractAddresses(chainId);
        if (!addresses.FeedProtocol) return null;

        return new Contract(addresses.FeedProtocol, FeedProtocolABI, targetReadProvider);
    }, [chainId]);

    const readFeedWithFallback = useCallback(async <T,>(
        reader: (contract: Contract) => Promise<T>,
    ): Promise<T> => {
        if (!chainId || chainId !== TARGET_CHAIN_ID) throw new Error('Feed read network is unavailable');
        const addresses = getContractAddresses(chainId);
        if (!addresses.FeedProtocol) throw new Error('FeedProtocol address is not configured');

        let lastError: unknown;
        for (const readProvider of [targetReadProvider, ...targetFallbackReadProviders]) {
            try {
                const contract = new Contract(addresses.FeedProtocol, FeedProtocolABI, readProvider);
                return await reader(contract);
            } catch (error) {
                lastError = error;
            }
        }
        throw lastError instanceof Error ? lastError : new Error('Feed read failed on all RPC endpoints');
    }, [chainId]);

    // Get feed request
    const getFeedRequest = useCallback(async (requestId: number): Promise<FeedRequest | null> => {
        if (!Number.isSafeInteger(requestId) || requestId <= 0) return null;

        try {
            const request = await readFeedWithFallback((contract) => contract.getFeedRequest(requestId));
            let failureReason = '';
            try {
                failureReason = await readFeedWithFallback((contract) => contract.feedRequestFailureReason(requestId));
            } catch {
                failureReason = '';
            }
            return {
                ...decodeFeedRequest(request),
                failureReason,
            };
        } catch (err) {
            console.warn(`Feed request #${requestId} could not be read from the configured RPC endpoints.`);
            return null;
        }
    }, [readFeedWithFallback]);

    // Get pending (unfilled) feed requests
    const getPendingRequests = useCallback(async (): Promise<FeedRequest[]> => {
        const contract = await getReadContract();
        if (!contract) return [];

        try {
            const requests = await contract.getPendingRequests();
            return requests as FeedRequest[];
        } catch (err) {
            console.error('Failed to fetch pending requests:', err);
            return [];
        }
    }, [getReadContract]);

    // Get all feed requests with pagination
    const getAllFeedRequests = useCallback(async (offset: number = 0, limit: number = 50): Promise<FeedRequest[]> => {
        const contract = await getReadContract();
        if (!contract) return [];

        try {
            const requests = await contract.getAllFeedRequests(offset, limit);
            return requests as FeedRequest[];
        } catch (err) {
            console.error('Failed to fetch all feed requests:', err);
            return [];
        }
    }, [getReadContract]);

    // Get total request count
    const getTotalRequestCount = useCallback(async (): Promise<number> => {
        const contract = await getReadContract();
        if (!contract) return 0;

        try {
            const count = await contract.getTotalRequestCount();
            return Number(count);
        } catch (err) {
            console.error('Failed to get total request count:', err);
            return 0;
        }
    }, [getReadContract]);

    // Get feeder info
    const getFeederInfo = useCallback(async (address?: string): Promise<Feeder | null> => {
        const contract = await getReadContract();
        if (!contract) return null;

        try {
            const feeder = await contract.getFeeder(address || account);
            return feeder as Feeder;
        } catch (err) {
            console.error('Failed to fetch feeder info:', err);
            return null;
        }
    }, [getReadContract, account]);

    // Request feed (public function for MVP) - with USDT approval
    const requestFeed = useCallback(async (orderId: number, feedType: number, tier: number, guard?: { payer: string; beforeSubmit: () => Promise<void> }) => {
        if (!provider || !chainId) throw new Error('Provider not initialized');

        const addresses = getContractAddresses(chainId);
        const feedProtocolAddress = addresses.FeedProtocol;
        const usdtAddress = addresses.USDT;
        const optionsCoreAddress = addresses.OptionsCore;

        if (!feedProtocolAddress || !usdtAddress || !optionsCoreAddress) throw new Error('Contract addresses not found');

        setIsLoading(true);
        setError(null);

        try {
            const signer = await provider.getSigner(guard?.payer);

            // Get feed fee for the tier using getFeedFee
            const feedProtocol = new Contract(feedProtocolAddress, FeedProtocolABI, signer);
            const linkedOptionsCore = await feedProtocol.optionsCore();
            if (linkedOptionsCore.toLowerCase() !== optionsCoreAddress.toLowerCase()) {
                throw new Error(
                    `FeedProtocol is linked to ${linkedOptionsCore}, but frontend OptionsCore is ${optionsCoreAddress}. Please align contract addresses before requesting feed.`
                );
            }

            const feedFee = await feedProtocol.getFeedFee(tier);

            // Step 1: Initial feed is collected from both parties atomically.
            const usdtContract = new Contract(usdtAddress, ERC20ABI, signer);
            const owner = await signer.getAddress();
            const decimals = await usdtContract.decimals();
            if (feedType === 0) {
                const order = await new Contract(optionsCoreAddress, OptionsCoreABI, signer).getOrder(orderId);
                const perPartyFee = parseUnits('1.5', decimals);
                if (feedFee !== perPartyFee * 2n) throw new Error('初始喂价仅支持总费用 3 USDT 的 5/3 档位。');
                for (const party of [String(order.buyer), String(order.seller)]) {
                    await assertSufficientTokenBalance(usdtContract, party, perPartyFee, '初始喂价', decimals);
                    if (party.toLowerCase() === owner.toLowerCase()) {
                        await ensureReusableTokenAllowance(usdtContract, owner, feedProtocolAddress, perPartyFee);
                    } else if (await usdtContract.allowance(party, feedProtocolAddress) < perPartyFee) {
                        throw new Error('对手方尚未授权 1.5 USDT 初始喂价费，请对方在订单中完成授权后重试。');
                    }
                }
            } else {
                await assertSufficientTokenBalance(usdtContract, owner, feedFee, '发起喂价', decimals);
                await ensureReusableTokenAllowance(usdtContract, owner, feedProtocolAddress, feedFee);
            }

            // Step 2: Request feed
            await guard?.beforeSubmit();
            const tx = await feedProtocol.requestFeedPublic(orderId, feedType, tier);
            const receipt = await tx.wait();
            // Exercise checks the exact creation event; a second RPC read must
            // not turn an already confirmed, fee-bearing transaction into a retry.
            if (guard) return receipt;
            const requestIds = await feedProtocol.getOrderFeedRequests(orderId);
            if (!requestIds || requestIds.length === 0) {
                throw new Error(`Feed request transaction completed, but no FeedProtocol requestId was created for order #${orderId}.`);
            }
            return receipt;
        } catch (err) {
            const errorMsg = getMoneyActionErrorMessage(err, '发起喂价失败，请稍后重试。');
            setError(errorMsg);
            if (err instanceof SellerExerciseFeedError) throw err;
            throw new Error(errorMsg);
        } finally {
            setIsLoading(false);
        }
    }, [provider, chainId]);

    const authorizeInitialFeedFee = useCallback(async (feedRule: number) => {
        if (!provider || !chainId) throw new Error('请先连接钱包。');
        const addresses = getContractAddresses(chainId);
        const spender = feedRule === 1 ? addresses.VolumeBasedFeed : addresses.FeedProtocol;
        const signer = await provider.getSigner();
        const owner = await signer.getAddress();
        const usdt = new Contract(addresses.USDT, ERC20ABI, signer);
        const decimals = await usdt.decimals();
        const fee = parseUnits('1.5', decimals);
        await assertSufficientTokenBalance(usdt, owner, fee, '初始喂价授权', decimals);
        return ensureReusableTokenAllowance(usdt, owner, spender, fee);
    }, [provider, chainId]);

    // Register as feeder (with USDT approval)
    const registerFeeder = useCallback(async (stakeAmount: string) => {
        if (!provider || !chainId) throw new Error('Provider not initialized');

        const addresses = getContractAddresses(chainId);
        const feedProtocolAddress = addresses.FeedProtocol;
        const usdtAddress = addresses.USDT;

        if (!feedProtocolAddress || !usdtAddress) throw new Error('Contract addresses not found');

        setIsLoading(true);
        setError(null);

        try {
            const signer = await provider.getSigner();

            const usdtContract = new Contract(usdtAddress, ERC20ABI, signer);
            const owner = await signer.getAddress();
            const decimals = await usdtContract.decimals();
            const stakeAmountWei = parseUnits(stakeAmount, decimals);
            await assertSufficientTokenBalance(usdtContract, owner, stakeAmountWei, '注册喂价员', decimals);
            await ensureReusableTokenAllowance(usdtContract, owner, feedProtocolAddress, stakeAmountWei);

            // Step 2: Register as feeder
            const feedProtocol = new Contract(feedProtocolAddress, FeedProtocolABI, signer);
            const tx = await feedProtocol.registerFeeder(stakeAmountWei);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const errorMsg = getMoneyActionErrorMessage(err, '注册喂价员失败，请稍后重试。');
            setError(errorMsg);
            throw new Error(errorMsg);
        } finally {
            setIsLoading(false);
        }
    }, [provider, chainId]);

    // Submit feed
    const submitFeed = useCallback(async (requestId: number, price: string) => {
        const contract = await getContract();
        if (!contract) throw new Error('Contract not initialized');

        setIsLoading(true);
        setError(null);

        try {
            // Price uses 18 decimals for precision
            const tx = await contract.submitFeed(requestId, parseUnits(price, 18));
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Transaction failed');
            throw err;
        } finally {
            setIsLoading(false);
        }
    }, [getContract]);

    // Reject feed
    const rejectFeed = useCallback(async (requestId: number, reason: string) => {
        const contract = await getContract();
        if (!contract) throw new Error('Contract not initialized');

        setIsLoading(true);
        setError(null);

        try {
            const tx = await contract.rejectFeed(requestId, reason);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Transaction failed');
            throw err;
        } finally {
            setIsLoading(false);
        }
    }, [getContract]);

    // Get feed fee
    const getFeedFee = useCallback(async (tier: number): Promise<string> => {
        const contract = await getReadContract();
        if (!contract) return '0';

        try {
            const fee = await contract.getFeedFee(tier);
            return formatUnits(fee, 18); // USDT 18 decimals (项目统一标准)
        } catch (err) {
            console.error('Failed to get feed fee:', err);
            return '0';
        }
    }, [getReadContract]);

    // Get feed requests for a specific order
    const getOrderFeedRequests = useCallback(async (orderId: number): Promise<number[]> => {
        if (!Number.isSafeInteger(orderId) || orderId <= 0) return [];

        try {
            const requestIds = await readFeedWithFallback((contract) => contract.getOrderFeedRequests(orderId));
            return (requestIds as bigint[])
                .map((id) => Number(id))
                .filter((id) => Number.isSafeInteger(id) && id > 0);
        } catch (err) {
            console.warn(`Feed request ids for order #${orderId} could not be read from the configured RPC endpoints.`);
            return [];
        }
    }, [readFeedWithFallback]);

    // Check if initial feed is completed for an order
    const checkInitialFeedCompleted = useCallback(async (orderId: number): Promise<{
        completed: boolean;
        finalPrice: bigint;
    }> => {
        const requestIds = await getOrderFeedRequests(orderId);
        if (requestIds.length === 0) {
            return { completed: false, finalPrice: 0n };
        }

        // 检查最新的喂价请求
        const latestRequestId = Math.max(...requestIds);
        const request = await getFeedRequest(latestRequestId);

        if (request && request.finalized) {
            return { completed: true, finalPrice: request.finalPrice };
        }

        return { completed: false, finalPrice: 0n };
    }, [getOrderFeedRequests, getFeedRequest]);

    return {
        isLoading,
        error,
        getFeedRequest,
        getPendingRequests,
        getAllFeedRequests,
        getTotalRequestCount,
        getFeederInfo,
        requestFeed,
        authorizeInitialFeedFee,
        registerFeeder,
        submitFeed,
        rejectFeed,
        getFeedFee,
        getOrderFeedRequests,
        checkInitialFeedCompleted,
    };
}

// Points Manager Hook
export function usePoints() {
    const { provider, chainId, account, isConnected } = useWalletContext();
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [userPoints, setUserPoints] = useState<UserPoints | null>(null);

    const getContract = useCallback(async () => {
        if (!provider || !chainId) return null;

        const addresses = getContractAddresses(chainId);
        if (!addresses.PointsManager) return null;

        const signer = await provider.getSigner();
        return new Contract(addresses.PointsManager, PointsManagerABI, signer);
    }, [provider, chainId]);

    // Fetch user points
    const fetchUserPoints = useCallback(async () => {
        const contract = await getContract();
        if (!contract || !account) return;

        try {
            const points = await contract.getUserPoints(account);
            setUserPoints({
                totalPoints: points.totalPoints,
                claimedPoints: points.claimedPoints,
                availablePoints: points.availablePoints,
                lastUpdateTime: points.lastUpdateTime,
            });
        } catch (err) {
            console.error('Failed to fetch user points:', err);
        }
    }, [getContract, account]);

    // Get current airdrop config
    const getCurrentAirdrop = useCallback(async () => {
        const contract = await getContract();
        if (!contract) return null;

        try {
            const airdrop = await contract.getCurrentAirdrop();
            return {
                totalPool: airdrop.totalPool,
                startTime: Number(airdrop.startTime),
                endTime: Number(airdrop.endTime),
                totalPointsSnapshot: airdrop.totalPointsSnapshot,
                isActive: airdrop.isActive,
                airdropId: Number(airdrop.airdropId),
            };
        } catch (err) {
            console.error('Failed to fetch current airdrop:', err);
            return null;
        }
    }, [getContract]);

    // Calculate claimable NST
    const calculateClaimableNST = useCallback(async (): Promise<string> => {
        const contract = await getContract();
        if (!contract || !account) return '0';

        try {
            const amount = await contract.getClaimableAirdrop(account);
            return formatUnits(amount, 18);
        } catch (err) {
            console.error('Failed to calculate claimable NST:', err);
            return '0';
        }
    }, [getContract, account]);

    // Claim airdrop
    const claimAirdrop = useCallback(async () => {
        const contract = await getContract();
        if (!contract) throw new Error('Contract not initialized');

        setIsLoading(true);
        setError(null);

        try {
            const tx = await contract.claimAirdrop();
            const receipt = await tx.wait();
            await fetchUserPoints(); // Refresh points after claiming
            return receipt;
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Transaction failed');
            throw err;
        } finally {
            setIsLoading(false);
        }
    }, [getContract, fetchUserPoints]);

    // Get current airdrop ID (airdrop counter)
    const getCurrentAirdropId = useCallback(async (): Promise<number> => {
        const contract = await getContract();
        if (!contract) return 0;

        try {
            const id = await contract.airdropCounter();
            return Number(id);
        } catch (err) {
            console.error('Failed to get current airdrop ID:', err);
            return 0;
        }
    }, [getContract]);

    // 积分历史记录类型
    interface PointsHistoryItem {
        type: string;
        source: string;
        points: string;
        status: 'CONFIRMED';
        time: string;
        txHash: string;
    }

    const getPointsHistory = useCallback(async (_maxBlocks: number = 10000): Promise<PointsHistoryItem[]> => {
        // Historical events are supplied by the backend/indexer; browsers must not scan chain logs.
        return [];
    }, []);

    return {
        isLoading,
        error,
        userPoints,
        isConnected,
        fetchUserPoints,
        getCurrentAirdrop,
        calculateClaimableNST,
        claimAirdrop,
        getCurrentAirdropId,
        getPointsHistory,
    };
}

// ==================== 跟量成交喂价 Hook ====================

// 跟量成交喂价请求状态常量
export const VolumeBasedFeedStatus = {
    Pending: 0,
    Approved: 1,
    Rejected: 2,
    Modified: 3,
    Expired: 4,
    Finalized: 5,
} as const;
export type VolumeBasedFeedStatus = typeof VolumeBasedFeedStatus[keyof typeof VolumeBasedFeedStatus];

// 拒绝原因常量
export const RejectReason = {
    T_PLUS_X_NOT_MET: 0,
    NO_TRADING_VOLUME: 1,
    MARKET_CLOSED: 2,
    PRICE_NOT_AVAILABLE: 3,
    PRICE_UNREASONABLE: 4,
    OTHER: 5,
} as const;
export type RejectReason = typeof RejectReason[keyof typeof RejectReason];

// 拒绝原因标签
export const REJECT_REASON_LABELS: Record<RejectReason, string> = {
    [RejectReason.T_PLUS_X_NOT_MET]: '不符合T+X行权条件',
    [RejectReason.NO_TRADING_VOLUME]: '跟量成交无成交量',
    [RejectReason.MARKET_CLOSED]: '市场休市',
    [RejectReason.PRICE_NOT_AVAILABLE]: '无法获取价格',
    [RejectReason.PRICE_UNREASONABLE]: '价格不合理',
    [RejectReason.OTHER]: '其他原因',
};

export interface VolumeBasedFeedRequest {
    requestId: bigint;
    orderId: bigint;
    seller: string;
    suggestedPrice: bigint;
    priceEvidence: string;
    submittedAt: bigint;
    deadline: bigint;
    isVerified: boolean;
    verifiedBy: string;
    finalPrice: bigint;
    status: VolumeBasedFeedStatus;
    rejectReason: RejectReason;
    rejectDescription: string;
    feedType: number;
    isInitialFeed: boolean;
}

export function useVolumeBasedFeed() {
    const { provider, chainId } = useWalletContext();
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const getContract = useCallback(async (payer?: string) => {
        if (!provider || !chainId) return null;

        const addresses = getContractAddresses(chainId);
        if (!addresses.VolumeBasedFeed) return null;

        const signer = await provider.getSigner(payer);
        return new Contract(addresses.VolumeBasedFeed, VolumeBasedFeedABI, signer);
    }, [provider, chainId]);

    const getReadContract = useCallback(async () => {
        if (!chainId || chainId !== TARGET_CHAIN_ID) return null;

        const addresses = getContractAddresses(chainId);
        if (!addresses.VolumeBasedFeed) return null;

        return new Contract(addresses.VolumeBasedFeed, VolumeBasedFeedABI, targetReadProvider);
    }, [chainId]);

    /**
     * 获取跟量成交喂价请求详情
     */
    const getVolumeRequest = useCallback(async (requestId: number): Promise<VolumeBasedFeedRequest | null> => {
        const contract = await getReadContract();
        if (!contract) return null;

        try {
            const request = await contract.getRequest(requestId);
            return request as VolumeBasedFeedRequest;
        } catch (err) {
            console.error('Failed to fetch volume-based feed request:', err);
            return null;
        }
    }, [getReadContract]);

    /**
     * 获取订单的所有跟量成交请求ID
     */
    const getOrderVolumeRequests = useCallback(async (orderId: number): Promise<number[]> => {
        const contract = await getReadContract();
        if (!contract) return [];

        try {
            const requestIds = await contract.getOrderVolumeRequests(orderId);
            return requestIds.map((id: bigint) => Number(id));
        } catch (err) {
            console.error('Failed to fetch order volume requests:', err);
            return [];
        }
    }, [getReadContract]);

    /**
     * 卖方提交建议价格（发起跟量成交喂价）
     * @param orderId 订单ID
     * @param suggestedPrice 建议成交价格（字符串，如 "2100.50"）
     * @param priceEvidence 价格依据说明
     * @param feedType 喂价类型（0=Initial, 1=Dynamic, 2=Final）
     * @param isInitialFeed 是否为期初喂价
     */
    const submitSuggestedPrice = useCallback(async (
        orderId: number,
        suggestedPrice: string,
        priceEvidence: string,
        feedType: number,
        isInitialFeed: boolean,
        payer?: string
    ) => {
        const contract = await getContract(payer);
        if (!contract) throw new Error('VolumeBasedFeed contract not initialized');

        setIsLoading(true);
        setError(null);

        try {
            if (feedType === 0) {
                const addresses = getContractAddresses(chainId!);
                const signer = await provider!.getSigner();
                const owner = await signer.getAddress();
                const usdt = new Contract(addresses.USDT, ERC20ABI, signer);
                const order = await new Contract(addresses.OptionsCore, OptionsCoreABI, signer).getOrder(orderId);
                const perPartyFee = parseUnits('1.5', await usdt.decimals());
                for (const party of [String(order.buyer), String(order.seller)]) {
                    await assertSufficientTokenBalance(usdt, party, perPartyFee, '初始喂价', await usdt.decimals());
                    if (party.toLowerCase() === owner.toLowerCase()) {
                        await ensureReusableTokenAllowance(usdt, owner, addresses.VolumeBasedFeed, perPartyFee);
                    } else if (await usdt.allowance(party, addresses.VolumeBasedFeed) < perPartyFee) {
                        throw new Error('对手方尚未授权 1.5 USDT 初始喂价费，请对方在订单中完成授权后重试。');
                    }
                }
            }
            const tx = await contract.submitSuggestedPrice(
                orderId,
                parseUnits(suggestedPrice, 18),
                priceEvidence,
                feedType,
                isInitialFeed
            );
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Submit suggested price failed';
            setError(message);
            throw err;
        } finally {
            setIsLoading(false);
        }
    }, [getContract]);

    /**
     * 喂价员确认使用卖方建议价格
     */
    const approvePrice = useCallback(async (requestId: number) => {
        const contract = await getContract();
        if (!contract) throw new Error('Contract not initialized');

        setIsLoading(true);
        setError(null);

        try {
            const tx = await contract.approvePrice(requestId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Approve price failed';
            setError(message);
            throw err;
        } finally {
            setIsLoading(false);
        }
    }, [getContract]);

    /**
     * 喂价员修正价格
     */
    const modifyPrice = useCallback(async (requestId: number, modifiedPrice: string, reason: string) => {
        const contract = await getContract();
        if (!contract) throw new Error('Contract not initialized');

        setIsLoading(true);
        setError(null);

        try {
            // 价格使用 18 位精度
            const tx = await contract.modifyPrice(requestId, parseUnits(modifiedPrice, 18), reason);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Modify price failed';
            setError(message);
            throw err;
        } finally {
            setIsLoading(false);
        }
    }, [getContract]);

    /**
     * 喂价员拒绝喂价
     */
    const rejectPrice = useCallback(async (requestId: number, reason: RejectReason, description: string) => {
        const contract = await getContract();
        if (!contract) throw new Error('Contract not initialized');

        setIsLoading(true);
        setError(null);

        try {
            const tx = await contract.rejectPrice(requestId, reason, description);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Reject price failed';
            setError(message);
            throw err;
        } finally {
            setIsLoading(false);
        }
    }, [getContract]);

    /**
     * 获取请求最终价格
     */
    const getFinalPrice = useCallback(async (requestId: number): Promise<{ price: string; isValid: boolean }> => {
        const contract = await getReadContract();
        if (!contract) return { price: '0', isValid: false };

        try {
            const [price, isValid] = await contract.getFinalPrice(requestId);
            return { price: formatUnits(price, 18), isValid };
        } catch (err) {
            console.error('Failed to get final price:', err);
            return { price: '0', isValid: false };
        }
    }, [getReadContract]);

    return {
        isLoading,
        error,
        submitSuggestedPrice,
        getVolumeRequest,
        getOrderVolumeRequests,
        approvePrice,
        modifyPrice,
        rejectPrice,
        getFinalPrice,
    };
}
