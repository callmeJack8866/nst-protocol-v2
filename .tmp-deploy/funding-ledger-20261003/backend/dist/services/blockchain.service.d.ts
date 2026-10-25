import { ethers } from 'ethers';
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
export declare const CONTRACT_ADDRESSES: {
    FEED_TOKEN: string;
    FEEDER_LICENSE: string;
    FEED_CONSENSUS: string;
    REWARD_PENALTY: string;
    FEED_ENGINE: string;
    USDT_TOKEN: string;
    NST_OPTIONS_CORE: string;
    NST_FEED_PROTOCOL: string;
};
/**
 * 鍒濆鍖栧尯鍧楅摼杩炴帴
 */
export declare function initBlockchain(): void;
/** 鑾峰彇 FEEDToken 鍚堢害 */
export declare function getFeedTokenContract(): ethers.Contract | null;
/** 鑾峰彇 USDT 鍚堢害 */
export declare function getUsdtTokenContract(): ethers.Contract | null;
/** 鑾峰彇 FeederLicense NFT 鍚堢害 */
export declare function getFeederLicenseContract(): ethers.Contract | null;
/** 鑾峰彇 FeedConsensus 鍚堢害 */
export declare function getFeedConsensusContract(): ethers.Contract | null;
/** 鑾峰彇 RewardPenalty 鍚堢害 */
export declare function getRewardPenaltyContract(): ethers.Contract | null;
/** 鑾峰彇 FeedEngine 涓诲悎绾?*/
export declare function getFeedEngineContract(): ethers.Contract | null;
/** 鑾峰彇 NST OptionsCore 鍚堢害锛堝閮ㄥ鎴峰崗璁級 */
export declare function getNstOptionsCoreContract(): ethers.Contract | null;
/**
 * 閾句笂鎻愪氦浠锋牸鍝堝笇 (Commit 闃舵)
 * @param orderId - 璁㈠崟 UUID
 * @param priceHash - 浠锋牸鍝堝笇 (keccak256(abi.encodePacked(price, salt)))
 */
export declare function submitPriceHashOnChain(orderId: string, priceHash: string): Promise<string | null>;
/**
 * 閾句笂鎻ず浠锋牸 (Reveal 闃舵)
 * @param orderId - 璁㈠崟 UUID
 * @param price - 瀹為檯浠锋牸 (娴偣鏁?
 * @param salt - 鐩愬€?(瀛楃涓?
 */
export declare function revealPriceOnChain(orderId: string, price: number, salt: string): Promise<string | null>;
/**
 * 鎵归噺鎻愪氦浠锋牸鍝堝笇
 */
export declare function batchSubmitPriceHashOnChain(orderIds: string[], priceHashes: string[]): Promise<string | null>;
/**
 * 楠岃瘉 NFT 鎵х収鎵€鏈夋潈
 */
export declare function verifyNFTOwnership(tokenId: string, expectedOwner: string): Promise<boolean>;
export type FeedRelayCommitInput = {
    orderId: string;
    feeder: string;
    priceHash: string;
    nonce: string | number | bigint;
    deadline: string | number | bigint;
    signature: string;
    symbol: string;
    notionalAmount: number;
    quorum: number;
};
export type FeedRelayRevealInput = {
    orderId: string;
    feeder: string;
    price: string | number;
    salt: string;
    nonce: string | number | bigint;
    deadline: string | number | bigint;
    signature: string;
};
export declare function getFeedConsensusChainContext(feeder?: string): Promise<{
    chainId: number;
    verifyingContract: string;
    nonce?: string;
}>;
export declare function submitPriceHashForOnChain(input: FeedRelayCommitInput): Promise<string>;
export declare function revealPriceForOnChain(input: FeedRelayRevealInput): Promise<string>;
/**
 * 鑾峰彇鐢ㄦ埛鐨?NFT 鎵х収鍒楄〃
 */
export declare function getUserNFTLicenses(userAddress: string): Promise<string[]>;
/**
 * 鑾峰彇鍠備环鍛橀摼涓婁俊鎭?
 */
export declare function getFeederOnChainInfo(feederAddress: string): Promise<{
    registered: any;
    rank: number;
    stakedAmount: string;
    xp: number;
    licenseTokenId: any;
} | null>;
/**
 * 鑾峰彇閾句笂璐ㄦ娂閲戦
 */
export declare function getOnChainStake(userAddress: string): Promise<number>;
/**
 * 鏌ヨ寰呴鍙栧鍔?
 */
export declare function getPendingRewards(feederAddress: string): Promise<string>;
/**
 * 鏌ヨ鏄惁琚案涔呭皝绂?
 */
export declare function isFeederBanned(feederAddress: string): Promise<boolean>;
/**
 * 鑾峰彇 FEED 浠ｅ竵浣欓
 */
export declare function getFeedBalance(userAddress: string): Promise<string>;
export declare function getUsdtBalance(userAddress: string): Promise<string>;
export declare function getNativeBalance(userAddress: string): Promise<string>;
/**
 * 楠岃瘉閽卞寘绛惧悕
 */
export declare function verifySignature(message: string, signature: string, expectedAddress: string): boolean;
/**
 * 鐢熸垚绛惧悕娑堟伅
 */
export declare function generateSignMessage(nonce: string): string;
/**
 * 鐢熸垚闅忔満 nonce
 */
export declare function generateNonce(): string;
//# sourceMappingURL=blockchain.service.d.ts.map