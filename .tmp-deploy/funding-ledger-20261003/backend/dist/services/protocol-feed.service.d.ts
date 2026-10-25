export interface CreateFeedRequestInput {
    symbol: string;
    market: string;
    country: string;
    exchange: string;
    feedType: string;
    notionalAmount: number | string;
    specialConditions?: unknown;
    callbackUrl?: string;
    externalOrderId?: string;
    externalRequestId?: string;
    referencePrice?: number | string | null;
    refPrice?: number | string | null;
    suggestedPrice?: number | string | null;
    referenceSource?: string;
    rewardAmount?: number | string;
    grabTimeout?: number;
    feedTimeout?: number;
}
export declare function normalizePrice(value: unknown): number | null;
export declare function formatProtocolOrder(order: any): {
    id: any;
    orderId: any;
    symbol: any;
    market: any;
    country: any;
    exchange: any;
    feedType: any;
    notionalAmount: any;
    requiredFeeders: any;
    consensusThreshold: any;
    status: any;
    finalPrice: any;
    referencePrice: any;
    suggestedPrice: any;
    referenceSource: any;
    sourceProtocol: any;
    externalOrderId: any;
    externalRequestId: any;
    ipfsHash: any;
    settledAt: any;
    expiresAt: any;
    createdAt: any;
};
export declare function createProtocolFeedRequest(client: any, input: CreateFeedRequestInput): Promise<{
    order: any;
    created: boolean;
}>;
export declare function getClientOrder(client: any, orderId: string): Promise<any>;
export declare function getProtocolOrderStatus(client: any, orderId: string): Promise<{
    submissionCount: number;
    isExpired: boolean;
    id: any;
    orderId: any;
    symbol: any;
    market: any;
    country: any;
    exchange: any;
    feedType: any;
    notionalAmount: any;
    requiredFeeders: any;
    consensusThreshold: any;
    status: any;
    finalPrice: any;
    referencePrice: any;
    suggestedPrice: any;
    referenceSource: any;
    sourceProtocol: any;
    externalOrderId: any;
    externalRequestId: any;
    ipfsHash: any;
    settledAt: any;
    expiresAt: any;
    createdAt: any;
}>;
export declare function getProtocolOrderResult(client: any, orderId: string): Promise<{
    settled: boolean;
    order: {
        id: any;
        status: any;
        message: string;
    };
    result?: undefined;
} | {
    settled: boolean;
    result: {
        orderId: any;
        externalOrderId: any;
        externalRequestId: any;
        consensusPrice: any;
        referencePrice: any;
        suggestedPrice: any;
        referenceSource: any;
        settledAt: any;
        feederCount: number;
        submissions: {
            feederId: string;
            price: number | null;
            deviation: number | null;
            rewardEarned: number | null;
            xpEarned: number | null;
            submittedAt: Date;
            isValid: boolean;
        }[];
        ipfsHash: any;
    };
    order?: undefined;
}>;
export declare function listProtocolOrders(client: any, query: Record<string, unknown>): Promise<{
    orders: {
        id: any;
        orderId: any;
        symbol: any;
        market: any;
        country: any;
        exchange: any;
        feedType: any;
        notionalAmount: any;
        requiredFeeders: any;
        consensusThreshold: any;
        status: any;
        finalPrice: any;
        referencePrice: any;
        suggestedPrice: any;
        referenceSource: any;
        sourceProtocol: any;
        externalOrderId: any;
        externalRequestId: any;
        ipfsHash: any;
        settledAt: any;
        expiresAt: any;
        createdAt: any;
    }[];
    pagination: {
        total: number;
        limit: number;
        offset: number;
        hasMore: boolean;
    };
}>;
//# sourceMappingURL=protocol-feed.service.d.ts.map