export type InitialFeedOrder = {
  status: number | bigint;
  matchedAt: number | bigint;
  strikePrice: number | bigint;
};

// MATCHED is also used AFTER initial feed. Price, not status alone, separates
// feed waiting from seller confirmation. Exactly at the deadline is not overdue.
export function isInitialFeedTimeoutEligible(order: InitialFeedOrder, chainTimestamp: number, deadlineSeconds: number) {
  const status = Number(order.status);
  const acceptedAt = Number(order.matchedAt);
  return (status === 2 || status === 3)
    && BigInt(order.strikePrice) === 0n
    && acceptedAt > 0
    && Number.isSafeInteger(deadlineSeconds) && deadlineSeconds > 0
    && chainTimestamp > acceptedAt + deadlineSeconds;
}
