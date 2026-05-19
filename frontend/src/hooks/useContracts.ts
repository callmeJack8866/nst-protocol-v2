import { useState, useCallback } from 'react';
import { Contract, parseUnits } from 'ethers';
import { useWalletContext } from '../context/WalletContext';
import { getContractAddresses, getTargetChainConfig, TARGET_CHAIN_ID } from '../contracts/config';
import { ERC20ABI, OptionsCoreABI, OptionsSettlementABI } from '../contracts/abis';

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
        const activeUsdt = usdt ?? (
            addresses.USDT ? new Contract(addresses.USDT.toLowerCase(), ERC20ABI, signer) : null
        );

        if (!activeOptionsCore || !activeUsdt) {
            throw new Error(`当前目标链 ${TARGET_CHAIN_ID} 没有配置完整的合约地址，请检查前端合约配置。`);
        }

        return {
            optionsCore: activeOptionsCore,
            optionsSettlement: activeOptionsSettlement,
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
        minMarginRate: number;
        sellerType: number;
        designatedSeller: string;
        arbitrationWindow: number;
        marginCallDeadline: number;
        dividendAdjustment: boolean;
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
                params.maxPremiumRate, params.buyerMarginRate ?? 0, params.minMarginRate, params.sellerType,
                params.designatedSeller, params.arbitrationWindow, params.marginCallDeadline,
                params.dividendAdjustment,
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
        liquidationRule: number;
        consecutiveDays: number;
        dailyLimitPercent: number;
        exerciseDelay: number;       // T+X 琛屾潈寤惰繜
        feedRule: number;            // 鍠備环瑙勫垯: 0=姝ｅ父, 1=璺熼噺鎴愪氦
        arbitrationWindow: number;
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
                params.premiumRate, params.marginAmount, params.liquidationRule,
                params.consecutiveDays, params.dailyLimitPercent, params.arbitrationWindow,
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

    // Fetch all active RFQs (orders with status RFQ_CREATED or QUOTING)
    const getAllActiveRFQs = useCallback(async () => {
        if (!optionsCore) return [];
        try {
            const nextId = await optionsCore.nextOrderId();
            const totalOrders = Number(nextId);
            const activeRFQs = [];

            for (let i = 1; i < totalOrders; i++) {
                try {
                    const order = await optionsCore.getOrder(i);
                    // Status 0 = RFQ_CREATED, 1 = QUOTING (active buyer orders)
                    // Also check if buyer address exists (buyer orders have buyer != 0x0)
                    if (order.buyer !== '0x0000000000000000000000000000000000000000' &&
                        (Number(order.status) === 0 || Number(order.status) === 1)) {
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
                            direction: Number(order.direction) === 0 ? 'Call' : 'Put',
                            notionalUSDT,
                            premiumRate: Number(order.premiumRate),
                            premiumAmount: rawPremiumAmount > 0n ? rawPremiumAmount : quotedPremiumCap,
                            marginAmount: rawMarginAmount > 0n ? rawMarginAmount : quotedMinMargin,
                            initialMargin: order.initialMargin || 0n,
                            currentMargin: order.currentMargin || 0n,
                            maxPremiumRate,
                            minMarginRate,
                            liquidationRule: Number(order.liquidationRule),
                            consecutiveDays: Number(order.consecutiveDays),
                            dailyLimitPercent: Number(order.dailyLimitPercent),
                            exerciseDelay: Number(order.exerciseDelay),
                            sellerType: Number(order.sellerType),
                            designatedSeller: order.designatedSeller,
                            arbitrationWindow: Number(order.arbitrationWindow),
                            marginCallDeadline: Number(order.marginCallDeadline),
                            dividendAdjustment: Boolean(order.dividendAdjustment),
                            feedRule: Number(order.feedRule),
                            expiryTimestamp: Number(order.expiryTimestamp),
                            status: Number(order.status) === 0 ? 'RFQ_CREATED' : 'QUOTING',
                            createdAt: Number(order.createdAt),
                            matchedAt: Number(order.matchedAt),
                            settledAt: Number(order.settledAt),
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
                    if (isSellerOrder && Number(order.status) <= 1) {
                        activeSellerOrders.push({
                            orderId: Number(order.orderId),
                            seller: order.seller,
                            buyer: order.buyer,
                            underlyingName: order.underlyingName,
                            underlyingCode: order.underlyingCode,
                            market: order.market,
                            country: order.country,
                            refPrice: order.refPrice,
                            direction: Number(order.direction) === 0 ? 'Call' : 'Put',
                            notionalUSDT: order.notionalUSDT,
                            premiumRate: Number(order.premiumRate),
                            premiumAmount: order.premiumAmount || 0n,
                            expiryTimestamp: Number(order.expiryTimestamp),
                            marginAmount: order.marginAmount || 0n,
                            initialMargin: order.initialMargin || 0n,
                            currentMargin: order.currentMargin || 0n,
                            status: 'PENDING',
                            createdAt: Number(order.createdAt),
                            // Extended fields for P2
                            liquidationRule: Number(order.liquidationRule),
                            consecutiveDays: Number(order.consecutiveDays),
                            dailyLimitPercent: Number(order.dailyLimitPercent),
                            exerciseDelay: order.exerciseDelay ? Number(order.exerciseDelay) : 1,
                            feedRule: order.feedRule ? Number(order.feedRule) : 0,
                            arbitrationWindow: Number(order.arbitrationWindow),
                            marginCallDeadline: Number(order.marginCallDeadline),
                            dividendAdjustment: Boolean(order.dividendAdjustment),
                            matchedAt: Number(order.matchedAt),
                            settledAt: Number(order.settledAt),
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
                quoteId: Number(quote.quoteId),
                orderId: Number(quote.orderId),
                seller: quote.seller,
                sellerType: Number(quote.sellerType),
                premiumRate: Number(quote.premiumRate),
                premiumAmount: quote.premiumAmount,
                marginRate: Number(quote.marginRate),
                marginAmount: quote.marginAmount,
                liquidationRule: Number(quote.liquidationRule),
                consecutiveDays: Number(quote.consecutiveDays),
                dailyLimitPercent: Number(quote.dailyLimitPercent),
                createdAt: Number(quote.createdAt),
                expiresAt: Number(quote.expiresAt),
                status: Number(quote.status), // 0=Active, 1=Accepted, 2=Rejected, 3=Expired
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
                    const ownActiveQuote = quotes.find((quote: any) => Number(quote.status) === 0 && quote.seller?.toLowerCase() === sellerAddress);
                    if (!ownActiveQuote) continue;

                    const order = await activeOptionsCore.getOrder(i);
                    quotedOrders.push({
                        orderId: Number(order.orderId),
                        buyer: order.buyer,
                        seller: ownActiveQuote.seller,
                        underlyingName: order.underlyingName,
                        underlyingCode: order.underlyingCode,
                        market: order.market,
                        country: order.country,
                        refPrice: order.refPrice,
                        direction: Number(order.direction),
                        notionalUSDT: order.notionalUSDT,
                        strikePrice: order.strikePrice || 0n,
                        expiryTimestamp: Number(order.expiryTimestamp),
                        premiumRate: Number(ownActiveQuote.premiumRate),
                        premiumAmount: ownActiveQuote.premiumAmount,
                        marginAmount: ownActiveQuote.marginAmount,
                        initialMargin: ownActiveQuote.marginAmount,
                        currentMargin: ownActiveQuote.marginAmount,
                        marginRate: Number(ownActiveQuote.marginRate),
                        minMarginRate: Number(order.minMarginRate),
                        maxPremiumRate: Number(order.maxPremiumRate),
                        liquidationRule: Number(ownActiveQuote.liquidationRule),
                        consecutiveDays: Number(ownActiveQuote.consecutiveDays),
                        dailyLimitPercent: Number(ownActiveQuote.dailyLimitPercent),
                        exerciseDelay: Number(order.exerciseDelay),
                        sellerType: Number(ownActiveQuote.sellerType),
                        designatedSeller: order.designatedSeller,
                        arbitrationWindow: Number(order.arbitrationWindow),
                        marginCallDeadline: Number(order.marginCallDeadline),
                        dividendAdjustment: Boolean(order.dividendAdjustment),
                        feedRule: Number(order.feedRule),
                        status: Number(order.status),
                        createdAt: Number(ownActiveQuote.createdAt),
                        matchedAt: Number(order.matchedAt),
                        settledAt: Number(order.settledAt),
                        finalFeedRequestedAt: Number(order.finalFeedRequestedAt),
                        lastFeedPrice: order.lastFeedPrice || 0n,
                        dividendAmount: order.dividendAmount || 0n,
                        quoteId: Number(ownActiveQuote.quoteId),
                        quoteStatus: Number(ownActiveQuote.status),
                        quoteExpiresAt: Number(ownActiveQuote.expiresAt),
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

            // OptionsSettlement.addMargin 璋冪敤 usdt.safeTransferFrom
            // 鍥犳 approve 瀵硅薄蹇呴』鏄?OptionsSettlement 鍦板潃锛堜笉鏄?OptionsCore锛?
            const settlementAddr = getContractAddresses(chainId || 97).OptionsSettlement?.toLowerCase() || '';

            // Check and approve USDT to OptionsSettlement
            const currentAllowance = await usdt.allowance(account, settlementAddr);
            if (currentAllowance < amount) {
                const approveTx = await usdt.approve(settlementAddr, amount * 10n); // 10x for convenience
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
    }, [optionsCore, usdt, account, chainId, optionsSettlement]);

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
            const initialMargin = BigInt(order.initialMargin.toString());

            if (currentMargin <= initialMargin) {
                throw new Error('当前保证金未超出初始保证金，无法提取。请先追加保证金后再提取超额部分。');
            }

            const excess = currentMargin - initialMargin;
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

    /**
     * 澶勭悊鏈熷垵鍠備环缁撴灉锛堢鐞嗗憳鍔熻兘锛?
     * 灏嗚鍗曠姸鎬佷粠 MATCHED 鏇存柊涓?LIVE
     */
    const processInitialFeedResult = useCallback(async (orderId: number, initialPrice: bigint) => {
        if (!optionsCore) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await optionsCore.processInitialFeedResult(orderId, initialPrice);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Process initial feed failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore]);

    /**
     * 澶勭悊鏈熸湯鍠備环缁撴灉锛堢鐞嗗憳鍔熻兘锛?
     * 灏嗚鍗曠姸鎬佷粠 LIVE 鏇存柊涓?PENDING_SETTLEMENT
     */
    const processFinalFeedResult = useCallback(async (orderId: number, finalPrice: bigint) => {
        if (!optionsCore) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await optionsCore.processFinalFeedResult(orderId, finalPrice);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Process final feed failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore]);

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
        addMargin,
        withdrawExcessMargin,
        earlyExercise,
        settleOrder,
        initiateArbitration,
        getOrder,
        getBuyerOrders,
        getSellerOrders,
        getSellerQuotedOrders,
        getAllActiveRFQs,
        getAllActiveSellerOrders,
        acceptSellerOrder,
        getQuotesForOrder,
        getOptionsCoreAddress,
        getVaultManagerAddress,
        processInitialFeedResult,
        processFinalFeedResult
    };
}
