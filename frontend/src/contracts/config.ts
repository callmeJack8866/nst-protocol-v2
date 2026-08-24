/**
 * Contract Addresses & Network Configuration
 *
 * Network is controlled by VITE_TARGET_CHAIN_ID env variable:
 *   97  = BSC Testnet (default for dev)
 *   56  = BSC Mainnet (set in .env.production)
 */

/** Target chain driven by env var, defaults to 97 (Testnet) */
export const TARGET_CHAIN_ID = Number(import.meta.env.VITE_TARGET_CHAIN_ID || 97);
const MARGIN_RISK_READER_ADDRESS = import.meta.env.VITE_MARGIN_RISK_READER_ADDRESS || '';
const MARGIN_CALL_MANAGER_ADDRESS = import.meta.env.VITE_MARGIN_CALL_MANAGER_ADDRESS || '';
const SETTLEMENT_CONFIRMATION_ADDRESS = import.meta.env.VITE_SETTLEMENT_CONFIRMATION_ADDRESS || '';
const OPTIONS_CORE_ADDRESS = import.meta.env.VITE_OPTIONS_CORE_ADDRESS || '';
const OPTIONS_SETTLEMENT_ADDRESS = import.meta.env.VITE_OPTIONS_SETTLEMENT_ADDRESS || '';

/** Set of chain IDs that this app supports */
export const SUPPORTED_CHAIN_IDS = new Set([56, 97]);

// ─── Contract Addresses ─────────────────────────────────────────────

// BSC Testnet (ChainID: 97) — 2026-03-11 latest deployment
export const BSC_TESTNET_ADDRESSES = {
    USDT: '0x6ae0833E637D1d99F3FCB6204860386f6a6713C0',
    Config: '0x680F9a83e9BD7DD395c64BB486aBAF4521DcCf7D',
    VaultManager: '0xC8bf6480251b0D0aA7E5FbE427cE07d3Fa910223',
    OrderBook: '0x1ce19539D591D8D9Ab543b3A838d8771B21fDE2D',
    OptionsCore: OPTIONS_CORE_ADDRESS || '0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB',
    BuyerRFQModule: '0x9eFB50d8174d6A5AB1019014064F25AC8F78208a',
    SellerOrderModule: '0x7A24feF8bcD2744E34B8982e7389Ad9F3a17aa7b',
    QuoteModule: '0x3C09FFaEDe31Bd8D23c93c98098734cDD0b02716',
    FeedModule: '0x12B64C1aD66aD1BE08306bAdB9A3E393F9D87b3e',
    OptionsSettlement: OPTIONS_SETTLEMENT_ADDRESS || '0x3C6756ba03F6aA554557EB8F2E3B227bEc124C60',
    SettlementConfirmation: SETTLEMENT_CONFIRMATION_ADDRESS,
    MarginRiskReader: MARGIN_RISK_READER_ADDRESS,
    MarginCallManager: MARGIN_CALL_MANAGER_ADDRESS,
    FeedProtocol: '0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498',
    SeatManager: '0xa8E872eB7cCAE02145C57306c4FECb5b208b63Cb',
    PointsManager: '0x079830D8aD0933A9E27c6B559277fc0364f08492',
    VolumeBasedFeed: '0x7a9D47603BcD94d92C6b65cF0eA4f8b2a57CADA6',
    FeederSelector: '',
};

// BSC Mainnet (ChainID: 56) — placeholder, fill when deployed
export const BSC_MAINNET_ADDRESSES = {
    USDT: '0x55d398326f99059fF775485246999027B3197955',
    Config: '',
    VaultManager: '',
    OrderBook: '',
    OptionsCore: OPTIONS_CORE_ADDRESS,
    BuyerRFQModule: '',
    SellerOrderModule: '',
    QuoteModule: '',
    FeedModule: '',
    OptionsSettlement: OPTIONS_SETTLEMENT_ADDRESS,
    SettlementConfirmation: SETTLEMENT_CONFIRMATION_ADDRESS,
    MarginRiskReader: MARGIN_RISK_READER_ADDRESS,
    MarginCallManager: MARGIN_CALL_MANAGER_ADDRESS,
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
        rpcFallbackUrls: [],
        blockExplorer: 'https://bscscan.com',
        nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    },
    BSC_TESTNET: {
        chainId: 97,
        name: 'BSC Testnet',
        rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545/',
        rpcFallbackUrls: [
            'https://bsc-testnet-rpc.publicnode.com',
            'https://data-seed-prebsc-2-s1.bnbchain.org:8545/',
        ],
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
    MarginRiskReader: 'Margin Risk Reader',
    MarginCallManager: 'Margin Call Manager',
    SettlementConfirmation: 'Settlement Confirmation',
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
