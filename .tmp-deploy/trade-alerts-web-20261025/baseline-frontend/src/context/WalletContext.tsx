import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { BrowserProvider, Contract } from 'ethers';
import { readDisconnected, saveDisconnected, requestWalletAccountSelection } from './walletConnectionIntent';
import { Fragment, useRef } from 'react';
import { getContractAddresses, CHAINS, TARGET_CHAIN_ID, getTargetChainConfig } from '../contracts/config';
import { OptionsCoreABI, OptionsSettlementABI, ERC20ABI } from '../contracts/abis';
import {
    isUnsupportedCaip25ScopeError,
    requestEvmAccounts,
    selectInjectedEvmProvider,
    type InjectedEip1193Provider,
} from './walletProviderUtils';

interface WalletContextType {
    account: string | null;
    chainId: number | null;
    provider: BrowserProvider | null;
    isConnected: boolean;
    isConnecting: boolean;
    optionsCore: Contract | null;
    optionsSettlement: Contract | null;
    usdt: Contract | null;
    connect: () => Promise<void>;
    switchAccount: () => Promise<void>;
    disconnect: () => void;
    switchToBSC: (testnet?: boolean) => Promise<void>;
}

const WalletContext = createContext<WalletContextType | null>(null);

const getInjectedEvmProvider = (): InjectedEip1193Provider | null =>
    selectInjectedEvmProvider(window.ethereum as InjectedEip1193Provider | undefined);

const normalizeAccount = (account?: string | null) => account?.trim() || null;

const parseChainId = (value: unknown) => {
    if (typeof value === 'number') return value;
    if (typeof value === 'bigint') return Number(value);
    if (typeof value === 'string' && value) return Number(BigInt(value));
    return null;
};

const getWalletErrorMessage = (err: unknown) => {
    const error = err as {
        code?: number | string;
        message?: string;
        info?: { error?: { code?: number | string; message?: string } };
    };
    const code = error.code ?? error.info?.error?.code;
    const message = error.message ?? error.info?.error?.message ?? '';

    if (code === 4001 || message.includes('wallet must has at least one account')) {
        return '钱包没有可用 EVM 账户或用户拒绝授权。请先解锁 MetaMask/OKX/Binance Wallet，确认里面至少有一个 BSC/EVM 账户，然后重新连接。';
    }
    if (isUnsupportedCaip25ScopeError(err)) {
        return 'MetaMask 当前站点授权里包含 Bitcoin(bip122) scope，页面已尝试清理旧授权但钱包仍拒绝。请在 MetaMask 的已连接网站中断开 165.154.40.91 后重新连接，并只选择 BSC/EVM 账户。';
    }
    if (message.includes('detect network') || message.includes('network')) {
        return '钱包 RPC 网络连接失败。请检查当前网络是否为 BSC Testnet，并确认钱包 RPC 可访问。';
    }
    return message || '连接钱包失败，请检查钱包状态后重试。';
};

export function WalletProvider({ children }: { children: ReactNode }) {
    const [account, setAccount] = useState<string | null>(null);
    const [chainId, setChainId] = useState<number | null>(null);
    const [provider, setProvider] = useState<BrowserProvider | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const [isConnecting, setIsConnecting] = useState(false);
    const [optionsCore, setOptionsCore] = useState<Contract | null>(null);
    const [optionsSettlement, setOptionsSettlement] = useState<Contract | null>(null);
    const [usdt, setUsdt] = useState<Contract | null>(null);
    const sessionRevisionRef = useRef(0);
    const accountRef = useRef<string | null>(null);
    const chainIdRef = useRef<number | null>(null);
    const providerRef = useRef<BrowserProvider | null>(null);
    const isConnectedRef = useRef(false);
    const manuallyDisconnectedRef = useRef(readDisconnected(window.sessionStorage));
    const connectAttemptRef = useRef(0);
    const connectingRef = useRef(false);

    const clearContracts = useCallback(() => {
        setOptionsCore(null);
        setOptionsSettlement(null);
        setUsdt(null);
    }, []);

    const resetWalletState = useCallback(() => {
        accountRef.current = null;
        chainIdRef.current = null;
        providerRef.current = null;
        isConnectedRef.current = false;
        setAccount(null);
        setChainId(null);
        setProvider(null);
        setIsConnected(false);
        clearContracts();
    }, [clearContracts]);

    const disconnect = useCallback(() => {
        manuallyDisconnectedRef.current = true;
        saveDisconnected(true, window.sessionStorage);
        connectAttemptRef.current += 1;
        connectingRef.current = false;
        setIsConnecting(false);
        sessionRevisionRef.current += 1;
        resetWalletState();
    }, [resetWalletState]);

    const synchronizeWalletSession = useCallback(async (
        injectedProvider: InjectedEip1193Provider,
        suppliedAccounts?: string[],
    ) => {
        if (manuallyDisconnectedRef.current) return;
        const revision = ++sessionRevisionRef.current;
        const accounts = suppliedAccounts
            ?? await injectedProvider.request({ method: 'eth_accounts' }) as string[];
        const nextAccount = normalizeAccount(accounts?.[0]);

        if (!nextAccount) {
            if (revision === sessionRevisionRef.current) resetWalletState();
            return;
        }

        const browserProvider = new BrowserProvider(injectedProvider);
        const network = await browserProvider.getNetwork();
        if (revision !== sessionRevisionRef.current || manuallyDisconnectedRef.current) return;

        const nextChainId = Number(network.chainId);
        clearContracts();
        accountRef.current = nextAccount;
        chainIdRef.current = nextChainId;
        providerRef.current = browserProvider;
        isConnectedRef.current = true;
        setAccount(nextAccount);
        setChainId(nextChainId);
        setProvider(browserProvider);
        setIsConnected(true);
    }, [clearContracts, resetWalletState]);

    const connect = useCallback(async (selectAccount = false) => {
        if (connectingRef.current) return;
        const injectedProvider = getInjectedEvmProvider();
        if (!injectedProvider) {
            alert('请安装并启用 MetaMask、OKX Wallet 或 Binance Wallet。请不要只安装 TronLink 等非 EVM 钱包。');
            return;
        }

        const attempt = ++connectAttemptRef.current;
        connectingRef.current = true;
        sessionRevisionRef.current += 1;
        if (selectAccount) resetWalletState();
        try {
            setIsConnecting(true);
            if (selectAccount || manuallyDisconnectedRef.current) await requestWalletAccountSelection(injectedProvider);
            if (attempt !== connectAttemptRef.current) return;
            const accounts = await requestEvmAccounts(injectedProvider);
            if (attempt !== connectAttemptRef.current) return;
            if (!accounts?.length) {
                throw new Error('wallet must has at least one account');
            }

            const currentChainId = parseChainId(
                await injectedProvider.request({ method: 'eth_chainId' }),
            );
            if (attempt !== connectAttemptRef.current) return;

            if (currentChainId !== TARGET_CHAIN_ID) {
                const targetChain = getTargetChainConfig();
                try {
                    await injectedProvider.request({
                        method: 'wallet_switchEthereumChain',
                        params: [{ chainId: `0x${targetChain.chainId.toString(16)}` }],
                    });
                } catch (switchErr: unknown) {
                    const error = switchErr as { code?: number };
                    if (error.code === 4902) {
                        await injectedProvider.request({
                            method: 'wallet_addEthereumChain',
                            params: [{
                                chainId: `0x${targetChain.chainId.toString(16)}`,
                                chainName: targetChain.name,
                                nativeCurrency: targetChain.nativeCurrency,
                                rpcUrls: [targetChain.rpcUrl],
                                blockExplorerUrls: [targetChain.blockExplorer],
                            }],
                        });
                    } else {
                        throw switchErr;
                    }
                }
            }

            if (attempt !== connectAttemptRef.current) return;
            manuallyDisconnectedRef.current = false;
            saveDisconnected(false, window.sessionStorage);
            await synchronizeWalletSession(injectedProvider, accounts);
        } catch (err) {
            if (attempt !== connectAttemptRef.current) return;
            console.error('Connect error:', err);
            disconnect();
            alert(getWalletErrorMessage(err));
        } finally {
            if (attempt === connectAttemptRef.current) {
                connectingRef.current = false;
                setIsConnecting(false);
            }
        }
    }, [disconnect, resetWalletState, synchronizeWalletSession]);

    const switchToBSC = useCallback(async (testnet = true) => {
        const injectedProvider = getInjectedEvmProvider();
        if (!injectedProvider) return;

        const chain = testnet ? CHAINS.BSC_TESTNET : CHAINS.BSC_MAINNET;
        try {
            await injectedProvider.request({
                method: 'wallet_switchEthereumChain',
                params: [{ chainId: `0x${chain.chainId.toString(16)}` }],
            });
        } catch (err: unknown) {
            const error = err as { code?: number };
            if (error.code === 4902) {
                await injectedProvider.request({
                    method: 'wallet_addEthereumChain',
                    params: [{
                        chainId: `0x${chain.chainId.toString(16)}`,
                        chainName: chain.name,
                        nativeCurrency: chain.nativeCurrency,
                        rpcUrls: [chain.rpcUrl],
                        blockExplorerUrls: [chain.blockExplorer],
                    }],
                });
            } else {
                throw err;
            }
        }
    }, []);

    useEffect(() => {
        const injectedProvider = getInjectedEvmProvider();
        if (!injectedProvider) return;

        const handleAccountsChanged = (...args: unknown[]) => {
            if (manuallyDisconnectedRef.current || connectingRef.current) return;
            const accounts = args[0] as string[];
            const nextAccount = normalizeAccount(accounts?.[0]);
            if (!nextAccount) {
                disconnect();
                return;
            }

            // Invalidate the previous signer before rebuilding the session.
            clearContracts();
            providerRef.current = null;
            isConnectedRef.current = false;
            accountRef.current = nextAccount;
            setProvider(null);
            setIsConnected(false);
            setAccount(nextAccount);
            void synchronizeWalletSession(injectedProvider, accounts).catch((err) => {
                console.error('Failed to synchronize changed wallet account:', err);
                disconnect();
            });
        };
        const handleChainChanged = () => {
            if (manuallyDisconnectedRef.current || connectingRef.current) return;
            clearContracts();
            providerRef.current = null;
            isConnectedRef.current = false;
            setProvider(null);
            setIsConnected(false);
            void synchronizeWalletSession(injectedProvider).catch((err) => {
                console.error('Failed to synchronize changed wallet chain:', err);
                disconnect();
            });
        };
        const reconcileWalletSession = async () => {
            if (manuallyDisconnectedRef.current || connectingRef.current) return;
            const revision = sessionRevisionRef.current;
            try {
                const [accountsValue, chainIdValue] = await Promise.all([
                    injectedProvider.request({ method: 'eth_accounts' }),
                    injectedProvider.request({ method: 'eth_chainId' }),
                ]);
                const accounts = accountsValue as string[];
                if (revision !== sessionRevisionRef.current || manuallyDisconnectedRef.current || connectingRef.current) return;
                const nextAccount = normalizeAccount(accounts?.[0]);
                const nextChainId = parseChainId(chainIdValue);

                if (!nextAccount) {
                    if (isConnectedRef.current) disconnect();
                    return;
                }

                const accountChanged = nextAccount.toLowerCase() !== accountRef.current?.toLowerCase();
                const chainChanged = nextChainId !== chainIdRef.current;
                if (accountChanged || chainChanged || !providerRef.current || !isConnectedRef.current) {
                    await synchronizeWalletSession(injectedProvider, accounts);
                }
            } catch (err) {
                console.warn('Wallet session reconciliation skipped:', err);
            }
        };
        const handleFocus = () => {
            void reconcileWalletSession();
        };
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') void reconcileWalletSession();
        };

        injectedProvider.on?.('accountsChanged', handleAccountsChanged);
        injectedProvider.on?.('chainChanged', handleChainChanged);
        window.addEventListener('focus', handleFocus);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        void reconcileWalletSession();

        return () => {
            injectedProvider.removeListener?.('accountsChanged', handleAccountsChanged);
            injectedProvider.removeListener?.('chainChanged', handleChainChanged);
            window.removeEventListener('focus', handleFocus);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [clearContracts, disconnect, synchronizeWalletSession]);

    useEffect(() => {
        if (!provider || !chainId || !account) {
            clearContracts();
            return;
        }

        let cancelled = false;
        const initContracts = async () => {
            try {
                const signer = await provider.getSigner(account);
                const addresses = getContractAddresses(chainId);
                if (cancelled) return;

                if (addresses.OptionsCore) {
                    setOptionsCore(new Contract(addresses.OptionsCore.toLowerCase(), OptionsCoreABI, signer));
                }
                if (addresses.OptionsSettlement) {
                    setOptionsSettlement(new Contract(addresses.OptionsSettlement.toLowerCase(), OptionsSettlementABI, signer));
                }
                if (addresses.USDT) {
                    setUsdt(new Contract(addresses.USDT.toLowerCase(), ERC20ABI, signer));
                }
            } catch (err) {
                if (!cancelled) {
                    clearContracts();
                    console.error('Failed to initialize contracts for active account:', err);
                }
            }
        };

        void initContracts();
        return () => {
            cancelled = true;
        };
    }, [account, chainId, clearContracts, provider]);

    const walletSessionKey = `${chainId ?? 'none'}:${account?.toLowerCase() ?? 'disconnected'}`;

    return (
        <WalletContext.Provider value={{
            account,
            chainId,
            provider,
            isConnected,
            isConnecting,
            optionsCore,
            optionsSettlement,
            usdt,
            connect,
            switchAccount: () => connect(true),
            disconnect,
            switchToBSC,
        }}>
            <Fragment key={walletSessionKey}>{children}</Fragment>
        </WalletContext.Provider>
    );
}

export function useWalletContext() {
    const context = useContext(WalletContext);
    if (!context) {
        throw new Error('useWalletContext must be used within a WalletProvider');
    }
    return context;
}
