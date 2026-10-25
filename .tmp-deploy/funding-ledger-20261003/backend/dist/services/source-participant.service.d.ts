type SourceOrder = {
    sourceProtocol?: string | null;
    externalOrderId?: string | null;
    externalRequestId?: string | null;
};
export declare class SourceParticipantNotEligibleError extends Error {
    readonly code = "SOURCE_PARTICIPANT_NOT_ELIGIBLE";
    constructor();
}
/** Prevent source-protocol counterparties from validating their own price request. */
export declare function assertIndependentFeeder(order: SourceOrder, feederAddress: string): Promise<void>;
export {};
//# sourceMappingURL=source-participant.service.d.ts.map