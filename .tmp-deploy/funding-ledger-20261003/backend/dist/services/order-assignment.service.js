"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.releaseAbandonedAssignments = releaseAbandonedAssignments;
const database_1 = __importDefault(require("../config/database"));
const ASSIGNMENT_STATUSES = ['GRABBED', 'FEEDING'];
/**
 * Release reservations that never reached Commit within the order's grab window.
 * A failed wallet flow must not occupy the only feeder slot until the whole task expires.
 */
async function releaseAbandonedAssignments(orderId) {
    const now = new Date();
    const candidates = await database_1.default.order.findMany({
        where: {
            ...(orderId ? { id: orderId } : {}),
            status: { in: [...ASSIGNMENT_STATUSES] },
            expiresAt: { gt: now },
            submissions: {
                some: {
                    priceHash: null,
                    committedAt: null,
                },
            },
        },
        select: {
            id: true,
            status: true,
            grabTimeout: true,
            requiredFeeders: true,
        },
    });
    const released = [];
    for (const order of candidates) {
        const grabWindowSeconds = Math.max(30, order.grabTimeout || 300);
        const staleBefore = new Date(now.getTime() - grabWindowSeconds * 1000);
        const result = await database_1.default.$transaction(async (tx) => {
            const deletion = await tx.priceSubmission.deleteMany({
                where: {
                    orderId: order.id,
                    priceHash: null,
                    committedAt: null,
                    createdAt: { lte: staleBefore },
                },
            });
            if (deletion.count === 0)
                return null;
            const remainingCount = await tx.priceSubmission.count({
                where: { orderId: order.id },
            });
            const nextStatus = remainingCount === 0
                ? 'OPEN'
                : remainingCount >= order.requiredFeeders
                    ? 'FEEDING'
                    : 'GRABBED';
            await tx.order.updateMany({
                where: {
                    id: order.id,
                    status: { in: [...ASSIGNMENT_STATUSES] },
                    expiresAt: { gt: now },
                },
                data: { status: nextStatus },
            });
            return {
                orderId: order.id,
                releasedCount: deletion.count,
                status: nextStatus,
            };
        });
        if (result)
            released.push(result);
    }
    return released;
}
//# sourceMappingURL=order-assignment.service.js.map