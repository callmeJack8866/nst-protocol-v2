"use strict";
/**
 * Keeper Service - 公共工具模块
 * 提供合约实例、Provider 和日志功能
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.USDT_ADDRESS = exports.VolumeBasedFeedAddress = exports.FeedProtocolAddress = exports.MarginRiskReaderAddress = exports.MarginCallManagerAddress = exports.SettlementConfirmationAddress = exports.OptionsSettlementAddress = exports.OptionsCoreAddress = exports.OrderStatus = void 0;
exports.getProvider = getProvider;
exports.getSigner = getSigner;
exports.getOptionsCore = getOptionsCore;
exports.getOptionsSettlement = getOptionsSettlement;
exports.getConfig = getConfig;
exports.getSettlementConfirmation = getSettlementConfirmation;
exports.getMarginCallManager = getMarginCallManager;
exports.getMarginRiskReader = getMarginRiskReader;
exports.log = log;
exports.safeExecute = safeExecute;
exports.sleep = sleep;
exports.getAdminWallet = getAdminWallet;
exports.getContracts = getContracts;
const ethers_1 = require("ethers");
const dotenv = __importStar(require("dotenv"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
dotenv.config();
function loadDeployedAddresses() {
    const candidates = [
        process.env.DEPLOYED_ADDRESSES_PATH,
        path.resolve(process.cwd(), 'deployed-addresses.bscTestnet.uups.json'),
        path.resolve(process.cwd(), 'deployed-addresses.json'),
    ].filter(Boolean);
    for (const filePath of candidates) {
        try {
            if (!fs.existsSync(filePath))
                continue;
            return JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }
        catch {
            // Try the next source.
        }
    }
    return {};
}
const deployedAddresses = loadDeployedAddresses();
// 合约地址配置 (BSC Testnet) - 2026-03-06 合约拆分后重新部署
const CONTRACT_ADDRESSES = {
    OptionsCore: process.env.OPTIONS_CORE_ADDRESS || deployedAddresses.OptionsCore || '0x78F4600D6963044cCE956DC2322A92cB58142129',
    OptionsSettlement: process.env.OPTIONS_SETTLEMENT_ADDRESS || deployedAddresses.OptionsSettlement || '0x8DF881593368FD8be3F40722fcb9f555593a8257',
    SettlementConfirmation: process.env.SETTLEMENT_CONFIRMATION_ADDRESS || deployedAddresses.SettlementConfirmation || '',
    MarginCallManager: process.env.MARGIN_CALL_MANAGER_ADDRESS || deployedAddresses.MarginCallManager || '',
    MarginRiskReader: process.env.MARGIN_RISK_READER_ADDRESS || deployedAddresses.MarginRiskReader || '',
    FeedProtocol: process.env.FEED_PROTOCOL_ADDRESS || deployedAddresses.FeedProtocol || '0x45E4ee36e6fA443a7318cd549c6AC20d83b6C1A7',
    VolumeBasedFeed: process.env.VOLUME_BASED_FEED_ADDRESS || deployedAddresses.VolumeBasedFeed || '0x7a9D47603BcD94d92C6b65cF0eA4f8b2a57CADA6',
    Config: process.env.CONFIG_ADDRESS || deployedAddresses.Config || '0x9f839C36146c0c8867c2E36E33EA5A024be38e31',
    USDT: process.env.USDT_ADDRESS || deployedAddresses.USDT || '0x6ae0833E637D1d99F3FCB6204860386f6a6713C0',
};
// OptionsCore ABI (仅 Keeper 需要的函数 - 创建/查询)
const OPTIONS_CORE_ABI = [
    'function getInitialWindowDeadlines(uint256 orderId) view returns (uint256 feedDeadline, uint256 confirmationDeadline)',
    'function cancelInitialWindowTimeout(uint256 orderId) external',
    'function nextOrderId() view returns (uint256)',
    'function getOrder(uint256 orderId) view returns (tuple(uint256 orderId, address buyer, address seller, string underlyingName, string underlyingCode, string market, string country, string refPrice, address settlementToken, uint8 contractStructure, uint8 direction, uint256 notionalUSDT, uint256 strikePrice, uint256 expiryTimestamp, uint256 premiumRate, uint256 premiumAmount, uint256 buyerPremiumReserve, uint256 initialMargin, uint256 currentMargin, uint256 buyerInitialMargin, uint256 buyerCurrentMargin, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 minMarginRate, uint256 maxPremiumRate, uint256 premiumEscrowAmount, uint256 premiumReleasedAmount, uint256 overnightRateBp, uint256 profitShareRate, uint256 buyerAdditionalMarginRate, uint256 buyerMarginCallDeadline, uint256 buyerWithdrawableMarginRate, uint256 buyerMaxOvernightRateBp, uint256 sellerAdditionalMarginRate, uint256 sellerMarginCallDeadline, uint256 sellerMaintenanceMarginRate, uint256 sellerLiquidationMarginRate, uint256 sellerWithdrawableMarginRate, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint8 exerciseDelay, uint8 sellerType, address designatedSeller, uint256 arbitrationWindow, uint256 marginCallDeadline, bool dividendAdjustment, uint8 feedRule, uint8 status, uint256 createdAt, uint256 matchedAt, uint256 settledAt, uint256 finalFeedRequestedAt, uint256 lastFeedPrice, uint256 dividendAmount, uint8 marginCallSide))',
    'function cancelRFQ(uint256 orderId) external',
];
// OptionsSettlement ABI (结算/清算/追保)
const OPTIONS_SETTLEMENT_ABI = [
    'function settle(uint256 orderId) external',
    'function settlementConfirmation() view returns (address)',
    'function forceLiquidate(uint256 orderId) external',
    'function forceLiquidateMarginCall(uint256 orderId) external',
    'function cancelOrderDueToFeedTimeout(uint256 orderId) external',
    'function initialFeedTimeoutPenaltyRateBp() view returns (uint256)',
    'function cancelOrderDueFinalFeedTimeout(uint256 orderId) external',
    'function finalizeStaleExerciseToPendingSettlement(uint256 orderId) external',
];
const SETTLEMENT_CONFIRMATION_ABI = [
    'function canSettle(uint256 orderId) view returns (bool)',
    'function getConfirmation(uint256 orderId) view returns (bool buyerConfirmed, bool sellerConfirmed, uint256 buyerConfirmedAt, uint256 sellerConfirmedAt, bool bothConfirmed)',
];
const MARGIN_CALL_MANAGER_ABI = [
    'function triggerMarginCall(uint256 orderId, bool isCrypto) external',
    'function triggerBuyerMarginCall(uint256 orderId, bool isCrypto) external',
];
const MARGIN_RISK_READER_ABI = [
    'function getMarginRiskSnapshot(uint256 orderId, bool buyerSide) view returns (tuple(bool buyerSide, uint8 riskStatus, uint256 currentMargin, uint256 initialMargin, uint256 addedMargin, uint256 currentMarginRateBp, uint256 marginCallRateBp, uint256 liquidationRateBp, uint256 marginCallDeadline, uint256 requiredToMarginCallLine, uint256 withdrawableMargin, bool canDynamicFeed, bool canWithdrawMargin, bool canAddMargin, bool needDynamicFeedConfirm, string buttonStatus, uint256 lastFeedTime, string lastFeedStatus, bool isTradingSession, uint256 premiumFeeAmount, uint256 releasedPremiumAmount, uint256 overnightRateBp, uint256 latestFeedFeeAmount, string feeDetailsStatus))',
];
// 订单状态枚举
var OrderStatus;
(function (OrderStatus) {
    OrderStatus[OrderStatus["RFQ_CREATED"] = 0] = "RFQ_CREATED";
    OrderStatus[OrderStatus["QUOTING"] = 1] = "QUOTING";
    OrderStatus[OrderStatus["MATCHED"] = 2] = "MATCHED";
    OrderStatus[OrderStatus["WAITING_INITIAL_FEED"] = 3] = "WAITING_INITIAL_FEED";
    OrderStatus[OrderStatus["LIVE"] = 4] = "LIVE";
    OrderStatus[OrderStatus["WAITING_FINAL_FEED"] = 5] = "WAITING_FINAL_FEED";
    OrderStatus[OrderStatus["PENDING_SETTLEMENT"] = 6] = "PENDING_SETTLEMENT";
    OrderStatus[OrderStatus["ARBITRATION"] = 7] = "ARBITRATION";
    OrderStatus[OrderStatus["SETTLED"] = 8] = "SETTLED";
    OrderStatus[OrderStatus["LIQUIDATED"] = 9] = "LIQUIDATED";
    OrderStatus[OrderStatus["CANCELLED"] = 10] = "CANCELLED";
})(OrderStatus || (exports.OrderStatus = OrderStatus = {}));
// 获取 Provider
function getProvider() {
    const rpcUrl = process.env.BSC_TESTNET_RPC
        || process.env.BSC_TESTNET_RPC_URL
        || 'https://bsc-testnet-rpc.publicnode.com';
    return new ethers_1.ethers.JsonRpcProvider(rpcUrl);
}
// 获取 Signer (Keeper 钱包)
function getSigner() {
    const privateKey = process.env.KEEPER_PRIVATE_KEY || process.env.PRIVATE_KEY;
    if (!privateKey) {
        throw new Error('KEEPER_PRIVATE_KEY or PRIVATE_KEY not set in .env');
    }
    return new ethers_1.ethers.Wallet(privateKey, getProvider());
}
// 获取 OptionsCore 合约实例
function getOptionsCore() {
    return new ethers_1.ethers.Contract(CONTRACT_ADDRESSES.OptionsCore, OPTIONS_CORE_ABI, getSigner());
}
// 获取 OptionsSettlement 合约实例
function getOptionsSettlement() {
    return new ethers_1.ethers.Contract(CONTRACT_ADDRESSES.OptionsSettlement, OPTIONS_SETTLEMENT_ABI, getSigner());
}
function getConfig() {
    if (!CONTRACT_ADDRESSES.Config)
        throw new Error('Config address missing');
    return new ethers_1.ethers.Contract(CONTRACT_ADDRESSES.Config, [
        'function initialFeedDeadline() view returns (uint256)',
        'function initialFeedPenaltyRate() view returns (uint256)',
    ], getProvider());
}
function getSettlementConfirmation() {
    if (!CONTRACT_ADDRESSES.SettlementConfirmation) {
        return null;
    }
    return new ethers_1.ethers.Contract(CONTRACT_ADDRESSES.SettlementConfirmation, SETTLEMENT_CONFIRMATION_ABI, getSigner());
}
function getMarginCallManager() {
    if (!CONTRACT_ADDRESSES.MarginCallManager) {
        throw new Error('MARGIN_CALL_MANAGER_ADDRESS not set in .env');
    }
    return new ethers_1.ethers.Contract(CONTRACT_ADDRESSES.MarginCallManager, MARGIN_CALL_MANAGER_ABI, getSigner());
}
function getMarginRiskReader() {
    if (!CONTRACT_ADDRESSES.MarginRiskReader) {
        throw new Error('MARGIN_RISK_READER_ADDRESS not set in .env');
    }
    return new ethers_1.ethers.Contract(CONTRACT_ADDRESSES.MarginRiskReader, MARGIN_RISK_READER_ABI, getSigner());
}
// 格式化日志
function log(module, message, data) {
    const timestamp = new Date().toISOString();
    const prefix = `[${timestamp}] [${module}]`;
    if (data) {
        console.log(`${prefix} ${message}`, data);
    }
    else {
        console.log(`${prefix} ${message}`);
    }
}
// 安全执行交易
async function safeExecute(module, orderId, action, txPromise) {
    try {
        log(module, `Executing ${action} for order #${orderId}...`);
        const tx = await txPromise;
        const receipt = await tx.wait();
        log(module, `✅ ${action} succeeded for order #${orderId}`, { txHash: receipt?.hash });
        return true;
    }
    catch (error) {
        log(module, `❌ ${action} failed for order #${orderId}`, { error: error.message });
        return false;
    }
}
// Sleep 函数
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
// 导出合约地址
exports.OptionsCoreAddress = CONTRACT_ADDRESSES.OptionsCore;
exports.OptionsSettlementAddress = CONTRACT_ADDRESSES.OptionsSettlement;
exports.SettlementConfirmationAddress = CONTRACT_ADDRESSES.SettlementConfirmation;
exports.MarginCallManagerAddress = CONTRACT_ADDRESSES.MarginCallManager;
exports.MarginRiskReaderAddress = CONTRACT_ADDRESSES.MarginRiskReader;
exports.FeedProtocolAddress = CONTRACT_ADDRESSES.FeedProtocol;
exports.VolumeBasedFeedAddress = CONTRACT_ADDRESSES.VolumeBasedFeed;
exports.USDT_ADDRESS = process.env.USDT_ADDRESS || '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd';
// 管理员钱包 (与 Signer 相同但语义更清晰)
function getAdminWallet() {
    return getSigner();
}
// 获取所有合约实例
function getContracts() {
    return {
        optionsCore: getOptionsCore(),
        optionsSettlement: getOptionsSettlement(),
        marginCallManager: getMarginCallManager(),
        marginRiskReader: getMarginRiskReader(),
    };
}
