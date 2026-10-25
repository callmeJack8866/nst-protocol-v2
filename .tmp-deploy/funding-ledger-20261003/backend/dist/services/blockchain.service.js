"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CONTRACT_ADDRESSES = void 0;
exports.initBlockchain = initBlockchain;
exports.getFeedTokenContract = getFeedTokenContract;
exports.getUsdtTokenContract = getUsdtTokenContract;
exports.getFeederLicenseContract = getFeederLicenseContract;
exports.getFeedConsensusContract = getFeedConsensusContract;
exports.getRewardPenaltyContract = getRewardPenaltyContract;
exports.getFeedEngineContract = getFeedEngineContract;
exports.getNstOptionsCoreContract = getNstOptionsCoreContract;
exports.submitPriceHashOnChain = submitPriceHashOnChain;
exports.revealPriceOnChain = revealPriceOnChain;
exports.batchSubmitPriceHashOnChain = batchSubmitPriceHashOnChain;
exports.verifyNFTOwnership = verifyNFTOwnership;
exports.getFeedConsensusChainContext = getFeedConsensusChainContext;
exports.submitPriceHashForOnChain = submitPriceHashForOnChain;
exports.revealPriceForOnChain = revealPriceForOnChain;
exports.getUserNFTLicenses = getUserNFTLicenses;
exports.getFeederOnChainInfo = getFeederOnChainInfo;
exports.getOnChainStake = getOnChainStake;
exports.getPendingRewards = getPendingRewards;
exports.isFeederBanned = isFeederBanned;
exports.getFeedBalance = getFeedBalance;
exports.getUsdtBalance = getUsdtBalance;
exports.getNativeBalance = getNativeBalance;
exports.verifySignature = verifySignature;
exports.generateSignMessage = generateSignMessage;
exports.generateNonce = generateNonce;
const ethers_1 = require("ethers");
/**
 * 鍖哄潡閾炬湇鍔?- 涓?BSC 閾句笂 Feed Engine 鍚堢害浜や簰
 *
 * 宸查儴缃插悎绾﹀湴鍧€ (BSC Testnet 97 鈥?2026-02-10):
 * - FEEDToken:      0xD07a137450EA3CB3f8133bf01550d1B1F1e71471
 * - FeederLicense:  0x4E42539570aEB80D402a782CF1eD8a9ba6B9F08E
 * - FeedConsensus:  0x7fd163c3E3aACFa9c80C68194535DFC8A6604703
 * - RewardPenalty:  0x02D83c59E2348C70FAE6BbD96dDB67d0A46BbabA
 * - FeedEngine:     0x4E5b9EB72419e7B49F9E6Ab67311fC7705c92420
 */
// ============ 鍚堢害鍦板潃 ============
exports.CONTRACT_ADDRESSES = {
    FEED_TOKEN: process.env.FEED_TOKEN_CONTRACT || '0xD07a137450EA3CB3f8133bf01550d1B1F1e71471',
    FEEDER_LICENSE: process.env.FEEDER_LICENSE_NFT_CONTRACT || '0x4E42539570aEB80D402a782CF1eD8a9ba6B9F08E',
    FEED_CONSENSUS: process.env.FEED_CONSENSUS_CONTRACT || '0x7fd163c3E3aACFa9c80C68194535DFC8A6604703',
    REWARD_PENALTY: process.env.REWARD_PENALTY_CONTRACT || '0x02D83c59E2348C70FAE6BbD96dDB67d0A46BbabA',
    FEED_ENGINE: process.env.FEED_ENGINE_CONTRACT || '0x4E5b9EB72419e7B49F9E6Ab67311fC7705c92420',
    USDT_TOKEN: process.env.USDT_TOKEN_CONTRACT || '',
    // NST Options 鍗忚鍚堢害锛堝閮ㄥ鎴峰崗璁級
    NST_OPTIONS_CORE: process.env.NST_OPTIONS_CORE_CONTRACT || '',
    // NST FeedProtocol 鍚堢害锛堝杺浠疯姹傛潵婧愶級
    NST_FEED_PROTOCOL: process.env.NST_FEED_PROTOCOL_CONTRACT || '',
};
// ============ ABI 瀹氫箟 ============
/** FEEDToken (UUPS ERC-20) */
const FEED_TOKEN_ABI = [
    'function name() view returns (string)',
    'function symbol() view returns (string)',
    'function decimals() view returns (uint8)',
    'function totalSupply() view returns (uint256)',
    'function balanceOf(address account) view returns (uint256)',
    'function transfer(address to, uint256 amount) returns (bool)',
    'function approve(address spender, uint256 amount) returns (bool)',
    'function allowance(address owner, address spender) view returns (uint256)',
    'function burn(uint256 amount)',
    'function burnFrom(address account, uint256 amount)',
    'function MAX_SUPPLY() view returns (uint256)',
    'event Transfer(address indexed from, address indexed to, uint256 value)',
    'event Approval(address indexed owner, address indexed spender, uint256 value)',
];
/** FeederLicense (UUPS ERC-721 Enumerable) */
const FEEDER_LICENSE_ABI = [
    'function name() view returns (string)',
    'function symbol() view returns (string)',
    'function balanceOf(address owner) view returns (uint256)',
    'function ownerOf(uint256 tokenId) view returns (address)',
    'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
    'function tokenURI(uint256 tokenId) view returns (string)',
    'function totalSupply() view returns (uint256)',
    'function nextTokenId() view returns (uint256)',
    'function licenseTypes(uint256 tokenId) view returns (uint8)',
    'function getTokensByOwner(address owner) view returns (uint256[])',
    'function mint(address to, string uri, uint8 licenseType)',
    'function burn(uint256 tokenId)',
    'function setMinter(address minter, bool authorized)',
    'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
    'event LicenseMinted(uint256 indexed tokenId, address indexed to, uint8 licenseType)',
];
/** FeedConsensus (UUPS Commit-Reveal 鍏辫瘑寮曟搸) */
const FEED_CONSENSUS_ABI = [
    // 璇诲彇
    'function getOrderPhase(bytes32 orderId) view returns (uint8)',
    'function getConsensusPrice(bytes32 orderId) view returns (uint256)',
    'function getCommit(bytes32 orderId, address feeder) view returns (bytes32 priceHash, uint256 revealedPrice, bool committed)',
    'function feedNonces(address feeder) view returns (uint256)',
    'function commitWindow() view returns (uint256)',
    'function revealWindow() view returns (uint256)',
    'function maxDeviationBps() view returns (uint256)',
    'function computePriceHash(uint256 price, bytes32 salt) pure returns (bytes32)',
    'function computeStringSaltPriceHash(uint256 price, string salt) pure returns (bytes32)',
    // 鍐欏叆
    'function createOrder(bytes32 orderId, string symbol, uint256 notionalAmount, uint256 quorum)',
    'function submitPriceHash(bytes32 orderId, bytes32 priceHash)',
    'function submitPriceHashFor(bytes32 orderId, address feeder, bytes32 priceHash, uint256 nonce, uint256 deadline, bytes signature)',
    'function revealPrice(bytes32 orderId, uint256 price, bytes32 salt)',
    'function revealPriceFor(bytes32 orderId, address feeder, uint256 price, string salt, uint256 nonce, uint256 deadline, bytes signature)',
    'function batchSubmitPriceHash(bytes32[] orderIds, bytes32[] priceHashes)',
    'function submitConsensus(bytes32 orderId, uint256 consensusPrice)',
    'function settleOrder(bytes32 orderId)',
    'function setOperator(address operator, bool authorized)',
    // 浜嬩欢
    'event OrderCreated(bytes32 indexed orderId, string symbol, uint256 notionalAmount, uint256 quorum)',
    'event PriceCommitted(bytes32 indexed orderId, address indexed feeder, bytes32 priceHash)',
    'event PriceRevealed(bytes32 indexed orderId, address indexed feeder, uint256 price)',
    'event ConsensusReached(bytes32 indexed orderId, uint256 consensusPrice, uint256 participantCount)',
    'event OrderDisputed(bytes32 indexed orderId, string reason)',
];
/** RewardPenalty (UUPS 濂栨儵绯荤粺) */
const REWARD_PENALTY_ABI = [
    // 璇诲彇
    'function pendingRewards(address feeder) view returns (uint256)',
    'function permanentlyBanned(address feeder) view returns (bool)',
    'function canGrabOrder(address feeder) view returns (bool)',
    'function getPenaltyCount(address feeder) view returns (uint256)',
    'function rewardSplit() view returns (uint256 feederBps, uint256 platformBps, uint256 daoBps, uint256 burnBps)',
    // 鍐欏叆
    'function distributeRewards(bytes32 orderId, address[] feeders, uint256 totalReward)',
    'function claimRewards()',
    'function applyPenalty(address feeder, uint8 level, string reason, uint256 stakeAmount) returns (uint256 slashAmount)',
    'function setOperator(address operator, bool authorized)',
    // 浜嬩欢
    'event RewardsDistributed(bytes32 indexed orderId, uint256 totalReward)',
    'event RewardsClaimed(address indexed feeder, uint256 amount)',
    'event PenaltyApplied(address indexed feeder, uint8 level, string reason, uint256 slashAmount)',
    'event FeederBanned(address indexed feeder)',
];
/** FeedEngine (UUPS 闂ㄩ潰涓诲悎绾? */
const FEED_ENGINE_ABI = [
    // 鍠備环鍛樼鐞?
    'function registerFeeder(uint256 stakeAmount)',
    'function getFeederInfo(address feeder) view returns (bool registered, uint8 rank, uint256 stakedAmount, uint256 xp, uint256 licenseTokenId)',
    'function isRegistered(address feeder) view returns (bool)',
    // 璐ㄦ娂
    'function stake(uint256 amount)',
    'function requestUnstake()',
    'function withdraw()',
    'function minimumStake() view returns (uint256)',
    'function unstakeCooldown() view returns (uint256)',
    // 鎶㈠崟
    'function grabOrder(bytes32 orderId)',
    'function getOrderFeeders(bytes32 orderId) view returns (address[])',
    // XP 涓庣瓑绾?
    'function awardXP(address feeder, uint256 amount, string reason)',
    // 绠＄悊
    'function setMinimumStake(uint256 amount)',
    'function setUnstakeCooldown(uint256 seconds)',
    // 浜嬩欢
    'event FeederRegistered(address indexed feeder, uint256 stakeAmount, uint256 licenseTokenId)',
    'event Staked(address indexed feeder, uint256 amount)',
    'event UnstakeRequested(address indexed feeder, uint256 unlockTime)',
    'event Withdrawn(address indexed feeder, uint256 amount)',
    'event OrderGrabbed(bytes32 indexed orderId, address indexed feeder)',
    'event XPAwarded(address indexed feeder, uint256 amount, string reason)',
    'event RankUpgraded(address indexed feeder, uint8 newRank)',
];
/** NST OptionsCore锛堝閮ㄥ鎴峰崗璁?- 浠呬簨浠剁洃鍚?+ 鍥炶皟锛?*/
const NST_ORDER_TUPLE_ABI = 'tuple(uint256 orderId, address buyer, address seller, string underlyingName, string underlyingCode, string market, string country, string refPrice, address settlementToken, uint8 contractStructure, uint8 direction, uint256 notionalUSDT, uint256 strikePrice, uint256 expiryTimestamp, uint256 premiumRate, uint256 premiumAmount, uint256 buyerPremiumReserve, uint256 initialMargin, uint256 currentMargin, uint256 buyerInitialMargin, uint256 buyerCurrentMargin, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 minMarginRate, uint256 maxPremiumRate, uint256 premiumEscrowAmount, uint256 premiumReleasedAmount, uint256 overnightRateBp, uint256 profitShareRate, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint8 exerciseDelay, uint8 sellerType, address designatedSeller, uint256 arbitrationWindow, uint256 marginCallDeadline, bool dividendAdjustment, uint8 feedRule, uint8 status, uint256 createdAt, uint256 matchedAt, uint256 settledAt, uint256 finalFeedRequestedAt, uint256 lastFeedPrice, uint256 dividendAmount)';
const NST_OPTIONS_CORE_ABI = [
    // 鍥炶皟鍐欏叆
    'function processFeedCallback(uint256 orderId, uint8 feedType, uint256 finalPrice)',
    // 鏌ヨ
    `function getOrder(uint256 orderId) view returns (${NST_ORDER_TUPLE_ABI})`,
    // 浜嬩欢
    'event FeedRequestEmitted(uint256 indexed orderId, string underlyingCode, string market, string country, uint8 feedType, uint8 tier, address indexed requester, uint256 notionalAmount, uint256 timestamp)',
];
// ============ Provider & Wallet ============
let provider = null;
let wallet = null;
/**
 * 鍒濆鍖栧尯鍧楅摼杩炴帴
 */
function initBlockchain() {
    const rpcUrl = process.env.NODE_ENV === 'production'
        ? process.env.BSC_RPC_URL
        : (process.env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com');
    if (!rpcUrl) {
        console.warn('鈿狅笍 Blockchain RPC URL not configured');
        return;
    }
    provider = new ethers_1.ethers.JsonRpcProvider(rpcUrl);
    const privateKey = process.env.BACKEND_PRIVATE_KEY;
    if (privateKey) {
        wallet = new ethers_1.ethers.Wallet(privateKey, provider);
        console.log(`馃攽 Wallet initialized: ${wallet.address}`);
    }
    console.log(`鉀擄笍 Connected to blockchain: ${rpcUrl}`);
    console.log(`馃搵 Contract addresses:`);
    Object.entries(exports.CONTRACT_ADDRESSES).forEach(([name, addr]) => {
        console.log(`   ${name}: ${addr}`);
    });
}
// ============ 鍚堢害瀹炰緥鑾峰彇 ============
/** 鑾峰彇 FEEDToken 鍚堢害 */
function getFeedTokenContract() {
    if (!provider)
        return null;
    return new ethers_1.ethers.Contract(exports.CONTRACT_ADDRESSES.FEED_TOKEN, FEED_TOKEN_ABI, wallet || provider);
}
/** 鑾峰彇 USDT 鍚堢害 */
function getUsdtTokenContract() {
    if (!provider || !exports.CONTRACT_ADDRESSES.USDT_TOKEN)
        return null;
    return new ethers_1.ethers.Contract(exports.CONTRACT_ADDRESSES.USDT_TOKEN, FEED_TOKEN_ABI, wallet || provider);
}
/** 鑾峰彇 FeederLicense NFT 鍚堢害 */
function getFeederLicenseContract() {
    if (!provider)
        return null;
    return new ethers_1.ethers.Contract(exports.CONTRACT_ADDRESSES.FEEDER_LICENSE, FEEDER_LICENSE_ABI, wallet || provider);
}
/** 鑾峰彇 FeedConsensus 鍚堢害 */
function getFeedConsensusContract() {
    if (!provider)
        return null;
    return new ethers_1.ethers.Contract(exports.CONTRACT_ADDRESSES.FEED_CONSENSUS, FEED_CONSENSUS_ABI, wallet || provider);
}
/** 鑾峰彇 RewardPenalty 鍚堢害 */
function getRewardPenaltyContract() {
    if (!provider)
        return null;
    return new ethers_1.ethers.Contract(exports.CONTRACT_ADDRESSES.REWARD_PENALTY, REWARD_PENALTY_ABI, wallet || provider);
}
/** 鑾峰彇 FeedEngine 涓诲悎绾?*/
function getFeedEngineContract() {
    if (!provider)
        return null;
    return new ethers_1.ethers.Contract(exports.CONTRACT_ADDRESSES.FEED_ENGINE, FEED_ENGINE_ABI, wallet || provider);
}
/** 鑾峰彇 NST OptionsCore 鍚堢害锛堝閮ㄥ鎴峰崗璁級 */
function getNstOptionsCoreContract() {
    if (!provider || !exports.CONTRACT_ADDRESSES.NST_OPTIONS_CORE)
        return null;
    return new ethers_1.ethers.Contract(exports.CONTRACT_ADDRESSES.NST_OPTIONS_CORE, NST_OPTIONS_CORE_ABI, wallet || provider);
}
// ============ 閾句笂鎿嶄綔 ============
/**
 * 閾句笂鎻愪氦浠锋牸鍝堝笇 (Commit 闃舵)
 * @param orderId - 璁㈠崟 UUID
 * @param priceHash - 浠锋牸鍝堝笇 (keccak256(abi.encodePacked(price, salt)))
 */
async function submitPriceHashOnChain(orderId, priceHash) {
    const contract = getFeedConsensusContract();
    if (!contract || !wallet) {
        console.warn('鉂?FeedConsensus contract or wallet not available');
        return null;
    }
    try {
        const tx = await contract.submitPriceHash(ethers_1.ethers.id(orderId), priceHash);
        const receipt = await tx.wait();
        console.log(`鉁?Price hash committed on-chain: ${receipt.hash}`);
        return receipt.hash;
    }
    catch (error) {
        console.error('鉂?Failed to submit price hash on-chain:', error);
        return null;
    }
}
/**
 * 閾句笂鎻ず浠锋牸 (Reveal 闃舵)
 * @param orderId - 璁㈠崟 UUID
 * @param price - 瀹為檯浠锋牸 (娴偣鏁?
 * @param salt - 鐩愬€?(瀛楃涓?
 */
async function revealPriceOnChain(orderId, price, salt) {
    const contract = getFeedConsensusContract();
    if (!contract || !wallet) {
        console.warn('鉂?FeedConsensus contract or wallet not available');
        return null;
    }
    try {
        const priceWei = ethers_1.ethers.parseUnits(price.toString(), 18);
        const tx = await contract.revealPrice(ethers_1.ethers.id(orderId), priceWei, ethers_1.ethers.id(salt));
        const receipt = await tx.wait();
        console.log(`鉁?Price revealed on-chain: ${receipt.hash}`);
        return receipt.hash;
    }
    catch (error) {
        console.error('鉂?Failed to reveal price on-chain:', error);
        return null;
    }
}
/**
 * 鎵归噺鎻愪氦浠锋牸鍝堝笇
 */
async function batchSubmitPriceHashOnChain(orderIds, priceHashes) {
    const contract = getFeedConsensusContract();
    if (!contract || !wallet) {
        console.warn('鉂?FeedConsensus contract or wallet not available');
        return null;
    }
    try {
        const bytes32OrderIds = orderIds.map(id => ethers_1.ethers.id(id));
        const tx = await contract.batchSubmitPriceHash(bytes32OrderIds, priceHashes);
        const receipt = await tx.wait();
        console.log(`鉁?Batch price hash committed: ${receipt.hash}`);
        return receipt.hash;
    }
    catch (error) {
        console.error('鉂?Failed to batch submit price hash:', error);
        return null;
    }
}
/**
 * 楠岃瘉 NFT 鎵х収鎵€鏈夋潈
 */
async function verifyNFTOwnership(tokenId, expectedOwner) {
    const contract = getFeederLicenseContract();
    if (!contract) {
        console.warn('鉂?FeederLicense contract not available');
        return false;
    }
    try {
        const owner = await contract.ownerOf(tokenId);
        return owner.toLowerCase() === expectedOwner.toLowerCase();
    }
    catch (error) {
        console.error('鉂?Failed to verify NFT ownership:', error);
        return false;
    }
}
async function getFeedConsensusChainContext(feeder) {
    if (!provider) {
        throw new Error('Blockchain provider not initialized');
    }
    const network = await provider.getNetwork();
    let nonce;
    if (feeder) {
        const contract = getFeedConsensusContract();
        if (!contract)
            throw new Error('FeedConsensus contract not configured');
        nonce = (await contract.feedNonces(feeder)).toString();
    }
    return {
        chainId: Number(network.chainId),
        verifyingContract: exports.CONTRACT_ADDRESSES.FEED_CONSENSUS,
        nonce,
    };
}
async function ensureFeedOrderOnChain(input) {
    const contract = getFeedConsensusContract();
    if (!contract || !wallet)
        throw new Error('FeedConsensus relayer not configured');
    const orderIdBytes32 = ethers_1.ethers.id(input.orderId);
    const phase = Number(await contract.getOrderPhase(orderIdBytes32));
    if (phase !== 0)
        return;
    const notionalWei = ethers_1.ethers.parseUnits(Math.max(input.notionalAmount || 0, 0).toString(), 18);
    const quorum = Math.max(1, Math.floor(input.quorum || 1));
    const tx = await contract.createOrder(orderIdBytes32, input.symbol || input.orderId, notionalWei, quorum);
    await tx.wait();
}
async function submitPriceHashForOnChain(input) {
    const contract = getFeedConsensusContract();
    if (!contract || !wallet)
        throw new Error('FeedConsensus relayer not configured');
    await ensureFeedOrderOnChain(input);
    const tx = await contract.submitPriceHashFor(ethers_1.ethers.id(input.orderId), ethers_1.ethers.getAddress(input.feeder), input.priceHash, BigInt(input.nonce), BigInt(input.deadline), input.signature);
    const receipt = await tx.wait();
    return receipt.hash;
}
async function revealPriceForOnChain(input) {
    const contract = getFeedConsensusContract();
    if (!contract || !wallet)
        throw new Error('FeedConsensus relayer not configured');
    const priceWei = ethers_1.ethers.parseUnits(input.price.toString(), 18);
    const tx = await contract.revealPriceFor(ethers_1.ethers.id(input.orderId), ethers_1.ethers.getAddress(input.feeder), priceWei, input.salt, BigInt(input.nonce), BigInt(input.deadline), input.signature);
    const receipt = await tx.wait();
    return receipt.hash;
}
/**
 * 鑾峰彇鐢ㄦ埛鐨?NFT 鎵х収鍒楄〃
 */
async function getUserNFTLicenses(userAddress) {
    const contract = getFeederLicenseContract();
    if (!contract)
        return [];
    try {
        const tokenIds = await contract.getTokensByOwner(userAddress);
        return tokenIds.map((id) => id.toString());
    }
    catch (error) {
        console.error('鉂?Failed to get user NFT licenses:', error);
        return [];
    }
}
/**
 * 鑾峰彇鍠備环鍛橀摼涓婁俊鎭?
 */
async function getFeederOnChainInfo(feederAddress) {
    const engine = getFeedEngineContract();
    if (!engine)
        return null;
    try {
        const info = await engine.getFeederInfo(feederAddress);
        return {
            registered: info.registered,
            rank: Number(info.rank),
            stakedAmount: ethers_1.ethers.formatUnits(info.stakedAmount, 18),
            xp: Number(info.xp),
            licenseTokenId: info.licenseTokenId.toString(),
        };
    }
    catch (error) {
        console.error('鉂?Failed to get feeder on-chain info:', error);
        return null;
    }
}
/**
 * 鑾峰彇閾句笂璐ㄦ娂閲戦
 */
async function getOnChainStake(userAddress) {
    const engine = getFeedEngineContract();
    if (!engine)
        return 0;
    try {
        const info = await engine.getFeederInfo(userAddress);
        return parseFloat(ethers_1.ethers.formatUnits(info.stakedAmount, 18));
    }
    catch (error) {
        console.error('鉂?Failed to get on-chain stake:', error);
        return 0;
    }
}
/**
 * 鏌ヨ寰呴鍙栧鍔?
 */
async function getPendingRewards(feederAddress) {
    const rp = getRewardPenaltyContract();
    if (!rp)
        return '0';
    try {
        const amount = await rp.pendingRewards(feederAddress);
        return ethers_1.ethers.formatUnits(amount, 18);
    }
    catch (error) {
        console.error('鉂?Failed to get pending rewards:', error);
        return '0';
    }
}
/**
 * 鏌ヨ鏄惁琚案涔呭皝绂?
 */
async function isFeederBanned(feederAddress) {
    const rp = getRewardPenaltyContract();
    if (!rp)
        return false;
    try {
        return await rp.permanentlyBanned(feederAddress);
    }
    catch (error) {
        console.error('鉂?Failed to check ban status:', error);
        return false;
    }
}
/**
 * 鑾峰彇 FEED 浠ｅ竵浣欓
 */
async function getFeedBalance(userAddress) {
    const token = getFeedTokenContract();
    if (!token)
        return '0';
    try {
        const balance = await token.balanceOf(userAddress);
        return ethers_1.ethers.formatUnits(balance, 18);
    }
    catch (error) {
        console.error('鉂?Failed to get FEED balance:', error);
        return '0';
    }
}
async function getUsdtBalance(userAddress) {
    const token = getUsdtTokenContract();
    if (!token)
        return '0';
    try {
        const balance = await token.balanceOf(userAddress);
        return ethers_1.ethers.formatUnits(balance, 18);
    }
    catch (error) {
        console.error('鉂?Failed to get USDT balance:', error);
        return '0';
    }
}
async function getNativeBalance(userAddress) {
    if (!provider)
        return '0';
    try {
        const balance = await provider.getBalance(userAddress);
        return ethers_1.ethers.formatUnits(balance, 18);
    }
    catch (error) {
        console.error('鉂?Failed to get native balance:', error);
        return '0';
    }
}
// ============ 绛惧悕楠岃瘉 ============
/**
 * 楠岃瘉閽卞寘绛惧悕
 */
function verifySignature(message, signature, expectedAddress) {
    try {
        const recoveredAddress = ethers_1.ethers.verifyMessage(message, signature);
        return recoveredAddress.toLowerCase() === expectedAddress.toLowerCase();
    }
    catch (error) {
        console.error('鉂?Signature verification failed:', error);
        return false;
    }
}
/**
 * 鐢熸垚绛惧悕娑堟伅
 */
function generateSignMessage(nonce) {
    return `Welcome to Feed Engine!\n\nSign this message to authenticate.\n\nNonce: ${nonce}`;
}
/**
 * 鐢熸垚闅忔満 nonce
 */
function generateNonce() {
    return ethers_1.ethers.hexlify(ethers_1.ethers.randomBytes(16));
}
//# sourceMappingURL=blockchain.service.js.map