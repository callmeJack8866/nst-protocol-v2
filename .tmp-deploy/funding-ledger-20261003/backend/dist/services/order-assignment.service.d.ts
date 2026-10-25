export type ReleasedAssignment = {
    orderId: string;
    releasedCount: number;
    status: string;
};
/**
 * Release reservations that never reached Commit within the order's grab window.
 * A failed wallet flow must not occupy the only feeder slot until the whole task expires.
 */
export declare function releaseAbandonedAssignments(orderId?: string): Promise<ReleasedAssignment[]>;
//# sourceMappingURL=order-assignment.service.d.ts.map