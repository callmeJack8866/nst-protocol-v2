"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isInitialFeedTimeoutEligible = isInitialFeedTimeoutEligible;
// MATCHED is also used AFTER initial feed. Price, not status alone, separates
// feed waiting from seller confirmation. New windows expire at the deadline;
// old zero-deadline orders retain their original strict greater-than boundary.
function isInitialFeedTimeoutEligible(order, chainTimestamp, deadlineSeconds) {
    const status = Number(order.status);
    const feedDeadline = Number(order.initialFeedExpiresAt || 0);
    if (feedDeadline > 0) {
        const deadline = BigInt(order.strikePrice) > 0n ? Number(order.sellerConfirmationExpiresAt || 0) : feedDeadline;
        return (status === 2 || status === 3) && deadline > 0 && chainTimestamp >= deadline;
    }
    const acceptedAt = Number(order.matchedAt);
    return (status === 2 || status === 3)
        && BigInt(order.strikePrice) === 0n
        && acceptedAt > 0
        && Number.isSafeInteger(deadlineSeconds) && deadlineSeconds > 0
        && chainTimestamp > acceptedAt + deadlineSeconds;
}
