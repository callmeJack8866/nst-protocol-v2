/**
 * Contract Data Types
 * TypeScript interfaces for data structures returned from smart contracts
 */

export interface Order {
    orderId: number;
    buyer: string;
    seller: string;
    underlyingName: string;
    underlyingCode: string;
    market: string;
    country: string;
    refPrice: string;
    direction: 'Call' | 'Put';
    notionalUSDT: number;
    strikePrice: number;
    expiryTimestamp: number;
    premiumRate: number;
    premiumAmount: number;
    initialMargin: number;
    currentMargin: number;
    minMarginRate: number;
    liquidationRule: 'NoLiquidation' | 'ConsecutiveLimitUp' | 'ConsecutiveDailyGain';
    consecutiveDays: number;
    dailyLimitPercent: number;
    exerciseDelay: number;
    sellerType: 'FreeSeller' | 'SeatSeller' | 'DesignatedSeller';
    designatedSeller: string;
    arbitrationWindow: number;
    marginCallDeadline: number;
    dividendAdjustment: boolean;
    feedRule: 'NormalFeed' | 'VolumeBasedFeed';
    status: OrderStatus;
    createdAt: number;
    matchedAt: number;
    settledAt: number;
    lastFeedPrice: number;
}

export type OrderStatus =
    | 'RFQ_CREATED'
    | 'QUOTING'
    | 'MATCHED'
    | 'WAITING_INITIAL_FEED'
    | 'LIVE'
    | 'WAITING_FINAL_FEED'
    | 'PENDING_SETTLEMENT'
    | 'ARBITRATION'
    | 'SETTLED'
    | 'LIQUIDATED'
    | 'CANCELLED';

export interface Quote {
    quoteId: number;
    orderId: number;
    seller: string;
    sellerType: 'FreeSeller' | 'SeatSeller' | 'DesignatedSeller';
    premiumRate: number;
    premiumAmount: number;
    marginRate: number;
    marginAmount: number;
    liquidationRule: 'NoLiquidation' | 'ConsecutiveLimitUp' | 'ConsecutiveDailyGain';
    consecutiveDays: number;
    dailyLimitPercent: number;
    createdAt: number;
    expiresAt: number;
    status: QuoteStatus;
    changedFieldsCount?: number;
    cancelledAt?: number;
    buyerProcessedAt?: number;
    archivedBySeller?: boolean;
    archivedAt?: number;
    version?: number;
}

export type QuoteStatus = 'Active' | 'Accepted' | 'Rejected' | 'Expired' | 'Cancelled';

export interface FeedRequest {
    requestId: number;
    orderId: number;
    feedType: 'Initial' | 'Dynamic' | 'Final' | 'Arbitration';
    tier: 'Tier_5_3' | 'Tier_7_5' | 'Tier_10_7';
    deadline: number;
    createdAt: number;
    totalFeeders: number;
    submittedCount: number;
    finalPrice: number;
    finalized: boolean;
}

export interface Feeder {
    feederAddress: string;
    stakedAmount: number;
    completedFeeds: number;
    rejectedFeeds: number;
    registeredAt: number;
    isActive: boolean;
    isBlacklisted: boolean;
}

export interface UserPoints {
    totalPoints: number;
    claimedPoints: number;
    availablePoints: number;
    lastUpdateTime: number;
}

export interface Airdrop {
    airdropId: number;
    totalNSTPool: number;
    startTime: number;
    endTime: number;
    snapshotTotalPoints: number;
    isFinalized: boolean;
}

export interface Seat {
    owner: string;
    depositAmount: number;
    nstStaked: number;
    stakeStartTime: number;
    currentExposure: number;
    maxExposure: number;
    isActive: boolean;
}
