"use strict";
const nst_dynamic_tier_1 = require("./nst-dynamic-tier");
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.initEventListener = initEventListener;
exports.stopEventListener = stopEventListener;
const ethers_1 = require("ethers");
const database_1 = __importDefault(require("../config/database"));
const index_1 = require("../index");
const blockchain_service_1 = require("./blockchain.service");
const protocol_auth_service_1 = require("./protocol-auth.service");
const protocol_store_service_1 = require("./protocol-store.service");
const market_metadata_service_1 = require("./market-metadata.service");
/**
 * 閾句笂浜嬩欢鐩戝惉鏈嶅姟 鈥?鍩轰簬 getLogs 杞鏂规
 *
 * 鉂?鏃ф柟妗? ethers contract.on() 鈫?搴曞眰鐢?eth_newFilter + eth_getFilterChanges
 *    闂: 鍏叡 RPC 鑺傜偣 5 鍒嗛挓鍚庢竻闄?filter 鈫?"filter not found" 鎶ラ敊 鈫?浜嬩欢涓㈠け
 *
 * 鉁?鏂版柟妗? 瀹氭椂 getLogs 杞 + 鎸佷箙鍖?lastProcessedBlock
 *    - 姣?POLL_INTERVAL_MS 杞涓€娆℃渶鏂板尯鍧? *    - 鐢?provider.getLogs() 鑰岄潪 filter锛屼笉渚濊禆 RPC 缁存姢 filter 鐘舵€? *    - lastProcessedBlock 鎸佷箙鍖栧埌鏁版嵁搴擄紙EventCursor 琛級锛岄噸鍚笉涓? *    - provider 鏂繛鑷姩閲嶈繛 + 閫€閬跨瓥鐣? *    - 鍚姩鏃惰嚜鍔ㄤ粠涓婃鍋滄澶?catch-up锛堟棤婕忔礊绐楀彛锛? *
 * 涓轰粈涔堜笉浼氬啀涓簨浠?
 * 1. getLogs 鏄棤鐘舵€佺殑 RPC 璋冪敤锛屼笉渚濊禆鏈嶅姟绔?filter 瀛樻椿
 * 2. 鍙湪鎴愬姛澶勭悊瀹屼竴鎵?logs 鍚庢墠绉诲姩 cursor锛堝師瀛愭€э級
 * 3. 閲嶅惎鏃朵粠 DB 璇诲彇 cursor锛屼粠涓婃浣嶇疆閲嶆斁
 * 4. 鏌ヨ鍖洪棿鏈変笂闄愶紙MAX_BLOCK_RANGE锛夛紝閬垮厤 RPC 鎷掔粷
 *
 * 鐩戝惉 5 涓凡閮ㄧ讲鍚堢害鐨勯摼涓婁簨浠讹細
 * - FEEDToken:      Transfer 浜嬩欢
 * - FeederLicense:  LicenseMinted / Transfer 浜嬩欢
 * - FeedConsensus:  OrderCreated / PriceCommitted / PriceRevealed / ConsensusSubmitted / OrderSettled 浜嬩欢
 * - RewardPenalty:  RewardsDistributed / RewardsClaimed / PenaltyApplied / FeederBanned 浜嬩欢
 * - FeedEngine:     FeederRegistered / Staked / UnstakeRequested / Withdrawn / OrderGrabbed / XPAwarded / RankUpgraded 浜嬩欢
 */
// ============ 閰嶇疆甯搁噺 ============
/** 杞闂撮殧锛堟绉掞級 */
const POLL_INTERVAL_MS = Math.max(5_000, Number(process.env.CHAIN_EVENT_POLL_MS || 10_000));
/** Free RPC load balancers can disagree on the head by one or two blocks. */
const EVENT_CONFIRMATIONS = Math.max(1, Number(process.env.CHAIN_EVENT_CONFIRMATIONS || 3));
/** 鍗曟鏌ヨ鏈€澶у尯鍧楄寖鍥达紙鍏叡 RPC 閫氬父闄愬埗 2000~5000锛?*/
const MAX_BLOCK_RANGE = 500;
/** 鍚姩鏃跺洖婧尯鍧楁暟锛堝鏋?DB 娌℃湁 cursor锛?*/
const STARTUP_LOOKBACK = 5000;
/** 閲嶈繛鏈€澶ч€€閬挎椂闂达紙姣锛?*/
const MAX_RECONNECT_BACKOFF = 60_000;
/**
 * Namespace the cursor by the watched contracts. Reusing a cursor after an
 * address migration can otherwise leave the listener millions of blocks behind.
 */
const CURSOR_KEY = `event_listener_block:${[
    blockchain_service_1.CONTRACT_ADDRESSES.FEED_TOKEN,
    blockchain_service_1.CONTRACT_ADDRESSES.FEEDER_LICENSE,
    blockchain_service_1.CONTRACT_ADDRESSES.FEED_CONSENSUS,
    blockchain_service_1.CONTRACT_ADDRESSES.REWARD_PENALTY,
    blockchain_service_1.CONTRACT_ADDRESSES.FEED_ENGINE,
    blockchain_service_1.CONTRACT_ADDRESSES.NST_OPTIONS_CORE,
    blockchain_service_1.CONTRACT_ADDRESSES.NST_FEED_PROTOCOL,
].filter(Boolean).map((address) => address.toLowerCase()).join(':')}`;
// ============ 鐘舵€?============
let provider = null;
let pollTimer = null;
let isRunning = false;
let consecutiveErrors = 0;
let rpcUrl = '';
// ============ ABI 瀹氫箟锛堜粎浜嬩欢閮ㄥ垎锛?============
const FEED_TOKEN_EVENTS = [
    'event Transfer(address indexed from, address indexed to, uint256 value)',
];
const FEEDER_LICENSE_EVENTS = [
    'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
    'event LicenseMinted(uint256 indexed tokenId, address indexed to, uint8 licenseType)',
];
const FEED_CONSENSUS_EVENTS = [
    'event OrderCreated(bytes32 indexed orderId, string symbol, uint256 notionalAmount, uint256 quorum)',
    'event PriceCommitted(bytes32 indexed orderId, address indexed feeder, bytes32 priceHash)',
    'event PriceRevealed(bytes32 indexed orderId, address indexed feeder, uint256 price)',
    'event ConsensusReached(bytes32 indexed orderId, uint256 consensusPrice, uint256 participantCount)',
    'event OrderSettled(bytes32 indexed orderId)',
];
const REWARD_PENALTY_EVENTS = [
    'event RewardsDistributed(bytes32 indexed orderId, uint256 totalReward)',
    'event RewardsClaimed(address indexed feeder, uint256 amount)',
    'event PenaltyApplied(address indexed feeder, uint8 level, string reason, uint256 slashAmount)',
    'event FeederBanned(address indexed feeder)',
];
const FEED_ENGINE_EVENTS = [
    'event FeederRegistered(address indexed feeder, uint256 stakeAmount, uint256 licenseTokenId)',
    'event Staked(address indexed feeder, uint256 amount)',
    'event UnstakeRequested(address indexed feeder, uint256 unlockTime)',
    'event Withdrawn(address indexed feeder, uint256 amount)',
    'event OrderGrabbed(bytes32 indexed orderId, address indexed feeder)',
    'event XPAwarded(address indexed feeder, uint256 amount, string reason)',
    'event RankUpgraded(address indexed feeder, uint8 newRank)',
];
// NST FeedProtocol 鍚堢害浜嬩欢
const NST_FEED_PROTOCOL_EVENTS = [
    'event FeedRequested(uint256 indexed requestId, uint256 indexed orderId, string underlyingName, string underlyingCode, string market, string country, uint8 feedType, uint8 liquidationRule, uint8 consecutiveDays, uint8 exerciseDelay, uint256 timestamp)',
];
const NST_FEED_PROTOCOL_READ_ABI = [
    'function feedRequests(uint256) view returns (uint256 requestId, uint256 orderId, uint8 feedType, uint8 tier, uint256 deadline, uint256 createdAt, uint256 totalFeeders, uint256 submittedCount, uint256 finalPrice, bool finalized)',
];
// NST OptionsCore events.
const NST_OPTIONS_CORE_EVENTS = [
    'event FeedRequestEmitted(uint256 indexed orderId, string underlyingCode, string market, string country, uint8 feedType, uint8 tier, address indexed requester, uint256 notionalAmount, uint256 timestamp)',
    'event InitialFeedRequired(uint256 indexed orderId, address indexed buyer, address indexed seller, uint256 timestamp)',
];
const FEED_TYPE_MAP = { 0: 'INITIAL', 1: 'DYNAMIC', 2: 'SETTLEMENT', 3: 'ARBITRATION' };
function normalizeText(value) {
    return typeof value === 'string' ? value.trim() : '';
}
function normalizePrice(value) {
    if (value === null || value === undefined || value === '')
        return null;
    if (typeof value === 'bigint') {
        const parsed = Number(ethers_1.ethers.formatUnits(value, 18));
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
    const parsed = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
function normalizeNstVenue(rawMarket, rawCountry, rawCode = '', rawName = '') {
    const market = normalizeText(rawMarket).toUpperCase();
    const country = normalizeText(rawCountry).toUpperCase();
    const code = normalizeText(rawCode).toUpperCase();
    const name = normalizeText(rawName).toUpperCase();
    if (code.endsWith('.HK') || market.includes('HANG SENG') || market.includes('恒生') || country === '香港') {
        return { market: 'HK_STOCK', exchange: 'HKEX', country: 'HK' };
    }
    if (/^\d{6}$/.test(code) || market.includes('上交所') || market.includes('深交所') || market.includes('北交所') || country === '中国大陆') {
        const exchange = /^[036]/.test(code) ? (code.startsWith('6') ? 'SSE' : 'SZSE') : 'BSE';
        return { market: 'CN_STOCK', exchange, country: 'CN' };
    }
    if (market.includes('CRYPTO') ||
        market.includes('BSC') ||
        market.includes('BINANCE') ||
        country === 'GLOBAL' || country === '全球' || name.includes('BITCOIN') || name.includes('比特币')) {
        return { market: 'CRYPTO', exchange: 'BINANCE', country: 'GLOBAL' };
    }
    if (market.includes('NASDAQ'))
        return { market: 'US_STOCK', exchange: 'NASDAQ', country: 'US' };
    if (market.includes('NYSE'))
        return { market: 'US_STOCK', exchange: 'NYSE', country: 'US' };
    if (market.includes('SSE') || market.includes('SHANGHAI'))
        return { market: 'CN_STOCK', exchange: 'SSE', country: 'CN' };
    if (market.includes('SZSE') || market.includes('SHENZHEN'))
        return { market: 'CN_STOCK', exchange: 'SZSE', country: 'CN' };
    if (country === 'US')
        return { market: 'US_STOCK', exchange: market || 'NASDAQ', country: 'US' };
    if (country === 'CN')
        return { market: 'CN_STOCK', exchange: market || 'SSE', country: 'CN' };
    // Keep NST demo orders visible under FeedEngine's default operator filters.
    return { market: 'CRYPTO', exchange: 'BINANCE', country: 'GLOBAL' };
}
function feedFeeAmount(feedType) {
    if (feedType === 'ARBITRATION')
        return 20;
    if (feedType === 'SETTLEMENT')
        return 10;
    return 5;
}
/** 鏋勫缓瑕佺洃鍚殑鍚堢害鍒楄〃 */
function buildContractConfigs() {
    const configs = [];
    const add = (name, address, abiEvents) => {
        if (!address || address === '0x0000000000000000000000000000000000000000')
            return;
        configs.push({ name, address, iface: new ethers_1.ethers.Interface(abiEvents) });
    };
    add('FeedConsensus', blockchain_service_1.CONTRACT_ADDRESSES.FEED_CONSENSUS, FEED_CONSENSUS_EVENTS);
    add('RewardPenalty', blockchain_service_1.CONTRACT_ADDRESSES.REWARD_PENALTY, REWARD_PENALTY_EVENTS);
    add('FeedEngine', blockchain_service_1.CONTRACT_ADDRESSES.FEED_ENGINE, FEED_ENGINE_EVENTS);
    add('FeederLicense', blockchain_service_1.CONTRACT_ADDRESSES.FEEDER_LICENSE, FEEDER_LICENSE_EVENTS);
    add('FeedToken', blockchain_service_1.CONTRACT_ADDRESSES.FEED_TOKEN, FEED_TOKEN_EVENTS);
    if (blockchain_service_1.CONTRACT_ADDRESSES.NST_FEED_PROTOCOL) {
        add('NstFeedProtocol', blockchain_service_1.CONTRACT_ADDRESSES.NST_FEED_PROTOCOL, NST_FEED_PROTOCOL_EVENTS);
    }
    if (blockchain_service_1.CONTRACT_ADDRESSES.NST_OPTIONS_CORE) {
        add('NstOptionsCore', blockchain_service_1.CONTRACT_ADDRESSES.NST_OPTIONS_CORE, NST_OPTIONS_CORE_EVENTS);
    }
    return configs;
}
// ============ Cursor 鎸佷箙鍖?============
/**
 * 浠庢暟鎹簱璇诲彇涓婃澶勭悊鍒扮殑鍖哄潡鍙枫€? * 濡傛灉涓嶅瓨鍦紝杩斿洖 null锛堝皢浣跨敤 STARTUP_LOOKBACK 鍥炴函锛夈€? */
async function loadCursor() {
    try {
        const cursor = await database_1.default.keyValue.findUnique({
            where: { key: CURSOR_KEY },
        });
        if (cursor?.value) {
            return parseInt(cursor.value, 10);
        }
    }
    catch (e) {
        console.warn('Could not load event cursor:', e);
    }
    return null;
}
/**
 * 鎸佷箙鍖栧綋鍓嶅鐞嗗埌鐨勫尯鍧楀彿銆? */
async function saveCursor(blockNumber) {
    try {
        await database_1.default.keyValue.upsert({
            where: { key: CURSOR_KEY },
            create: {
                key: CURSOR_KEY,
                value: blockNumber.toString(),
                updatedAt: new Date().toISOString(),
            },
            update: {
                value: blockNumber.toString(),
                updatedAt: new Date().toISOString(),
            },
        });
    }
    catch (e) {
        console.error('Failed to save event cursor:', e);
    }
}
// ============ 纭繚 KeyValue 琛ㄥ瓨鍦?============
async function ensureCursorTable() {
    // KeyValue is managed by Prisma. This no-op avoids SQLite-specific raw SQL
    // in PostgreSQL deployments.
}
// ============ Provider 绠＄悊 ============
/**
 * 鍒涘缓鎴栭噸寤?JsonRpcProvider
 */
function createProvider() {
    const p = new ethers_1.ethers.JsonRpcProvider(rpcUrl, undefined, {
        staticNetwork: true, // 閬垮厤姣忔璋冪敤閮?eth_chainId
        batchMaxCount: 1, // 鍏叡 RPC 閫氬父涓嶆敮鎸?batch
    });
    return p;
}
// ============ 浜嬩欢澶勭悊鍣?============
/**
 * 澶勭悊瑙ｆ瀽鍚庣殑浜嬩欢鏃ュ織銆? * 杩欓噷闆嗕腑浜嗘墍鏈夊悎绾︾殑浜嬩欢澶勭悊閫昏緫銆? */
async function handleParsedEvent(contractName, eventName, args, log) {
    const txHash = log.transactionHash;
    try {
        switch (`${contractName}:${eventName}`) {
            // ---- FeedConsensus ----
            case 'FeedConsensus:PriceCommitted': {
                const [orderId, feeder] = args;
                console.log(`馃摜 PriceCommitted: order=${orderId}, feeder=${feeder}`);
                await database_1.default.priceSubmission.updateMany({
                    where: {
                        order: { txHash: orderId },
                        feeder: { address: feeder.toLowerCase() }
                    },
                    data: { commitTxHash: txHash, committedAt: new Date() }
                });
                index_1.io.emit('chain:priceCommitted', { orderId, feeder, txHash });
                break;
            }
            case 'FeedConsensus:PriceRevealed': {
                const [orderId, feeder, price] = args;
                const priceValue = parseFloat(ethers_1.ethers.formatUnits(price, 18));
                console.log(`馃摜 PriceRevealed: order=${orderId}, feeder=${feeder}, price=${priceValue}`);
                await database_1.default.priceSubmission.updateMany({
                    where: {
                        order: { txHash: orderId },
                        feeder: { address: feeder.toLowerCase() }
                    },
                    data: { revealedPrice: priceValue, revealTxHash: txHash, revealedAt: new Date() }
                });
                index_1.io.emit('chain:priceRevealed', { orderId, feeder, price: priceValue, txHash });
                break;
            }
            case 'FeedConsensus:ConsensusReached': {
                const [orderId, consensusPrice] = args;
                const priceValue = parseFloat(ethers_1.ethers.formatUnits(consensusPrice, 18));
                console.log(`馃摜 ConsensusSubmitted: order=${orderId}, price=${priceValue}`);
                index_1.io.emit('chain:consensusReached', { orderId, consensusPrice: priceValue, txHash });
                break;
            }
            case 'FeedConsensus:OrderSettled': {
                const [orderId] = args;
                console.log(`馃摜 OrderSettled: order=${orderId}`);
                index_1.io.emit('chain:orderSettled', { orderId, txHash });
                break;
            }
            // ---- RewardPenalty ----
            case 'RewardPenalty:RewardsDistributed': {
                const [orderId, totalReward] = args;
                console.log(`馃摜 RewardsDistributed: order=${orderId}, total=${ethers_1.ethers.formatUnits(totalReward, 18)} FEED`);
                index_1.io.emit('chain:rewardsDistributed', {
                    orderId,
                    totalReward: ethers_1.ethers.formatUnits(totalReward, 18),
                    txHash
                });
                break;
            }
            case 'RewardPenalty:RewardsClaimed': {
                const [feeder, amount] = args;
                console.log(`馃摜 RewardsClaimed: feeder=${feeder}, amount=${ethers_1.ethers.formatUnits(amount, 18)}`);
                const feederRecord = await database_1.default.feeder.findFirst({
                    where: { address: feeder.toLowerCase() }
                });
                if (feederRecord) {
                    await database_1.default.feeder.update({
                        where: { id: feederRecord.id },
                        data: { totalEarnings: { increment: parseFloat(ethers_1.ethers.formatUnits(amount, 18)) } }
                    });
                }
                index_1.io.emit('chain:rewardsClaimed', {
                    feeder,
                    amount: ethers_1.ethers.formatUnits(amount, 18),
                    txHash
                });
                break;
            }
            case 'RewardPenalty:PenaltyApplied': {
                const [feeder, level, reason, slashAmount] = args;
                console.log(`馃摜 PenaltyApplied: feeder=${feeder}, level=${level}, slash=${ethers_1.ethers.formatUnits(slashAmount, 18)}`);
                index_1.io.emit('chain:penaltyApplied', {
                    feeder,
                    level: Number(level),
                    reason,
                    slashAmount: ethers_1.ethers.formatUnits(slashAmount, 18),
                    txHash
                });
                break;
            }
            case 'RewardPenalty:FeederBanned': {
                const [feeder] = args;
                console.log(`馃摜 FeederBanned: feeder=${feeder}`);
                const feederRec = await database_1.default.feeder.findFirst({
                    where: { address: feeder.toLowerCase() }
                });
                if (feederRec) {
                    await database_1.default.feeder.update({
                        where: { id: feederRec.id },
                        data: { isBanned: true }
                    });
                }
                index_1.io.emit('chain:feederBanned', { feeder, txHash });
                break;
            }
            // ---- FeedEngine ----
            case 'FeedEngine:FeederRegistered': {
                const [feeder, stakeAmount, licenseTokenId] = args;
                console.log(`馃摜 FeederRegistered: feeder=${feeder}, stake=${ethers_1.ethers.formatUnits(stakeAmount, 18)}`);
                index_1.io.emit('chain:feederRegistered', {
                    feeder,
                    stakeAmount: ethers_1.ethers.formatUnits(stakeAmount, 18),
                    licenseTokenId: licenseTokenId.toString(),
                    txHash
                });
                break;
            }
            case 'FeedEngine:Staked': {
                const [feeder, amount] = args;
                const amountValue = parseFloat(ethers_1.ethers.formatUnits(amount, 18));
                console.log(`馃摜 Staked: feeder=${feeder}, amount=${amountValue}`);
                const feederStake = await database_1.default.feeder.findFirst({
                    where: { address: feeder.toLowerCase() }
                });
                if (feederStake) {
                    await database_1.default.stakeRecord.create({
                        data: {
                            feederId: feederStake.id,
                            stakeType: 'FEED',
                            amount: amountValue,
                            txHash,
                            blockNumber: log.blockNumber,
                            status: 'ACTIVE'
                        }
                    });
                    await database_1.default.feeder.update({
                        where: { id: feederStake.id },
                        data: { stakedAmount: { increment: amountValue } }
                    });
                }
                index_1.io.emit('chain:staked', { feeder, amount: amountValue, txHash });
                break;
            }
            case 'FeedEngine:Withdrawn': {
                const [feeder, amount] = args;
                const amountValue = parseFloat(ethers_1.ethers.formatUnits(amount, 18));
                console.log(`馃摜 Withdrawn: feeder=${feeder}, amount=${amountValue}`);
                const feederW = await database_1.default.feeder.findFirst({
                    where: { address: feeder.toLowerCase() }
                });
                if (feederW) {
                    await database_1.default.feeder.update({
                        where: { id: feederW.id },
                        data: { stakedAmount: { decrement: amountValue } }
                    });
                }
                index_1.io.emit('chain:withdrawn', { feeder, amount: amountValue, txHash });
                break;
            }
            case 'FeedEngine:RankUpgraded': {
                const [feeder, newRank] = args;
                const RANK_MAP = { 0: 'F', 1: 'E', 2: 'D', 3: 'C', 4: 'B', 5: 'A', 6: 'S' };
                console.log(`馃摜 RankUpgraded: feeder=${feeder}, rank=${RANK_MAP[Number(newRank)] || 'F'}`);
                index_1.io.emit('chain:rankUpgraded', {
                    feeder,
                    newRank: RANK_MAP[Number(newRank)] || 'F',
                    txHash
                });
                break;
            }
            // ---- NST OptionsCore ----
            case 'NstOptionsCore:InitialFeedRequired': {
                const [orderId, buyer, seller] = args;
                const result = await (0, blockchain_service_1.ensureNstInitialFeedRequested)(orderId);
                console.log(`[NST Initial Feed] orderId=${orderId} buyer=${buyer} seller=${seller} ` +
                    `${result.requested ? `requestId=${result.requestId || 'pending'}` : `skipped=${result.reason || 'unknown'}`}`);
                index_1.io.emit('nst:initialFeedRequested', {
                    nstOrderId: orderId.toString(),
                    buyer,
                    seller,
                    requested: result.requested,
                    requestId: result.requestId,
                    reason: result.reason,
                    txHash,
                });
                break;
            }
            // ---- FeederLicense ----
            case 'FeederLicense:LicenseMinted': {
                const [tokenId, to, licenseType] = args;
                const LICENSE_TYPES = ['BASIC', 'ADVANCED', 'PREMIUM', 'LEGENDARY'];
                console.log(`馃摜 LicenseMinted: tokenId=${tokenId}, to=${to}, type=${LICENSE_TYPES[Number(licenseType)] || 'BASIC'}`);
                index_1.io.emit('chain:licenseMinted', {
                    tokenId: tokenId.toString(),
                    to,
                    licenseType: LICENSE_TYPES[Number(licenseType)] || 'BASIC',
                    txHash
                });
                break;
            }
            // ---- NST FeedProtocol ----
            case 'NstFeedProtocol:FeedRequested': {
                const [requestId, orderId, underlyingNameRaw, underlyingCodeRaw, marketRaw, countryRaw, feedType, , , , eventTimestamp] = args;
                const feedTypeName = FEED_TYPE_MAP[Number(feedType)] || 'UNKNOWN';
                const eventUnderlyingCode = normalizeText(underlyingCodeRaw);
                const eventUnderlyingName = normalizeText(underlyingNameRaw);
                const eventSymbol = eventUnderlyingCode || eventUnderlyingName || 'UNKNOWN';
                const { client: nstClient } = await (0, protocol_auth_service_1.ensureProtocolClientFromEnv)(process.env.NST_SYNC_API_KEY || 'internal-nst-chain-sync', 'NST');
                const existing = await (0, protocol_store_service_1.findExistingRuntimeRequest)(nstClient, requestId.toString());
                console.log(`\n馃敆 [NST FeedProtocol] FeedRequested: reqId=${requestId}, orderId=${orderId}, symbol=${eventUnderlyingCode || eventUnderlyingName}`);
                let expiresAt = null;
                let requestCreatedAt = (0, market_metadata_service_1.dateFromUnixSeconds)(eventTimestamp);
                if (blockchain_service_1.CONTRACT_ADDRESSES.NST_FEED_PROTOCOL && provider) {
                    const feedProtocol = new ethers_1.ethers.Contract(blockchain_service_1.CONTRACT_ADDRESSES.NST_FEED_PROTOCOL, NST_FEED_PROTOCOL_READ_ABI, provider);
                    const request = await feedProtocol.feedRequests(requestId);
                    requestCreatedAt = (0, market_metadata_service_1.dateFromUnixSeconds)(request.createdAt) || requestCreatedAt;
                    const deadline = Number(request.deadline);
                    const isExpired = deadline > 0 && Math.floor(Date.now() / 1000) > deadline;
                    if (request.finalized || isExpired) {
                        if (existing && !['SETTLED', 'DISPUTED', 'EXPIRED'].includes(existing.status)) {
                            await database_1.default.order.update({
                                where: { id: existing.id },
                                data: { status: request.finalized ? 'SETTLED' : 'EXPIRED' },
                            });
                        }
                        console.log(`   Skipping ${request.finalized ? 'finalized' : 'expired'} NST request ${requestId}`);
                        break;
                    }
                    if (deadline > 0) {
                        expiresAt = new Date(deadline * 1000);
                    }
                }
                // 浠?OptionsCore 鑾峰彇璁㈠崟璇︽儏
                let symbol = eventSymbol;
                let underlyingName = eventUnderlyingName;
                let underlyingCode = eventUnderlyingCode;
                let venue = normalizeNstVenue(marketRaw, countryRaw, underlyingCode, underlyingName);
                let notionalAmount = 0;
                let referencePrice = null;
                let orderCreatedAt = null;
                if (blockchain_service_1.CONTRACT_ADDRESSES.NST_OPTIONS_CORE && provider) {
                    try {
                        const optionsCoreAbi = [
                            `function getOrder(uint256 orderId) view returns (${blockchain_service_1.NST_ORDER_TUPLE_ABI})`
                        ];
                        const optionsCore = new ethers_1.ethers.Contract(blockchain_service_1.CONTRACT_ADDRESSES.NST_OPTIONS_CORE, optionsCoreAbi, provider);
                        const order = await optionsCore.getOrder(orderId);
                        underlyingName = normalizeText(order.underlyingName) || underlyingName;
                        underlyingCode = normalizeText(order.underlyingCode) || underlyingCode;
                        symbol = underlyingCode || underlyingName || symbol;
                        venue = normalizeNstVenue(order.market || marketRaw, order.country || countryRaw, underlyingCode, underlyingName);
                        notionalAmount = normalizePrice(order.notionalUSDT) || 0;
                        referencePrice = normalizePrice(order.refPrice) || normalizePrice(order.strikePrice);
                        orderCreatedAt = (0, market_metadata_service_1.dateFromUnixSeconds)(order.finalFeedRequestedAt) || (0, market_metadata_service_1.dateFromUnixSeconds)(order.createdAt);
                    }
                    catch {
                        console.warn('   Unable to read OptionsCore order detail; using event payload');
                    }
                }
                const metadata = (0, market_metadata_service_1.deriveMarketTaskMetadata)(venue.market, venue.exchange, underlyingName, underlyingCode);
                const referenceTimestamp = requestCreatedAt || orderCreatedAt;
                if (existing) {
                    await (0, protocol_store_service_1.updateRuntimeOrderAssetProfile)(existing.id, {
                        underlyingName: underlyingName || existing.underlyingName || null,
                        underlyingCode: underlyingCode || existing.underlyingCode || symbol,
                        quoteCurrency: metadata.quoteCurrency,
                        market: venue.market,
                        country: venue.country,
                        exchange: venue.exchange,
                        referenceTimestamp,
                        priceBasis: metadata.priceBasis,
                        verificationSource: metadata.verificationSource,
                        verificationUrl: metadata.verificationUrl,
                        referencePrice,
                        suggestedPrice: referencePrice,
                        referenceSource: 'NST OptionsCore',
                    });
                    console.log(`   requestId=${requestId} already exists (FeedEngine #${existing.id}), asset profile refreshed`);
                    break;
                }
                const dynamicTier = feedTypeName === 'DYNAMIC' ? await (0, nst_dynamic_tier_1.readNstDynamicTier)(provider, blockchain_service_1.CONTRACT_ADDRESSES.NST_FEED_PROTOCOL, requestId) : undefined;
                const newOrder = await (0, protocol_store_service_1.createRuntimeOrder)({
                    symbol,
                    underlyingName: underlyingName || null,
                    underlyingCode: underlyingCode || symbol,
                    quoteCurrency: metadata.quoteCurrency,
                    market: venue.market,
                    country: venue.country,
                    exchange: venue.exchange,
                    feedType: feedTypeName,
                    notionalAmount,
                    requiredFeeders: 1,
                    consensusThreshold: '1/1',
                    rewardAmount: 2.7,
                    feeAmount: feedFeeAmount(feedTypeName),
                    ...dynamicTier,
                    status: 'OPEN',
                    expiresAt: expiresAt || new Date(),
                    protocolClientId: nstClient.id,
                    sourceProtocol: 'NST',
                    externalOrderId: orderId.toString(),
                    externalRequestId: requestId.toString(),
                    referencePrice,
                    suggestedPrice: referencePrice,
                    referenceSource: 'NST OptionsCore',
                    referenceTimestamp,
                    priceBasis: metadata.priceBasis,
                    verificationSource: metadata.verificationSource,
                    verificationUrl: metadata.verificationUrl,
                    callbackUrl: '',
                    specialConditions: '[]',
                    txHash,
                });
                console.log(`   鉁?FeedEngine 璁㈠崟宸插垱寤? ${newOrder.id}`);
                index_1.io.emit('order:new', newOrder);
                index_1.io.to(`market:${venue.market}`).emit('order:new', newOrder);
                index_1.io.emit('nst:feedRequest', {
                    feedEngineOrderId: newOrder.id,
                    nstOrderId: orderId.toString(),
                    nstRequestId: requestId.toString(),
                    symbol,
                    underlyingName,
                    underlyingCode,
                    quoteCurrency: metadata.quoteCurrency,
                    market: venue.market,
                    country: venue.country,
                    exchange: venue.exchange,
                    feedType: feedTypeName,
                    notionalAmount,
                    referencePrice,
                    suggestedPrice: referencePrice,
                    referenceTimestamp,
                    priceBasis: metadata.priceBasis,
                    verificationSource: metadata.verificationSource,
                    verificationUrl: metadata.verificationUrl,
                    txHash,
                });
                break;
            }
            default:
                console.log(`[${contractName}] ${eventName} (block ${log.blockNumber})`);
        }
    }
    catch (error) {
        console.error(`鉂?Error handling ${contractName}:${eventName}:`, error);
    }
}
// ============ 鏍稿績杞閫昏緫 ============
/**
 * 鍗曟杞: 浠?fromBlock 鍒?toBlock 鏌ヨ鎵€鏈夊悎绾︾殑 logs
 */
async function pollOnce(contractConfigs, fromBlock, toBlock) {
    if (!provider)
        throw new Error('Provider is null');
    if (fromBlock > toBlock)
        return toBlock;
    let processedUpTo = fromBlock - 1;
    for (const config of contractConfigs) {
        try {
            const logs = await provider.getLogs({
                address: config.address,
                fromBlock,
                toBlock,
            });
            for (const log of logs) {
                try {
                    const parsed = config.iface.parseLog({
                        topics: log.topics,
                        data: log.data,
                    });
                    if (parsed) {
                        await handleParsedEvent(config.name, parsed.name, parsed.args, log);
                    }
                }
                catch {
                    // 鏃犳硶瑙ｆ瀽鐨?log锛堝彲鑳芥槸 Transfer 绛変笉鍦ㄦ垜浠?ABI 涓殑浜嬩欢锛夛紝璺宠繃
                }
            }
            if (logs.length > 0) {
                const maxBlock = Math.max(...logs.map(l => l.blockNumber));
                processedUpTo = Math.max(processedUpTo, maxBlock);
            }
        }
        catch (error) {
            // 鏌愪釜鍚堢害鏌ヨ澶辫触涓嶅奖鍝嶅叾浠栧悎绾?            console.error(`鉂?getLogs failed for ${config.name} (${fromBlock}-${toBlock}):`, error?.message || error);
            throw error; // 鍚戜笂鎶涘嚭璁?poll loop 澶勭悊閲嶈瘯
        }
    }
    return Math.max(processedUpTo, toBlock);
}
/**
 * 杞涓诲惊鐜? */
async function pollLoop(contractConfigs) {
    if (!isRunning || !provider)
        return;
    try {
        const observedBlock = await provider.getBlockNumber();
        const latestBlock = Math.max(0, observedBlock - EVENT_CONFIRMATIONS);
        const savedCursor = await loadCursor();
        const fromBlock = savedCursor !== null ? savedCursor + 1 : Math.max(0, latestBlock - STARTUP_LOOKBACK);
        const gap = latestBlock - fromBlock;
        if (gap > 0) {
            console.log(`馃摗 [Poll] from=${fromBlock} 鈫?latest=${latestBlock} gap=${gap} blocks`);
        }
        if (fromBlock > latestBlock) {
            consecutiveErrors = 0;
            schedulePoll(contractConfigs);
            return;
        }
        // 鍒嗘壒鏌ヨ锛岄伩鍏嶈秴杩?MAX_BLOCK_RANGE
        let cursor = fromBlock;
        while (cursor <= latestBlock && isRunning) {
            const batchEnd = Math.min(cursor + MAX_BLOCK_RANGE - 1, latestBlock);
            const processed = await pollOnce(contractConfigs, cursor, batchEnd);
            await saveCursor(processed);
            cursor = processed + 1;
        }
        consecutiveErrors = 0;
    }
    catch (error) {
        consecutiveErrors++;
        const backoff = Math.min(POLL_INTERVAL_MS * Math.pow(2, consecutiveErrors), MAX_RECONNECT_BACKOFF);
        console.error(`鉂?Poll error (attempt ${consecutiveErrors}, retry in ${backoff}ms):`, error?.message || error);
        // 濡傛灉杩炵画澶辫触瓒呰繃 5 娆★紝閲嶅缓 provider
        if (consecutiveErrors >= 5) {
            console.warn('馃攧 Rebuilding provider due to repeated failures...');
            try {
                provider?.destroy();
            }
            catch { /* ignore */ }
            provider = createProvider();
            consecutiveErrors = 0;
        }
        // 甯﹂€€閬跨殑寤惰繜閲嶈瘯
        if (isRunning) {
            pollTimer = setTimeout(() => pollLoop(contractConfigs), backoff);
        }
        return;
    }
    schedulePoll(contractConfigs);
}
/**
 * 璋冨害涓嬩竴娆¤疆璇? */
function schedulePoll(contractConfigs) {
    if (!isRunning)
        return;
    pollTimer = setTimeout(() => pollLoop(contractConfigs), POLL_INTERVAL_MS);
}
// ============ 鍏叡 API ============
/**
 * 鍒濆鍖栦簨浠剁洃鍚紙鍏ュ彛鐐癸級
 */
function initEventListener() {
    rpcUrl = process.env.NST_RPC_URL
        || process.env.BSC_TESTNET_RPC_URL
        || process.env.BSC_RPC_URL
        || 'https://bsc-testnet-rpc.publicnode.com';
    if (!rpcUrl) {
        console.warn('鈿狅笍 Event listener: RPC URL not configured');
        return;
    }
    try {
        provider = createProvider();
        isRunning = true;
        consecutiveErrors = 0;
        const contractConfigs = buildContractConfigs();
        console.log('馃摗 Event listener started (getLogs polling mode)');
        console.log(`   Poll interval: ${POLL_INTERVAL_MS}ms | Confirmations: ${EVENT_CONFIRMATIONS} | Max block range: ${MAX_BLOCK_RANGE}`);
        contractConfigs.forEach(c => console.log(`   馃敆 ${c.name}: ${c.address}`));
        // 纭繚 cursor 琛ㄥ瓨鍦紝鐒跺悗鍚姩杞
        ensureCursorTable().then(() => {
            pollLoop(contractConfigs);
        });
    }
    catch (error) {
        console.error('鉂?Failed to initialize event listener:', error);
    }
}
/**
 * 鍋滄浜嬩欢鐩戝惉
 */
function stopEventListener() {
    isRunning = false;
    if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
    }
    try {
        provider?.destroy();
    }
    catch { /* ignore */ }
    provider = null;
    console.log('馃摯 Event listener stopped');
}
//# sourceMappingURL=event-listener.service.js.map