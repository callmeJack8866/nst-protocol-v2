/**
 * 鍏辫瘑璁＄畻鏈嶅姟
 */
interface ConsensusResult {
    consensusPrice: number;
    deviations: {
        feederId: string;
        deviation: number;
        reward: number;
        xp: number;
    }[];
    isValid: boolean;
}
/**
 * 璁＄畻鍏辫瘑浠锋牸锛堜腑浣嶆暟锛?
 */
export declare function calculateMedianPrice(prices: number[]): number;
/**
 * 鍘绘帀鏈€楂樻渶浣庡悗璁＄畻骞冲潎鍊?
 */
export declare function calculateTrimmedMean(prices: number[]): number;
/**
 * 鍘绘帀鏈€楂樻渶浣庡悗璁＄畻涓綅鏁?
 */
export declare function calculateTrimmedMedian(prices: number[]): number;
/**
 * 鍏辫瘑绠楁硶绫诲瀷
 */
export type ConsensusAlgorithm = 'MEDIAN' | 'TRIMMED_MEAN' | 'TRIMMED_MEDIAN';
/**
 * 鏍规嵁鍚嶄箟鏈噾閫夋嫨鍏辫瘑绠楁硶
 * <10涓? 涓綅鏁?
 * 10-100涓? 涓綅鏁?
 * 100-500涓? 鍘绘帀鏈€楂樻渶浣庡悗骞冲潎
 * >500涓? 鍘绘帀鏈€楂樻渶浣庡悗涓綅鏁?
 */
export declare function selectConsensusAlgorithm(notionalAmount: number): ConsensusAlgorithm;
/**
 * 鑾峰彇鍏辫瘑鍠備环鍛樻暟閲忚姹?
 */
export declare function getRequiredFeeders(notionalAmount: number): {
    count: number;
    threshold: string;
};
/**
 * 璁＄畻鍏辫瘑浠锋牸锛堟牴鎹畻娉曠被鍨嬶級
 */
export declare function calculateConsensusPrice(prices: number[], algorithm: ConsensusAlgorithm): number;
/**
 * 璁＄畻鍋忓樊鐧惧垎姣?
 */
export declare function calculateDeviation(price: number, consensusPrice: number): number;
/**
 * 澶勭悊璁㈠崟鍏辫瘑
 */
export declare function processOrderConsensus(orderId: string): Promise<ConsensusResult | null>;
export {};
//# sourceMappingURL=consensus.service.d.ts.map