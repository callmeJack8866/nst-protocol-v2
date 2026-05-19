/**
 * Contract Addresses & Network Configuration
 *
 * Network is controlled by VITE_TARGET_CHAIN_ID env variable:
 *   97  = BSC Testnet (default for dev)
 *   56  = BSC Mainnet (set in .env.production)
 */

/** Target chain driven by env var, defaults to 97 (Testnet) */
export const TARGET_CHAIN_ID = Number(import.meta.env.VITE_TARGET_CHAIN_ID || 97);

/** Set of chain IDs that this app supports */
export const SUPPORTED_CHAIN_IDS = new Set([56, 97]);

// ─── Contract Addresses ─────────────────────────────────────────────

// BSC Testnet (ChainID: 97) — 2026-03-11 latest deployment
export const BSC_TESTNET_ADDRESSES = {
    USDT: '0x6ae0833E637D1d99F3FCB6204860386f6a6713C0',
    Config: '0x7DfF193058A5CDf3AC2BfCF5Df46cB135ffb6Ec5',
    VaultManager: '0x992854f7b486a33eDF17aD9d19f9ada8b9321A51',
    OrderBook: '',
    OptionsCore: '0x6F26b8A87EBcAA73BC01E1b5b4389C6582dc7CE7',
    BuyerRFQModule: '',
    SellerOrderModule: '',
    QuoteModule: '',
    FeedModule: '',
    OptionsSettlement: '0x0c5CfdB91783dD9f8fF19f79774BE1fBAe7598f5',
    FeedProtocol: '0xB2F118A7BC1D56E60221Ecab0056AB3Bc8662f57',
    SeatManager: '0x761CE99FeA017c337724c7E9cA0194342418d1E9',
    PointsManager: '0x13F45Fb523058da6f23ccB1C2A5946D3d856286A',
    VolumeBasedFeed: '0x50E4a61c80BB977e90D9F3DF190c86f778bCee5B',
    FeederSelector: '',
};

// BSC Mainnet (ChainID: 56) — placeholder, fill when deployed
export const BSC_MAINNET_ADDRESSES = {
    USDT: '0x55d398326f99059fF775485246999027B3197955',
    Config: '',
    VaultManager: '',
    OrderBook: '',
    OptionsCore: '',
    BuyerRFQModule: '',
    SellerOrderModule: '',
    QuoteModule: '',
    FeedModule: '',
    OptionsSettlement: '',
    FeedProtocol: '',
    SeatManager: '',
    PointsManager: '',
    VolumeBasedFeed: '',
    FeederSelector: '',
};

// ─── Chain Config ────────────────────────────────────────────────────

export const CHAINS = {
    BSC_MAINNET: {
        chainId: 56,
        name: 'BSC Mainnet',
        rpcUrl: 'https://bsc-dataseed1.binance.org/',
        blockExplorer: 'https://bscscan.com',
        nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    },
    BSC_TESTNET: {
        chainId: 97,
        name: 'BSC Testnet',
        rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545/',
        blockExplorer: 'https://testnet.bscscan.com',
        nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
    },
};

// Contract Display Names
export const CONTRACT_NAMES: Record<string, string> = {
    Config: 'System Config',
    VaultManager: 'Vault Manager',
    OrderBook: 'Order Book',
    OptionsCore: 'Options Core',
    BuyerRFQModule: 'Buyer RFQ Module',
    SellerOrderModule: 'Seller Order Module',
    QuoteModule: 'Quote Module',
    FeedModule: 'Feed Module',
    FeedProtocol: 'Feed Protocol',
    SeatManager: 'Seat Manager',
    PointsManager: 'Points Manager',
    VolumeBasedFeed: 'Volume Based Feed',
};

/** Get contract addresses by chainId */
export const getContractAddresses = (chainId: number) => {
    if (chainId === 56) return BSC_MAINNET_ADDRESSES;
    if (chainId === 97) return BSC_TESTNET_ADDRESSES;
    // Unsupported chain — return target chain addresses as fallback
    return TARGET_CHAIN_ID === 56 ? BSC_MAINNET_ADDRESSES : BSC_TESTNET_ADDRESSES;
};

/** Get chain config by chainId */
export const getChainConfig = (chainId: number) => {
    if (chainId === 56) return CHAINS.BSC_MAINNET;
    if (chainId === 97) return CHAINS.BSC_TESTNET;
    return TARGET_CHAIN_ID === 56 ? CHAINS.BSC_MAINNET : CHAINS.BSC_TESTNET;
};

/** Get the target chain config (the chain this app wants to be on) */
export const getTargetChainConfig = () => getChainConfig(TARGET_CHAIN_ID);
