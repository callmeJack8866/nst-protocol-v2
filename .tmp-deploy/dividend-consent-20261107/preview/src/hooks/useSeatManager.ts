import { useState, useCallback } from 'react';
import { Contract, parseUnits } from 'ethers';
import { useWalletContext } from '../context/WalletContext';
import { getContractAddresses } from '../contracts/config';
import { SeatManagerABI, ERC20ABI } from '../contracts/abis';
import { assertSufficientTokenBalance, ensureReusableTokenAllowance, getMoneyActionErrorMessage } from '../utils/tokenFunding';

// Seat info type
export interface Seat {
    owner: string;
    depositAmount: bigint;
    nstStaked: bigint;
    stakeStartTime: bigint;
    currentExposure: bigint;
    maxExposure: bigint;
    isActive: boolean;
}

export interface SeatAccount {
    paymentWallet: string;
    receivingWallet: string;
    registered: boolean;
    isActive: boolean;
}

export interface SeatCapacity {
    seatMarginRequired: bigint;
    seatMarginPaid: bigint;
    usedNotionalLimit: bigint;
    totalNotionalLimit: bigint;
    singleOrderLimit: bigint;
    availableNotionalLimit: bigint;
    canAcceptOrder: boolean;
    isActive: boolean;
}

/**
 * Hook for managing seller seats
 */
export function useSeatManager() {
    const { provider, chainId, account } = useWalletContext();
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const getContract = useCallback(async () => {
        if (!provider || !chainId) return null;

        const addresses = getContractAddresses(chainId);
        if (!addresses.SeatManager) return null;

        const signer = await provider.getSigner();
        return new Contract(addresses.SeatManager, SeatManagerABI, signer);
    }, [provider, chainId]);

    const getReadContract = useCallback(async () => {
        if (!provider || !chainId) return null;

        const addresses = getContractAddresses(chainId);
        if (!addresses.SeatManager) return null;

        return new Contract(addresses.SeatManager, SeatManagerABI, provider);
    }, [provider, chainId]);

    /**
     * Get seat info for an address
     */
    const getSeat = useCallback(async (address?: string): Promise<Seat | null> => {
        const contract = await getReadContract();
        if (!contract) return null;

        try {
            const seat = await contract.getSeat(address || account);
            return {
                owner: seat.owner,
                depositAmount: seat.depositAmount,
                nstStaked: seat.nstStaked,
                stakeStartTime: seat.stakeStartTime,
                currentExposure: seat.currentExposure,
                maxExposure: seat.maxExposure,
                isActive: seat.isActive,
            };
        } catch (err) {
            console.error('Failed to fetch seat info:', err);
            return null;
        }
    }, [getReadContract, account]);

    /**
     * Check if seat is active (calls isValidSeat on contract)
     */
    const isSeatActive = useCallback(async (address?: string): Promise<boolean> => {
        const contract = await getReadContract();
        if (!contract) return false;

        try {
            return await contract.isValidSeat(address || account);
        } catch (err) {
            console.error('Failed to check seat status:', err);
            return false;
        }
    }, [getReadContract, account]);

    const canTakeOrder = useCallback(async (notionalWei: bigint, address?: string): Promise<boolean> => {
        const contract = await getReadContract();
        const seller = address || account;
        if (!contract || !seller) return false;

        try {
            return await contract.canTakeOrder(seller, notionalWei);
        } catch (err) {
            console.error('Failed to check seat capacity:', err);
            return false;
        }
    }, [getReadContract, account]);

    const getSeatAccount = useCallback(async (address?: string): Promise<SeatAccount | null> => {
        const contract = await getReadContract();
        const owner = address || account;
        if (!contract || !owner) return null;

        try {
            const result = await contract.getSeatAccount(owner);
            return {
                paymentWallet: result.paymentWallet ?? result[0],
                receivingWallet: result.receivingWallet ?? result[1],
                registered: Boolean(result.registered ?? result[2]),
                isActive: Boolean(result.isActive ?? result[3]),
            };
        } catch (err) {
            console.error('Failed to fetch seat account:', err);
            return null;
        }
    }, [getReadContract, account]);

    const getSeatCapacity = useCallback(async (address?: string): Promise<SeatCapacity | null> => {
        const contract = await getReadContract();
        const owner = address || account;
        if (!contract || !owner) return null;

        try {
            const result = await contract.getSeatCapacity(owner);
            return {
                seatMarginRequired: result.seatMarginRequired ?? result[0],
                seatMarginPaid: result.seatMarginPaid ?? result[1],
                usedNotionalLimit: result.usedNotionalLimit ?? result[2],
                totalNotionalLimit: result.totalNotionalLimit ?? result[3],
                singleOrderLimit: result.singleOrderLimit ?? result[4],
                availableNotionalLimit: result.availableNotionalLimit ?? result[5],
                canAcceptOrder: Boolean(result.canAcceptOrder ?? result[6]),
                isActive: Boolean(result.isActive ?? result[7]),
            };
        } catch (err) {
            try {
                const seat = await contract.getSeat(owner);
                const seatMarginPaid = BigInt(seat.depositAmount ?? seat[1] ?? 0);
                const usedNotionalLimit = BigInt(seat.currentExposure ?? seat[4] ?? 0);
                const totalNotionalLimit = BigInt(seat.maxExposure ?? seat[5] ?? 0);
                const availableNotionalLimit = totalNotionalLimit > usedNotionalLimit ? totalNotionalLimit - usedNotionalLimit : 0n;
                const isActive = Boolean(seat.isActive ?? seat[6]);

                return {
                    seatMarginRequired: 0n,
                    seatMarginPaid,
                    usedNotionalLimit,
                    totalNotionalLimit,
                    singleOrderLimit: totalNotionalLimit,
                    availableNotionalLimit,
                    canAcceptOrder: isActive && availableNotionalLimit > 0n,
                    isActive,
                };
            } catch (fallbackErr) {
                return null;
            }
        }
    }, [getReadContract, account]);

    /**
     * Register as a seat seller (with USDT approval)
     */
    const registerSeat = useCallback(async (depositAmount: string, receivingWallet?: string) => {
        if (!provider || !chainId) throw new Error('Provider not initialized');

        const addresses = getContractAddresses(chainId);
        const seatManagerAddress = addresses.SeatManager;
        const usdtAddress = addresses.USDT;

        if (!seatManagerAddress || !usdtAddress) throw new Error('Contract addresses not found');

        setIsLoading(true);
        setError(null);

        try {
            const signer = await provider.getSigner();
            const usdtContract = new Contract(usdtAddress, ERC20ABI, signer);
            const owner = await signer.getAddress();
            const decimals = await usdtContract.decimals();
            const depositAmountWei = parseUnits(depositAmount, decimals);
            await assertSufficientTokenBalance(usdtContract, owner, depositAmountWei, '注册席位', decimals);
            await ensureReusableTokenAllowance(usdtContract, owner, seatManagerAddress, depositAmountWei);

            // Step 2: Register seat
            const seatManager = new Contract(seatManagerAddress, SeatManagerABI, signer);
            const normalizedReceivingWallet = receivingWallet?.trim();
            const tx = normalizedReceivingWallet
                ? await seatManager.registerSeatWithWallet(normalizedReceivingWallet, depositAmountWei)
                : await seatManager.registerSeat(depositAmountWei);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const errorMsg = err instanceof Error ? err.message : 'Transaction failed';
            setError(errorMsg);
            throw err;
        } finally {
            setIsLoading(false);
        }
    }, [provider, chainId]);

    const setReceivingWallet = useCallback(async (receivingWallet: string) => {
        const contract = await getContract();
        if (!contract) throw new Error('Contract not initialized');
        if (!receivingWallet.trim()) throw new Error('请输入收款钱包地址');

        setIsLoading(true);
        setError(null);

        try {
            const tx = await contract.setReceivingWallet(receivingWallet.trim());
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const errorMsg = getMoneyActionErrorMessage(err, '注册席位失败，请稍后重试。');
            setError(errorMsg);
            throw new Error(errorMsg);
        } finally {
            setIsLoading(false);
        }
    }, [getContract]);

    /**
     * Add deposit to seat (with USDT approval)
     */
    const addDeposit = useCallback(async (amount: string) => {
        if (!provider || !chainId) throw new Error('Provider not initialized');

        const addresses = getContractAddresses(chainId);
        const seatManagerAddress = addresses.SeatManager;
        const usdtAddress = addresses.USDT;

        if (!seatManagerAddress || !usdtAddress) throw new Error('Contract addresses not found');

        setIsLoading(true);
        setError(null);

        try {
            const signer = await provider.getSigner();
            const usdtContract = new Contract(usdtAddress, ERC20ABI, signer);
            const owner = await signer.getAddress();
            const decimals = await usdtContract.decimals();
            const amountWei = parseUnits(amount, decimals);
            await assertSufficientTokenBalance(usdtContract, owner, amountWei, '追加席位保证金', decimals);
            await ensureReusableTokenAllowance(usdtContract, owner, seatManagerAddress, amountWei);

            // Add deposit
            const seatManager = new Contract(seatManagerAddress, SeatManagerABI, signer);
            const tx = await seatManager.addDeposit(amountWei);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const errorMsg = getMoneyActionErrorMessage(err, '追加席位保证金失败，请稍后重试。');
            setError(errorMsg);
            throw new Error(errorMsg);
        } finally {
            setIsLoading(false);
        }
    }, [provider, chainId]);

    /**
     * Withdraw deposit from seat
     */
    const withdrawDeposit = useCallback(async (amount: string) => {
        if (!provider || !chainId) throw new Error('Provider not initialized');
        const contract = await getContract();
        if (!contract) throw new Error('Contract not initialized');

        const usdtAddress = getContractAddresses(chainId).USDT;
        if (!usdtAddress) throw new Error('USDT contract address not found');

        setIsLoading(true);
        setError(null);

        try {
            const usdtContract = new Contract(usdtAddress, ERC20ABI, provider);
            const decimals = await usdtContract.decimals();
            const amountWei = parseUnits(amount, decimals);
            const tx = await contract.withdrawDeposit(amountWei);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const errorMsg = getMoneyActionErrorMessage(err, '提取席位保证金失败，请稍后重试。');
            setError(errorMsg);
            throw new Error(errorMsg);
        } finally {
            setIsLoading(false);
        }
    }, [provider, chainId, getContract]);

    /**
     * Get seat exposure (current and max) — derived from getSeat tuple
     */
    const getSeatExposure = useCallback(async (address?: string): Promise<{ current: bigint; max: bigint } | null> => {
        const seat = await getSeat(address);
        if (!seat) return null;
        return { current: seat.currentExposure, max: seat.maxExposure };
    }, [getSeat]);

    return {
        isLoading,
        error,
        getSeat,
        getSeatAccount,
        getSeatCapacity,
        isSeatActive,
        canTakeOrder,
        registerSeat,
        setReceivingWallet,
        addDeposit,
        withdrawDeposit,
        getSeatExposure,
    };
}
