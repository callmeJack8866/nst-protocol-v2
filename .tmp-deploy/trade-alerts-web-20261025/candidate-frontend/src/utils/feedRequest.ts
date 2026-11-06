export type FeedRequestTuple = {
  requestId: bigint;
  orderId: bigint;
  feedType: bigint | number;
  tier: bigint | number;
  deadline: bigint;
  createdAt: bigint;
  totalFeeders: bigint;
  submittedCount: bigint;
  finalPrice: bigint;
  finalized: boolean;
  requester: string;
};

// ethers Result tuple names are accessible but not enumerable. Copy each field
// explicitly so consumers can safely spread and filter the returned record.
export function decodeFeedRequest(request: FeedRequestTuple) {
  return {
    requestId: request.requestId,
    orderId: request.orderId,
    feedType: Number(request.feedType),
    tier: Number(request.tier),
    deadline: request.deadline,
    createdAt: request.createdAt,
    totalFeeders: request.totalFeeders,
    submittedCount: request.submittedCount,
    finalPrice: request.finalPrice,
    finalized: request.finalized,
    requester: request.requester,
  };
}
