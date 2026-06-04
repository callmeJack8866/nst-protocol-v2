import { useState, useCallback } from 'react';
import { Contract, parseUnits } from 'ethers';
import { useWalletContext } from '../context/WalletContext';
import { getContractAddresses, getTargetChainConfig, TARGET_CHAIN_ID } from '../contracts/config';
import { ERC20ABI, OptionsCoreABI, OptionsSettlementABI, SettlementConfirmationABI } from '../contracts/abis';
import { isBuyerRfqOpenForMarket, isSellerOrderOpenForMarket } from '../utils/marketLifecycle';

const readResultField = (value: any, key: string, index: number) => {
    if (value?.[key] !== undefined && value?.[key] !== null) return value[key];
    if (typeof value?.getValue === 'function') {
        try {
            const named = value.getValue(key);
            if (named !== undefined && named !== null) return named;
        } catch {
            // Some ethers Results only expose tuple indexes for older ABI names.
        }
    }
    return value?.[index];
};

const readResultNumber = (value: any, key: string, index: number) => Number(readResultField(value, key, index) || 0);
const readResultBigInt = (value: any, key: string, index: number) => BigInt((readResultField(value, key, index) || 0n).toString());
const readResultAddress = (value: any, key: string, index: number) => String(readResultField(value, key, index) || '');
const readResultText = (value: any, key: string, index: number) => String(readResultField(value, key, index) || '');

// Re-export the wallet context hook for backwards compatibility
export { useWalletContext as useWallet } from '../context/WalletContext';

// USDT Operations Hook
export function useUSDT() {
    const { account, usdt } = useWalletContext();
    const [balance, setBalance] = useState<bigint>(0n);
    const [allowance, setAllowance] = useState<bigint>(0n);
    const [loading, setLoading] = useState(false);

    const fetchBalance = useCallback(async () => {
        if (!usdt || !account) return;
        try {
            const bal = await usdt.balanceOf(account);
            setBalance(bal);
        } catch (err) {
            console.error('Fetch balance error:', err);
        }
    }, [usdt, account]);

    const fetchAllowance = useCallback(async (spender: string) => {
        if (!usdt || !account) return 0n;
        try {
            const allow = await usdt.allowance(account, spender);
            setAllowance(allow);
            return allow;
        } catch (err) {
            console.error('Fetch allowance error:', err);
            return 0n;
        }
    }, [usdt, account]);

    const approve = useCallback(async (spender: string, amount: bigint) => {
        if (!usdt) throw new Error('USDT contract not initialized');
        setLoading(true);
        try {
            const tx = await usdt.approve(spender, amount);
            await tx.wait();
            await fetchAllowance(spender);
        } finally {
            setLoading(false);
        }
    }, [usdt, fetchAllowance]);

    return { balance, allowance, approve, fetchBalance, fetchAllowance, loading };
}

// Options Core Operations Hook
export function useOptions() {
    const { account, chainId, provider, optionsCore, optionsSettlement, usdt, isConnected } = useWalletContext();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const getOptionsCoreAddress = useCallback(() => {
        if (!chainId) return '';
        const rawAddress = getContractAddresses(chainId).OptionsCore;
        return rawAddress ? rawAddress.toLowerCase() : '';
    }, [chainId]);

    /**
     * 鑾峰彇 VaultManager 鍚堢害鍦板潃
     * @dev 璧勯噾鎿嶄綔锛堝垱寤?鎶ヤ环/鎺ュ崟锛夐渶瑕?approve 缁?VaultManager
     */
    const getVaultManagerAddress = useCallback(() => {
        if (!chainId) return '';
        const rawAddress = getContractAddresses(chainId).VaultManager;
        return rawAddress ? rawAddress.toLowerCase() : '';
    }, [chainId]);

    const getRuntimeContracts = useCallback(async () => {
        if (!provider || !chainId || !account) {
            throw new Error('钱包已连接但合约还未初始化，请刷新页面或重新连接钱包。');
        }
        if (chainId !== TARGET_CHAIN_ID) {
            const targetChain = getTargetChainConfig();
            throw new Error(`当前钱包链 ID 为 ${chainId}，NST 当前部署在 ${targetChain.name} (${TARGET_CHAIN_ID})，请切换钱包网络后重试。`);
        }

        const signer = await provider.getSigner();
        const addresses = getContractAddresses(TARGET_CHAIN_ID);
        const activeOptionsCore = optionsCore ?? (
            addresses.OptionsCore ? new Contract(addresses.OptionsCore.toLowerCase(), OptionsCoreABI, signer) : null
        );
        const activeOptionsSettlement = optionsSettlement ?? (
            addresses.OptionsSettlement ? new Contract(addresses.OptionsSettlement.toLowerCase(), OptionsSettlementABI, signer) : null
        );
        const activeSettlementConfirmation = addresses.SettlementConfirmation
            ? new Contract(addresses.SettlementConfirmation.toLowerCase(), SettlementConfirmationABI, signer)
            : null;
        const activeUsdt = usdt ?? (
            addresses.USDT ? new Contract(addresses.USDT.toLowerCase(), ERC20ABI, signer) : null
        );

        if (!activeOptionsCore || !activeUsdt) {
            throw new Error(`当前目标链 ${TARGET_CHAIN_ID} 没有配置完整的合约地址，请检查前端合约配置。`);
        }

        return {
            optionsCore: activeOptionsCore,
            optionsSettlement: activeOptionsSettlement,
            settlementConfirmation: activeSettlementConfirmation,
            usdt: activeUsdt,
        };
    }, [provider, chainId, account, optionsCore, optionsSettlement, usdt]);

    const createBuyerRFQ = useCallback(async (params: {
        underlyingName: string;
        underlyingCode: string;
        market: string;
        country: string;
        refPrice: string;
        direction: number;
        notionalUSDT: bigint;
        expiryTimestamp: number;
        maxPremiumRate: number;
        buyerMarginRate?: number;
        buyerMaintenanceMarginRate?: number;
        buyerLiquidationMarginRate?: number;
        buyerAdditionalMarginRate?: number;
        buyerMarginCallDeadline?: number;
        buyerWithdrawableMarginRate?: number;
        buyerMaxOvernightRateBp?: number;
        minMarginRate: number;
        sellerAdditionalMarginRate?: number;
        sellerMarginCallDeadline?: number;
        sellerMaintenanceMarginRate?: number;
        sellerLiquidationMarginRate?: number;
        sellerWithdrawableMarginRate?: number;
        settlementToken?: string;
        contractStructure?: number;
        sellerType: number;
        designatedSeller: string;
        arbitrationWindow: number;
        marginCallDeadline: number;
        dividendAdjustment: boolean;
        exerciseDelay?: number;
        // 鏂板锛氬钩浠撹鍒欏拰鍠備环瑙勫垯
        liquidationRule: number;
        consecutiveDays: number;
        dailyLimitPercent: number;
        feedRule: number;
    }) => {
        setLoading(true);
        setError(null);
        try {
            const { optionsCore: activeOptionsCore, usdt: activeUsdt } = await getRuntimeContracts();
            // 鍔ㄦ€佽幏鍙?USDT 绮惧害 (鍙兘鏄?6 鎴?18)
            const decimals = await activeUsdt.decimals();
            const creationFee = parseUnits('1', decimals);
            const maxPremiumReserve = (params.notionalUSDT * BigInt(params.maxPremiumRate)) / 10000n;
            const buyerMarginReserve = (params.notionalUSDT * BigInt(params.buyerMarginRate ?? 0)) / 10000n;
            const totalRequired = creationFee + maxPremiumReserve + buyerMarginReserve;
            // VaultManager 鎵ц safeTransferFrom锛岄渶瑕?approve 缁?VaultManager
            const vaultAddr = getVaultManagerAddress();
            const balance = await activeUsdt.balanceOf(account);
            if (balance < totalRequired) {
                const divisor = 10 ** Number(decimals);
                const needed = Number(totalRequired) / divisor;
                const has = Number(balance) / divisor;
                throw new Error('USDT 余额不足。需要 ' + needed.toFixed(2) + ' USDT，当前余额 ' + has.toFixed(2) + ' USDT。');
            }
            const currentAllowance = await activeUsdt.allowance(account, vaultAddr);

            if (currentAllowance < totalRequired) {
                const approveTx = await activeUsdt.approve(vaultAddr, parseUnits('1000000', decimals));
                await approveTx.wait();
            }

            const tx = await activeOptionsCore.createBuyerRFQ(
                params.underlyingName, params.underlyingCode, params.market, params.country,
                params.refPrice, params.direction, params.notionalUSDT, params.expiryTimestamp,
                params.maxPremiumRate,
                params.buyerMarginRate ?? 0,
                params.buyerMaintenanceMarginRate ?? 0,
                params.buyerLiquidationMarginRate ?? 0,
                params.buyerAdditionalMarginRate ?? 0,
                params.buyerMarginCallDeadline ?? 0,
                params.buyerWithdrawableMarginRate ?? 0,
                params.buyerMaxOvernightRateBp ?? 0,
                params.minMarginRate,
                params.sellerAdditionalMarginRate ?? 0,
                params.sellerMarginCallDeadline ?? params.marginCallDeadline,
                params.sellerMaintenanceMarginRate ?? 0,
                params.sellerLiquidationMarginRate ?? 0,
                params.sellerWithdrawableMarginRate ?? 0,
                params.settlementToken || getContractAddresses(TARGET_CHAIN_ID).USDT,
                params.contractStructure ?? 0,
                params.sellerType,
                params.designatedSeller, params.arbitrationWindow, params.marginCallDeadline,
                params.dividendAdjustment,
                params.exerciseDelay ?? 1,
                // 鏂板鍙傛暟
                params.liquidationRule, params.consecutiveDays, params.dailyLimitPercent,
                params.feedRule
            );

            return await tx.wait();
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Transaction failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress]);

    const cancelBuyerRFQ = useCallback(async (orderId: number) => {
        if (!optionsCore) {
            throw new Error('OptionsCore contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await optionsCore.cancelRFQ(orderId);
            return await tx.wait();
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Cancel RFQ failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore]);

    const cancelSellerOrder = useCallback(async (orderId: number) => {
        if (!optionsCore) {
            throw new Error('OptionsCore contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await optionsCore.cancelSellerOrder(orderId);
            return await tx.wait();
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Cancel seller order failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore]);

    const createSellerOrder = useCallback(async (params: {
        underlyingName: string;
        underlyingCode: string;
        market: string;
        country: string;
        refPrice: string;
        direction: number;
        notionalUSDT: bigint;
        expiryTimestamp: number;
        premiumRate: number;
        marginAmount: bigint;
        sellerAdditionalMarginRate?: number;
        sellerMaintenanceMarginRate?: number;
        sellerLiquidationMarginRate?: number;
        sellerWithdrawableMarginRate?: number;
        buyerMarginRate?: number;
        buyerMaintenanceMarginRate?: number;
        buyerLiquidationMarginRate?: number;
        buyerAdditionalMarginRate?: number;
        buyerMarginCallDeadline?: number;
        buyerWithdrawableMarginRate?: number;
        overnightRateBp?: number;
        profitShareRate?: number;
        settlementToken?: string;
        contractStructure?: number;
        liquidationRule: number;
        consecutiveDays: number;
        dailyLimitPercent: number;
        exerciseDelay: number;       // T+X 琛屾潈寤惰繜
        feedRule: number;            // 鍠備环瑙勫垯: 0=姝ｅ父, 1=璺熼噺鎴愪氦
        arbitrationWindow: number;
        marginCallDeadline?: number;
        dividendAdjustment: boolean;
    }) => {
        setLoading(true);
        setError(null);
        try {
            const { optionsCore: activeOptionsCore, usdt: activeUsdt } = await getRuntimeContracts();
            // 鍔ㄦ€佽幏鍙?USDT 绮惧害 (鍙兘鏄?6 鎴?18)
            const decimals = await activeUsdt.decimals();
            const creationFee = parseUnits('1', decimals);
            const totalRequired = creationFee + params.marginAmount;
            // VaultManager 鎵ц safeTransferFrom锛宎pprove 缁?VaultManager
            const vaultAddr = getVaultManagerAddress();

            // 妫€鏌ョ敤鎴?USDT 浣欓
            const balance = await activeUsdt.balanceOf(account);
            if (balance < totalRequired) {
                const divisor = 10 ** Number(decimals);
                const needed = Number(totalRequired) / divisor;
                const has = Number(balance) / divisor;
                throw new Error('USDT 余额不足。需要 ' + needed.toFixed(2) + ' USDT，当前余额 ' + has.toFixed(2) + ' USDT。');
            }

            // 妫€鏌ュ苟璁剧疆鎺堟潈
            const currentAllowance = await activeUsdt.allowance(account, vaultAddr);
            if (currentAllowance < totalRequired) {
                console.log('Approving USDT to VaultManager...', { currentAllowance: currentAllowance.toString(), needed: totalRequired.toString() });
                const approveTx = await activeUsdt.approve(vaultAddr, parseUnits('1000000', decimals));
                await approveTx.wait();
                console.log('USDT approved to VaultManager successfully');
            }

            // 璋冪敤鍚堢害鍒涘缓鍗栨柟璁㈠崟 (宸叉敮鎸?exerciseDelay 鍜?feedRule)
            const tx = await activeOptionsCore.createSellerOrder(
                params.underlyingName, params.underlyingCode, params.market, params.country,
                params.refPrice, params.direction, params.notionalUSDT, params.expiryTimestamp,
                params.premiumRate,
                params.marginAmount,
                params.sellerAdditionalMarginRate ?? 0,
                params.sellerMaintenanceMarginRate ?? 0,
                params.sellerLiquidationMarginRate ?? 0,
                params.sellerWithdrawableMarginRate ?? 0,
                params.buyerMarginRate ?? 0,
                params.buyerMaintenanceMarginRate ?? 0,
                params.buyerLiquidationMarginRate ?? 0,
                params.buyerAdditionalMarginRate ?? 0,
                params.buyerMarginCallDeadline ?? 0,
                params.buyerWithdrawableMarginRate ?? 0,
                params.overnightRateBp ?? 0,
                params.profitShareRate ?? 0,
                params.settlementToken || getContractAddresses(TARGET_CHAIN_ID).USDT,
                params.contractStructure ?? 0,
                params.liquidationRule,
                params.consecutiveDays, params.dailyLimitPercent, params.arbitrationWindow,
                params.marginCallDeadline ?? 0,
                params.dividendAdjustment, params.exerciseDelay, params.feedRule
            );

            return await tx.wait();
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Transaction failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress]);

    const getOrder = useCallback(async (orderId: number) => {
        if (!optionsCore) throw new Error('Contract not initialized');
        return await optionsCore.getOrder(orderId);
    }, [optionsCore]);

    const getBuyerOrders = useCallback(async () => {
        if (!optionsCore || !account) return [];
        try {
            const orderIds = await optionsCore.getBuyerOrders(account);
            return orderIds.map((id: bigint) => Number(id));
        } catch (err) {
            console.error('Fetch buyer orders error:', err);
            return [];
        }
    }, [optionsCore, account]);

    const getSellerOrders = useCallback(async () => {
        if (!optionsCore || !account) return [];
        try {
            const orderIds = await optionsCore.getSellerOrders(account);
            return orderIds.map((id: bigint) => Number(id));
        } catch (err) {
            console.error('Fetch seller orders error:', err);
            return [];
        }
    }, [optionsCore, account]);

    // Fetch public buyer RFQs. RFQ_CREATED and QUOTING remain public until the
    // quote capacity is full; MATCHED orders are excluded by status.
    const getAllActiveRFQs = useCallback(async () => {
        if (!optionsCore) return [];
        try {
            const nextId = await optionsCore.nextOrderId();
            const totalOrders = Number(nextId);
            const activeRFQs = [];

            for (let i = 1; i < totalOrders; i++) {
                try {
                    const order = await optionsCore.getOrder(i);
                    // Status 0 = RFQ_CREATED, 1 = QUOTING.
                    // Also check if buyer address exists (buyer orders have buyer != 0x0)
                    if (order.buyer !== '0x0000000000000000000000000000000000000000' &&
                        isBuyerRfqOpenForMarket(order)) {
                        const maxPremiumRate = Number(order.maxPremiumRate);
                        const minMarginRate = Number(order.minMarginRate);
                        const notionalUSDT = BigInt(order.notionalUSDT.toString());
                        const rawPremiumAmount = BigInt((order.premiumAmount || 0n).toString());
                        const rawMarginAmount = BigInt((order.marginAmount || 0n).toString());
                        const quotedPremiumCap = (notionalUSDT * BigInt(maxPremiumRate)) / 10000n;
                        const quotedMinMargin = (notionalUSDT * BigInt(minMarginRate)) / 10000n;

                        activeRFQs.push({
                            orderId: Number(order.orderId),
                            buyer: order.buyer,
                            seller: order.seller,
                            underlyingName: order.underlyingName,
                            underlyingCode: order.underlyingCode,
                            market: order.market,
                            country: order.country,
                            refPrice: order.refPrice,
                            settlementToken: order.settlementToken,
                            contractStructure: Number(order.contractStructure),
                            direction: Number(order.direction) === 0 ? 'Call' : 'Put',
                            notionalUSDT,
                            premiumRate: Number(order.premiumRate),
                            premiumAmount: rawPremiumAmount > 0n ? rawPremiumAmount : quotedPremiumCap,
                            premiumEscrowAmount: order.premiumEscrowAmount || 0n,
                            premiumReleasedAmount: order.premiumReleasedAmount || 0n,
                            marginAmount: rawMarginAmount > 0n ? rawMarginAmount : quotedMinMargin,
                            initialMargin: order.initialMargin || 0n,
                            currentMargin: order.currentMargin || 0n,
                            buyerInitialMargin: order.buyerInitialMargin || 0n,
                            buyerCurrentMargin: order.buyerCurrentMargin || 0n,
                            buyerMarginRate: Number(order.buyerMarginRate),
                            buyerMaintenanceMarginRate: Number(order.buyerMaintenanceMarginRate),
                            buyerLiquidationMarginRate: Number(order.buyerLiquidationMarginRate),
                            maxPremiumRate,
                            minMarginRate,
                            overnightRateBp: Number(order.overnightRateBp),
                            profitShareRate: Number(order.profitShareRate),
                            buyerAdditionalMarginRate: Number(order.buyerAdditionalMarginRate || 0),
                            buyerMarginCallDeadline: Number(order.buyerMarginCallDeadline || 0),
                            buyerWithdrawableMarginRate: Number(order.buyerWithdrawableMarginRate || 0),
                            buyerMaxOvernightRateBp: Number(order.buyerMaxOvernightRateBp || 0),
                            sellerAdditionalMarginRate: Number(order.sellerAdditionalMarginRate || 0),
                            sellerMarginCallDeadline: Number(order.sellerMarginCallDeadline || 0),
                            sellerMaintenanceMarginRate: Number(order.sellerMaintenanceMarginRate || 0),
                            sellerLiquidationMarginRate: Number(order.sellerLiquidationMarginRate || 0),
                            sellerWithdrawableMarginRate: Number(order.sellerWithdrawableMarginRate || 0),
                            liquidationRule: Number(order.liquidationRule),
                            consecutiveDays: Number(order.consecutiveDays),
                            dailyLimitPercent: Number(order.dailyLimitPercent),
                            exerciseDelay: Number(order.exerciseDelay),
                            sellerType: Number(order.sellerType),
                            designatedSeller: order.designatedSeller,
                            arbitrationWindow: Number(order.arbitrationWindow),
                            marginCallDeadline: Number(order.marginCallDeadline),
                            marginCallSide: Number(order.marginCallSide || 0),

                            dividendAdjustment: Boolean(order.dividendAdjustment),
                            feedRule: Number(order.feedRule),
                            expiryTimestamp: Number(order.expiryTimestamp),
                            status: Number(order.status) === 0 ? 'RFQ_CREATED' : 'QUOTING',
                            createdAt: Number(order.createdAt || order[50] || 0),
                            matchedAt: Number(order.matchedAt || order[51] || 0),
                            settledAt: Number(order.settledAt || order[52] || 0),
                            finalFeedRequestedAt: Number(order.finalFeedRequestedAt),
                            lastFeedPrice: order.lastFeedPrice || 0n,
                            dividendAmount: order.dividendAmount || 0n,
                        });
                    }
                } catch {
                    // Skip invalid orders
                }
            }
            return activeRFQs;
        } catch (err) {
            console.error('Fetch all active RFQs error:', err);
            return [];
        }
    }, [optionsCore]);

    // Fetch all active seller orders (orders created by sellers, pending buyer acceptance)
    const getAllActiveSellerOrders = useCallback(async () => {
        if (!optionsCore) return [];
        try {
            const nextId = await optionsCore.nextOrderId();
            const totalOrders = Number(nextId);
            const activeSellerOrders = [];

            for (let i = 1; i < totalOrders; i++) {
                try {
                    const order = await optionsCore.getOrder(i);
                    // Seller orders have seller != 0x0 and buyer == 0x0 (pending acceptance)
                    // Status should be SELLER_ORDER_CREATED (status code TBD, assuming 10)
                    const isSellerOrder = order.seller !== '0x0000000000000000000000000000000000000000' &&
                        order.buyer === '0x0000000000000000000000000000000000000000';

                    // Check if status indicates pending seller order
                    // Note: Actual status code depends on contract implementation
                    if (isSellerOrder && isSellerOrderOpenForMarket(order)) {
                        activeSellerOrders.push({
                            orderId: Number(order.orderId),
                            seller: order.seller,
                            buyer: order.buyer,
                            underlyingName: order.underlyingName,
                            underlyingCode: order.underlyingCode,
                            market: order.market,
                            country: order.country,
                            refPrice: order.refPrice,
                            settlementToken: order.settlementToken,
                            contractStructure: Number(order.contractStructure),
                            direction: Number(order.direction) === 0 ? 'Call' : 'Put',
                            notionalUSDT: order.notionalUSDT,
                            premiumRate: Number(order.premiumRate),
                            premiumAmount: order.premiumAmount || 0n,
                            premiumEscrowAmount: order.premiumEscrowAmount || 0n,
                            premiumReleasedAmount: order.premiumReleasedAmount || 0n,
                            expiryTimestamp: Number(order.expiryTimestamp),
                            marginAmount: order.marginAmount || 0n,
                            initialMargin: order.initialMargin || 0n,
                            currentMargin: order.currentMargin || 0n,
                            buyerInitialMargin: order.buyerInitialMargin || 0n,
                            buyerCurrentMargin: order.buyerCurrentMargin || 0n,
                            buyerMarginRate: Number(order.buyerMarginRate),
                            buyerMaintenanceMarginRate: Number(order.buyerMaintenanceMarginRate),
                            buyerLiquidationMarginRate: Number(order.buyerLiquidationMarginRate),
                            overnightRateBp: Number(order.overnightRateBp),
                            profitShareRate: Number(order.profitShareRate),
                            buyerAdditionalMarginRate: Number(order.buyerAdditionalMarginRate || 0),
                            buyerMarginCallDeadline: Number(order.buyerMarginCallDeadline || 0),
                            buyerWithdrawableMarginRate: Number(order.buyerWithdrawableMarginRate || 0),
                            buyerMaxOvernightRateBp: Number(order.buyerMaxOvernightRateBp || 0),
                            sellerAdditionalMarginRate: Number(order.sellerAdditionalMarginRate || 0),
                            sellerMarginCallDeadline: Number(order.sellerMarginCallDeadline || 0),
                            sellerMaintenanceMarginRate: Number(order.sellerMaintenanceMarginRate || 0),
                            sellerLiquidationMarginRate: Number(order.sellerLiquidationMarginRate || 0),
                            sellerWithdrawableMarginRate: Number(order.sellerWithdrawableMarginRate || 0),
                            status: 'PENDING',
                            createdAt: Number(order.createdAt || order[50] || 0),
                            // Extended fields for P2
                            liquidationRule: Number(order.liquidationRule),
                            consecutiveDays: Number(order.consecutiveDays),
                            dailyLimitPercent: Number(order.dailyLimitPercent),
                            exerciseDelay: order.exerciseDelay ? Number(order.exerciseDelay) : 1,
                            feedRule: order.feedRule ? Number(order.feedRule) : 0,
                            arbitrationWindow: Number(order.arbitrationWindow),
                            marginCallDeadline: Number(order.marginCallDeadline),
                            marginCallSide: Number(order.marginCallSide || 0),

                            dividendAdjustment: Boolean(order.dividendAdjustment),
                            matchedAt: Number(order.matchedAt || order[51] || 0),
                            settledAt: Number(order.settledAt || order[52] || 0),
                            finalFeedRequestedAt: Number(order.finalFeedRequestedAt),
                            lastFeedPrice: order.lastFeedPrice || 0n,
                            dividendAmount: order.dividendAmount || 0n,
                        });
                    }
                } catch {
                    // Skip invalid orders
                }
            }
            return activeSellerOrders;
        } catch (err) {
            console.error('Fetch all active seller orders error:', err);
            return [];
        }
    }, [optionsCore]);

    // Accept a seller order (buyer action)
    const acceptSellerOrder = useCallback(async (params: {
        orderId: number;
        premiumAmount: bigint;  // Premium to pay
    }) => {
        setLoading(true);
        setError(null);
        try {
            const { optionsCore: activeOptionsCore, usdt: activeUsdt } = await getRuntimeContracts();
            // VaultManager 鎵ц safeTransferFrom锛宎pprove 缁?VaultManager
            const vaultAddr = getVaultManagerAddress();

            // Check and approve USDT for premium payment
            const currentAllowance = await activeUsdt.allowance(account, vaultAddr);
            if (currentAllowance < params.premiumAmount) {
                const approveTx = await activeUsdt.approve(vaultAddr, params.premiumAmount * 10n);
                await approveTx.wait();
            }

            // Accept the seller order
            // Note: Contract method name may vary (acceptSellerOrder or similar)
            const tx = await activeOptionsCore.acceptSellerOrder(params.orderId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Accept seller order failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress]);

    // Submit a quote for a buyer RFQ
    const submitQuote = useCallback(async (params: {
        orderId: number;
        premiumRate: number;      // In basis points (e.g., 650 = 6.5%)
        marginRate: number;       // In basis points (e.g., 1000 = 10%)
        overnightRateBp?: number;
        profitShareRate?: number;
        buyerMarginRate?: number;
        buyerMaintenanceMarginRate?: number;
        buyerLiquidationMarginRate?: number;
        buyerAdditionalMarginRate?: number;
        buyerMarginCallDeadline?: number;
        buyerWithdrawableMarginRate?: number;
        sellerAdditionalMarginRate?: number;
        sellerMarginCallDeadline?: number;
        sellerMaintenanceMarginRate?: number;
        sellerLiquidationMarginRate?: number;
        sellerWithdrawableMarginRate?: number;
        liquidationRule: number;  // 0 = Consecutive, 1 = Single
        consecutiveDays: number;
        dailyLimitPercent: number;
        notionalUSDT: bigint;     // For calculating margin amount
    }) => {
        setLoading(true);
        setError(null);
        try {
            const { optionsCore: activeOptionsCore, usdt: activeUsdt } = await getRuntimeContracts();
            // Calculate margin amount (notional * marginRate / 10000)
            const marginAmount = (params.notionalUSDT * BigInt(params.marginRate)) / 10000n;
            // VaultManager 鎵ц safeTransferFrom锛宎pprove 缁?VaultManager
            const vaultAddr = getVaultManagerAddress();

            // Check and approve USDT for margin
            const currentAllowance = await activeUsdt.allowance(account, vaultAddr);
            if (currentAllowance < marginAmount) {
                const approveTx = await activeUsdt.approve(vaultAddr, marginAmount * 10n);
                await approveTx.wait();
            }

            // Submit the quote
            const tx = await activeOptionsCore.submitQuote(
                params.orderId,
                params.premiumRate,
                params.marginRate,
                params.overnightRateBp ?? 0,
                params.profitShareRate ?? 0,
                params.buyerMarginRate ?? 0,
                params.buyerMaintenanceMarginRate ?? 0,
                params.buyerLiquidationMarginRate ?? 0,
                params.buyerAdditionalMarginRate ?? 0,
                params.buyerMarginCallDeadline ?? 0,
                params.buyerWithdrawableMarginRate ?? 0,
                params.sellerAdditionalMarginRate ?? 0,
                params.sellerMarginCallDeadline ?? 0,
                params.sellerMaintenanceMarginRate ?? 0,
                params.sellerLiquidationMarginRate ?? 0,
                params.sellerWithdrawableMarginRate ?? 0,
                params.liquidationRule,
                params.consecutiveDays,
                params.dailyLimitPercent
            );

            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Quote submission failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress]);

    // Get all quotes for a specific order
    const getQuotesForOrder = useCallback(async (orderId: number) => {
        if (!optionsCore) return [];
        try {
            const { optionsCore: activeOptionsCore } = await getRuntimeContracts();
            // getQuotes returns an array of Quote structs
            const quotes = await activeOptionsCore.getQuotes(orderId);
	            return quotes.map((quote: any) => ({
	                quoteId: readResultNumber(quote, 'quoteId', 0),
	                orderId: readResultNumber(quote, 'orderId', 1),
	                seller: readResultAddress(quote, 'seller', 2),
	                sellerType: readResultNumber(quote, 'sellerType', 3),
	                premiumRate: readResultNumber(quote, 'premiumRate', 4),
	                premiumAmount: readResultBigInt(quote, 'premiumAmount', 5),
	                marginRate: readResultNumber(quote, 'marginRate', 6),
	                marginAmount: readResultBigInt(quote, 'marginAmount', 7),
	                overnightRateBp: readResultNumber(quote, 'overnightRateBp', 8),
	                profitShareRate: readResultNumber(quote, 'profitShareRate', 9),
	                sellerAdditionalMarginRate: readResultNumber(quote, 'sellerAdditionalMarginRate', 10),
	                sellerMarginCallDeadline: readResultNumber(quote, 'sellerMarginCallDeadline', 11),
	                sellerMaintenanceMarginRate: readResultNumber(quote, 'sellerMaintenanceMarginRate', 12),
	                sellerLiquidationMarginRate: readResultNumber(quote, 'sellerLiquidationMarginRate', 13),
	                sellerWithdrawableMarginRate: readResultNumber(quote, 'sellerWithdrawableMarginRate', 14),
	                liquidationRule: readResultNumber(quote, 'liquidationRule', 15),
	                consecutiveDays: readResultNumber(quote, 'consecutiveDays', 16),
	                dailyLimitPercent: readResultNumber(quote, 'dailyLimitPercent', 17),
	                createdAt: readResultNumber(quote, 'createdAt', 18),
	                expiresAt: readResultNumber(quote, 'expiresAt', 19),
	                status: readResultNumber(quote, 'status', 20), // 0=Active, 1=Accepted, 2=Rejected, 3=Expired
	                buyerMarginRate: readResultNumber(quote, 'buyerMarginRate', 21),
	                buyerMaintenanceMarginRate: readResultNumber(quote, 'buyerMaintenanceMarginRate', 22),
	                buyerLiquidationMarginRate: readResultNumber(quote, 'buyerLiquidationMarginRate', 23),
	                buyerAdditionalMarginRate: readResultNumber(quote, 'buyerAdditionalMarginRate', 24),
	                buyerMarginCallDeadline: readResultNumber(quote, 'buyerMarginCallDeadline', 25),
	                buyerWithdrawableMarginRate: readResultNumber(quote, 'buyerWithdrawableMarginRate', 26),
	            }));
        } catch (err) {
            console.error('Fetch quotes error:', err);
            return [];
        }
    }, [optionsCore]);

    const getSellerQuotedOrders = useCallback(async () => {
        if (!optionsCore || !account) return [];
        try {
            const { optionsCore: activeOptionsCore } = await getRuntimeContracts();
            const nextId = await activeOptionsCore.nextOrderId();
            const totalOrders = Number(nextId);
            const quotedOrders = [];
            const sellerAddress = account.toLowerCase();

            for (let i = 1; i < totalOrders; i++) {
                try {
	                    const quotes = await activeOptionsCore.getQuotes(i);
	                    const ownQuote = quotes.find((quote: any) => readResultAddress(quote, 'seller', 2).toLowerCase() === sellerAddress);
	                    if (!ownQuote) continue;

	                    const order = await activeOptionsCore.getOrder(i);
	                    quotedOrders.push({
	                        orderId: readResultNumber(order, 'orderId', 0),
	                        buyer: readResultAddress(order, 'buyer', 1),
	                        seller: readResultAddress(ownQuote, 'seller', 2),
	                        underlyingName: readResultText(order, 'underlyingName', 3),
	                        underlyingCode: readResultText(order, 'underlyingCode', 4),
	                        market: readResultText(order, 'market', 5),
	                        country: readResultText(order, 'country', 6),
	                        refPrice: readResultText(order, 'refPrice', 7),
	                        settlementToken: readResultAddress(order, 'settlementToken', 8),
	                        contractStructure: readResultNumber(order, 'contractStructure', 9),
	                        direction: readResultNumber(order, 'direction', 10),
	                        notionalUSDT: readResultBigInt(order, 'notionalUSDT', 11),
	                        strikePrice: readResultBigInt(order, 'strikePrice', 12),
	                        expiryTimestamp: readResultNumber(order, 'expiryTimestamp', 13),
	                        premiumRate: readResultNumber(ownQuote, 'premiumRate', 4),
	                        premiumAmount: readResultBigInt(ownQuote, 'premiumAmount', 5),
	                        premiumEscrowAmount: readResultBigInt(order, 'premiumEscrowAmount', 26),
	                        premiumReleasedAmount: readResultBigInt(order, 'premiumReleasedAmount', 27),
	                        marginAmount: readResultBigInt(ownQuote, 'marginAmount', 7),
	                        initialMargin: readResultBigInt(ownQuote, 'marginAmount', 7),
	                        currentMargin: readResultBigInt(ownQuote, 'marginAmount', 7),
	                        marginRate: readResultNumber(ownQuote, 'marginRate', 6),
	                        buyerMarginRate: readResultNumber(order, 'buyerMarginRate', 21),
	                        buyerMaintenanceMarginRate: readResultNumber(order, 'buyerMaintenanceMarginRate', 22),
	                        buyerLiquidationMarginRate: readResultNumber(order, 'buyerLiquidationMarginRate', 23),
	                        minMarginRate: readResultNumber(order, 'minMarginRate', 24),
	                        maxPremiumRate: readResultNumber(order, 'maxPremiumRate', 25),
	                        overnightRateBp: readResultNumber(ownQuote, 'overnightRateBp', 8),
	                        profitShareRate: readResultNumber(ownQuote, 'profitShareRate', 9),
	                        buyerAdditionalMarginRate: readResultNumber(order, 'buyerAdditionalMarginRate', 30),
	                        buyerMarginCallDeadline: readResultNumber(order, 'buyerMarginCallDeadline', 31),
	                        buyerWithdrawableMarginRate: readResultNumber(order, 'buyerWithdrawableMarginRate', 32),
	                        buyerMaxOvernightRateBp: readResultNumber(order, 'buyerMaxOvernightRateBp', 33),
	                        sellerAdditionalMarginRate: readResultNumber(ownQuote, 'sellerAdditionalMarginRate', 10) || readResultNumber(order, 'sellerAdditionalMarginRate', 34),
	                        sellerMarginCallDeadline: readResultNumber(ownQuote, 'sellerMarginCallDeadline', 11) || readResultNumber(order, 'sellerMarginCallDeadline', 35),
	                        sellerMaintenanceMarginRate: readResultNumber(ownQuote, 'sellerMaintenanceMarginRate', 12) || readResultNumber(order, 'sellerMaintenanceMarginRate', 36),
	                        sellerLiquidationMarginRate: readResultNumber(ownQuote, 'sellerLiquidationMarginRate', 13) || readResultNumber(order, 'sellerLiquidationMarginRate', 37),
	                        sellerWithdrawableMarginRate: readResultNumber(ownQuote, 'sellerWithdrawableMarginRate', 14) || readResultNumber(order, 'sellerWithdrawableMarginRate', 38),
	                        liquidationRule: readResultNumber(ownQuote, 'liquidationRule', 15),
	                        consecutiveDays: readResultNumber(ownQuote, 'consecutiveDays', 16),
	                        dailyLimitPercent: readResultNumber(ownQuote, 'dailyLimitPercent', 17),
	                        exerciseDelay: readResultNumber(order, 'exerciseDelay', 42),
	                        sellerType: readResultNumber(order, 'sellerType', 43),
	                        designatedSeller: readResultAddress(order, 'designatedSeller', 44),
	                        arbitrationWindow: readResultNumber(order, 'arbitrationWindow', 45),
	                        marginCallDeadline: readResultNumber(order, 'marginCallDeadline', 46),
	                        marginCallSide: readResultNumber(order, 'marginCallSide', 56),
	                        dividendAdjustment: Boolean(readResultField(order, 'dividendAdjustment', 47)),
	                        feedRule: readResultNumber(order, 'feedRule', 48),
	                        status: readResultNumber(order, 'status', 49),
	                        createdAt: readResultNumber(order, 'createdAt', 50) || readResultNumber(ownQuote, 'createdAt', 18),
	                        matchedAt: readResultNumber(order, 'matchedAt', 51),
	                        settledAt: readResultNumber(order, 'settledAt', 52),
	                        finalFeedRequestedAt: readResultNumber(order, 'finalFeedRequestedAt', 53),
	                        lastFeedPrice: readResultBigInt(order, 'lastFeedPrice', 54),
	                        dividendAmount: readResultBigInt(order, 'dividendAmount', 55),
	                        quoteId: readResultNumber(ownQuote, 'quoteId', 0),
	                        quoteStatus: readResultNumber(ownQuote, 'status', 20),
	                        quoteBuyerMarginRate: readResultNumber(ownQuote, 'buyerMarginRate', 21),
	                        quoteBuyerMaintenanceMarginRate: readResultNumber(ownQuote, 'buyerMaintenanceMarginRate', 22),
	                        quoteBuyerLiquidationMarginRate: readResultNumber(ownQuote, 'buyerLiquidationMarginRate', 23),
	                        quoteBuyerAdditionalMarginRate: readResultNumber(ownQuote, 'buyerAdditionalMarginRate', 24),
	                        quoteBuyerMarginCallDeadline: readResultNumber(ownQuote, 'buyerMarginCallDeadline', 25),
	                        quoteBuyerWithdrawableMarginRate: readResultNumber(ownQuote, 'buyerWithdrawableMarginRate', 26),
	                        quoteExpiresAt: readResultNumber(ownQuote, 'expiresAt', 19),
	                        sellerQuotePending: true,
	                    });
                } catch {
                    // Skip orders that cannot be read.
                }
            }

            return quotedOrders;
        } catch (err) {
            console.error('Fetch seller quoted orders error:', err);
            return [];
        }
    }, [account, getRuntimeContracts, optionsCore]);

    const getUserOrdersByScan = useCallback(async () => {
        if (!optionsCore || !account) return { buyerOrders: [], sellerOrders: [] };
        try {
            const { optionsCore: activeOptionsCore } = await getRuntimeContracts();
            const nextId = await activeOptionsCore.nextOrderId();
            const totalOrders = Number(nextId);
            const userAddress = account.toLowerCase();
            const buyerOrders = [];
            const sellerOrders = [];

            for (let i = 1; i < totalOrders; i++) {
                try {
                    const order = await activeOptionsCore.getOrder(i);
                    const orderId = readResultNumber(order, 'orderId', 0);
                    if (!orderId) continue;

                    const buyer = readResultAddress(order, 'buyer', 1).toLowerCase();
                    const seller = readResultAddress(order, 'seller', 2).toLowerCase();

                    if (buyer === userAddress) buyerOrders.push(order);
                    if (seller === userAddress) sellerOrders.push(order);
                } catch {
                    // Skip unreadable historical orders so one bad slot does not block the portfolio.
                }
            }

            return { buyerOrders, sellerOrders };
        } catch (err) {
            console.error('Scan user orders error:', err);
            return { buyerOrders: [], sellerOrders: [] };
        }
    }, [account, getRuntimeContracts, optionsCore]);

    // Accept a quote (buyer action)
    const acceptQuote = useCallback(async (quoteId: number, premiumAmount: bigint, notionalUSDT: bigint) => {
        setLoading(true);
        setError(null);
        try {
            const { optionsCore: activeOptionsCore, usdt: activeUsdt } = await getRuntimeContracts();
            // Calculate trading fee (0.1% of notional)
            const tradingFee = (notionalUSDT * 10n) / 10000n;
            const totalPayment = premiumAmount + tradingFee;
            // VaultManager 鎵ц safeTransferFrom锛宎pprove 缁?VaultManager
            const vaultAddr = getVaultManagerAddress();

            // Check and approve USDT for premium + fee
            const currentAllowance = await activeUsdt.allowance(account, vaultAddr);
            if (currentAllowance < totalPayment) {
                const approveTx = await activeUsdt.approve(vaultAddr, totalPayment * 2n);
                await approveTx.wait();
            }

            // Accept the quote
            const tx = await activeOptionsCore.acceptQuote(quoteId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Accept quote failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress]);

    const rejectQuote = useCallback(async (quoteId: number) => {
        setLoading(true);
        setError(null);
        try {
            const { optionsCore: activeOptionsCore } = await getRuntimeContracts();
            const tx = await activeOptionsCore.rejectQuote(quoteId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Reject quote failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [getRuntimeContracts]);

    /**
     * 鍗栨柟杩藉姞淇濊瘉閲?
     * @param orderId 璁㈠崟 ID
     * @param amountUSDT 杩藉姞閲戦 (USDT, 6浣嶅皬鏁?
     */
    const addMargin = useCallback(async (orderId: number, amountUSDT: string) => {
        if (!optionsCore || !optionsSettlement || !usdt) {
            throw new Error('Contracts not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const amount = parseUnits(amountUSDT, 18); // USDT 18浣嶅皬鏁?(BSC)

            const vaultAddr = getVaultManagerAddress();

            const currentAllowance = await usdt.allowance(account, vaultAddr);
            if (currentAllowance < amount) {
                const approveTx = await usdt.approve(vaultAddr, amount * 10n); // 10x for convenience
                await approveTx.wait();
            }

            // Call addMargin
            const tx = await optionsSettlement.addMargin(orderId, amount);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Add margin failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore, usdt, account, getVaultManagerAddress, optionsSettlement]);

    /**
     * 鍗栨柟鎻愬彇瓒呴淇濊瘉閲?
     * @param orderId 璁㈠崟 ID
     * @param amountUSDT 鎻愬彇閲戦 (USDT, 6浣嶅皬鏁?
     */
    const withdrawExcessMargin = useCallback(async (orderId: number, amountUSDT: string) => {
        if (!optionsCore || !optionsSettlement) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const amount = parseUnits(amountUSDT, 18); // USDT 18浣嶅皬鏁?(BSC)

            // 鍓嶇疆妫€鏌ワ細璇诲彇閾句笂璁㈠崟锛岃绠楀彲鎻愬彇瓒呴淇濊瘉閲?
            const order = await optionsCore.getOrder(orderId);
            const currentMargin = BigInt(order.currentMargin.toString());
            const withdrawFloor = order.sellerWithdrawableMarginRate && Number(order.sellerWithdrawableMarginRate) > 0
                ? (BigInt(order.notionalUSDT.toString()) * BigInt(order.sellerWithdrawableMarginRate.toString())) / 10000n
                : BigInt(order.initialMargin.toString());

            if (currentMargin <= withdrawFloor) {
                throw new Error('当前保证金未超出可提取底线，无法提取。请先追加保证金后再提取超额部分。');
            }

            const excess = currentMargin - withdrawFloor;
            if (amount > excess) {
                const excessUSDT = Number(excess) / 1e18;
                throw new Error('提取金额超出可提取上限。可提取超额保证金 ' + excessUSDT.toFixed(2) + ' USDT');
            }

            // Call withdrawExcessMargin
            const tx = await optionsSettlement.withdrawExcessMargin(orderId, amount);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Withdraw margin failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore, optionsSettlement]);

    const addBuyerMargin = useCallback(async (orderId: number, amountUSDT: string) => {
        if (!optionsSettlement || !usdt) {
            throw new Error('Contracts not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const amount = parseUnits(amountUSDT, 18);
            const vaultAddr = getVaultManagerAddress();
            const currentAllowance = await usdt.allowance(account, vaultAddr);
            if (currentAllowance < amount) {
                const approveTx = await usdt.approve(vaultAddr, amount * 10n);
                await approveTx.wait();
            }

            const tx = await optionsSettlement.addBuyerMargin(orderId, amount);
            return await tx.wait();
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Add buyer margin failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [usdt, account, getVaultManagerAddress, optionsSettlement]);

    const withdrawBuyerExcessMargin = useCallback(async (orderId: number, amountUSDT: string) => {
        if (!optionsCore || !optionsSettlement) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const amount = parseUnits(amountUSDT, 18);
            const order = await optionsCore.getOrder(orderId);
            const currentMargin = BigInt(order.buyerCurrentMargin.toString());
            const withdrawFloor = order.buyerWithdrawableMarginRate && Number(order.buyerWithdrawableMarginRate) > 0
                ? (BigInt(order.notionalUSDT.toString()) * BigInt(order.buyerWithdrawableMarginRate.toString())) / 10000n
                : BigInt(order.buyerInitialMargin.toString());

            if (currentMargin <= withdrawFloor) {
                throw new Error('买方保证金未超出可提取底线，无法提取。');
            }

            const excess = currentMargin - withdrawFloor;
            if (amount > excess) {
                const excessUSDT = Number(excess) / 1e18;
                throw new Error('提取金额超出可提取上限。可提取买方超额保证金 ' + excessUSDT.toFixed(2) + ' USDT');
            }

            const tx = await optionsSettlement.withdrawBuyerExcessMargin(orderId, amount);
            return await tx.wait();
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Withdraw buyer margin failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore, optionsSettlement]);

    /**
     * 涔版柟鎻愬墠琛屾潈
     * @param orderId 璁㈠崟 ID
     */
    const earlyExercise = useCallback(async (orderId: number) => {
        if (!optionsCore || !optionsSettlement) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await optionsSettlement.earlyExercise(orderId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Early exercise failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore]);

    /**
     * 缁撶畻璁㈠崟
     * @param orderId 璁㈠崟 ID
     * @param finalPrice 鏈€缁堜环鏍?(鐢卞杺浠锋彁渚?
     */
    const settleOrder = useCallback(async (orderId: number) => {
        if (!optionsCore || !optionsSettlement) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await optionsSettlement.settle(orderId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Settlement failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore]);

    const confirmSettlement = useCallback(async (orderId: number) => {
        const { optionsSettlement: activeOptionsSettlement, settlementConfirmation } = await getRuntimeContracts();
        if (!activeOptionsSettlement || !settlementConfirmation) {
            throw new Error('SettlementConfirmation contract is not configured.');
        }

        setLoading(true);
        setError(null);
        try {
            const configuredAddress = await activeOptionsSettlement.settlementConfirmation();
            if (configuredAddress.toLowerCase() !== String(await settlementConfirmation.getAddress()).toLowerCase()) {
                throw new Error('OptionsSettlement has not been linked to the configured SettlementConfirmation contract.');
            }
            const tx = await settlementConfirmation.confirmSettlement(orderId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Settlement confirmation failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [getRuntimeContracts]);

    const getSettlementConfirmation = useCallback(async (orderId: number) => {
        const { optionsSettlement: activeOptionsSettlement, settlementConfirmation } = await getRuntimeContracts();
        if (!activeOptionsSettlement || !settlementConfirmation) {
            return {
                buyerConfirmed: false,
                sellerConfirmed: false,
                buyerConfirmedAt: 0,
                sellerConfirmedAt: 0,
                bothConfirmed: false,
                configured: false,
            };
        }

        try {
            const configuredAddress = await activeOptionsSettlement.settlementConfirmation();
            if (configuredAddress.toLowerCase() !== String(await settlementConfirmation.getAddress()).toLowerCase()) {
                return {
                    buyerConfirmed: false,
                    sellerConfirmed: false,
                    buyerConfirmedAt: 0,
                    sellerConfirmedAt: 0,
                    bothConfirmed: false,
                    configured: false,
                };
            }
        } catch {
            return {
                buyerConfirmed: false,
                sellerConfirmed: false,
                buyerConfirmedAt: 0,
                sellerConfirmedAt: 0,
                bothConfirmed: false,
                configured: false,
            };
        }

        const result = await settlementConfirmation.getConfirmation(orderId);
        return {
            buyerConfirmed: Boolean(readResultField(result, 'buyerConfirmed', 0)),
            sellerConfirmed: Boolean(readResultField(result, 'sellerConfirmed', 1)),
            buyerConfirmedAt: Number(readResultField(result, 'buyerConfirmedAt', 2) || 0),
            sellerConfirmedAt: Number(readResultField(result, 'sellerConfirmedAt', 3) || 0),
            bothConfirmed: Boolean(readResultField(result, 'bothConfirmed', 4)),
            configured: true,
        };
    }, [getRuntimeContracts]);

    const settleSellerDefault = useCallback(async (orderId: number, fullDefault: boolean) => {
        if (!optionsCore || !optionsSettlement) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await optionsSettlement.settleSellerDefault(orderId, fullDefault);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Seller default settlement failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore, optionsSettlement]);

    /**
     * 鍙戣捣浠茶
     * @param orderId 璁㈠崟 ID
     * @description 浠呭湪 PENDING_SETTLEMENT 鐘舵€佸彲鍙戣捣锛屾敹鍙?30 USDT 浠茶璐?
     */
    const initiateArbitration = useCallback(async (orderId: number) => {
        if (!optionsCore || !optionsSettlement || !usdt) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            // 浠茶璐??30 USDT (6浣嶅皬鏁?
            const arbitrationFee = parseUnits('30', 18); // 浠茶璐?0U (18浣?
            // OptionsSettlement.initiateArbitration 璋冪敤 usdt.safeTransferFrom
            // approve 瀵硅薄蹇呴』鏄?OptionsSettlement 鍦板潃
            const settlementAddr = getContractAddresses(chainId || 97).OptionsSettlement?.toLowerCase() || '';

            // Check and approve USDT for arbitration fee
            const currentAllowance = await usdt.allowance(account, settlementAddr);
            if (currentAllowance < arbitrationFee) {
                const approveTx = await usdt.approve(settlementAddr, arbitrationFee * 10n);
                await approveTx.wait();
            }

            // Call initiateArbitration
            const tx = await optionsSettlement.initiateArbitration(orderId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Arbitration initiation failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress]);

    return {
        loading,
        error,
        isConnected,
        createBuyerRFQ,
        createSellerOrder,
        cancelBuyerRFQ,
        cancelSellerOrder,
        submitQuote,
        acceptQuote,
        rejectQuote,
        addMargin,
        withdrawExcessMargin,
        addBuyerMargin,
        withdrawBuyerExcessMargin,
        earlyExercise,
        settleOrder,
        confirmSettlement,
        getSettlementConfirmation,
        settleSellerDefault,
        initiateArbitration,
        getOrder,
        getBuyerOrders,
        getSellerOrders,
        getSellerQuotedOrders,
        getUserOrdersByScan,
        getAllActiveRFQs,
        getAllActiveSellerOrders,
        acceptSellerOrder,
        getQuotesForOrder,
        getOptionsCoreAddress,
        getVaultManagerAddress
    };
}
