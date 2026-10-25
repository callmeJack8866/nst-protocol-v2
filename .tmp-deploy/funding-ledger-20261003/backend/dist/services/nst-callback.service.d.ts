export interface CallbackPayload {
    orderId: string;
    externalOrderId?: string;
    externalRequestId?: string;
    sourceProtocol: string;
    consensusPrice: number;
    averageDeviation: number;
    feederCount: number;
    timestamp: string;
    status: 'CONSENSUS_REACHED' | 'CONSENSUS_FAILED';
    ipfsHash?: string;
}
interface CallbackResult {
    success: boolean;
    statusCode?: number;
    attempts: number;
    error?: string;
}
export declare function sendProtocolWebhook(order: any, event: string, data: unknown): Promise<CallbackResult | null>;
export declare function sendConsensusCallback(callbackUrl: string, payload: CallbackPayload): Promise<CallbackResult>;
export declare function buildCallbackPayload(order: any, consensusPrice: number, deviations: {
    feederId: string;
    deviation: number;
}[]): CallbackPayload | null;
export {};
//# sourceMappingURL=nst-callback.service.d.ts.map