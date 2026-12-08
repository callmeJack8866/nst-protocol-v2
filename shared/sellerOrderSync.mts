import { ORDER_STATUS } from '../frontend/src/constants/orderStatus.ts';

function orderIdOf(order: Record<string, unknown>) {
  const orderId = Number(order.orderId || 0);
  return Number.isFinite(orderId) ? orderId : 0;
}

function statusOf(order: Record<string, unknown>) {
  const status = Number(order.status || 0);
  return Number.isFinite(status) ? status : 0;
}

function lifecycleRank(status: number) {
  switch (status) {
    case ORDER_STATUS.RFQ_CREATED:
      return 0;
    case ORDER_STATUS.QUOTING:
      return 1;
    case ORDER_STATUS.WAITING_INITIAL_FEED:
      return 2;
    case ORDER_STATUS.MATCHED:
      return 3;
    case ORDER_STATUS.LIVE:
      return 4;
    case ORDER_STATUS.WAITING_FINAL_FEED:
      return 5;
    case ORDER_STATUS.PENDING_SETTLEMENT:
      return 6;
    case ORDER_STATUS.ARBITRATION:
      return 7;
    case ORDER_STATUS.SETTLED:
      return 8;
    case ORDER_STATUS.LIQUIDATED:
      return 9;
    case ORDER_STATUS.CANCELLED:
      return 10;
    default:
      return -1;
  }
}

const LIFECYCLE_FIELDS = [
  'status',
  'strikePrice',
  'lastFeedPrice',
  'matchedAt',
  'settledAt',
  'finalFeedRequestedAt',
  'initialFeedExpiresAt',
  'sellerConfirmationExpiresAt',
  'initialWindowsRead',
] as const;

function hasPositiveValue(value: unknown) {
  if (typeof value === 'bigint') return value > 0n;
  const numeric = Number(value || 0);
  return Number.isFinite(numeric) && numeric > 0;
}

function preserveAuthoritativeLifecycle<T extends Record<string, unknown>>(
  previousOrder: T,
  freshOrder: T,
) {
  const previousStatus = statusOf(previousOrder);
  const freshStatus = statusOf(freshOrder);
  const merged = { ...previousOrder, ...freshOrder } as T;
  const writableMerged = merged as Record<string, unknown>;

  if (lifecycleRank(freshStatus) < lifecycleRank(previousStatus)) {
    LIFECYCLE_FIELDS.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(previousOrder, field)) {
        writableMerged[field] = previousOrder[field];
      }
    });
    return merged;
  }

  if (freshStatus === previousStatus) {
    LIFECYCLE_FIELDS.slice(1).forEach((field) => {
      if (hasPositiveValue(previousOrder[field]) && !hasPositiveValue(freshOrder[field])) {
        writableMerged[field] = previousOrder[field];
      }
    });
  }

  return merged;
}

function normalizeSellerOrderRecord<T extends Record<string, unknown>>(order: T): T {
  if (statusOf(order) < ORDER_STATUS.LIVE || !order.sellerQuotePending) return order;
  return { ...order, sellerQuotePending: false } as T;
}

export function mergeOrderSnapshot<T extends Record<string, unknown>>(
  previousOrder: T,
  freshOrder: T,
) {
  return normalizeSellerOrderRecord(preserveAuthoritativeLifecycle(previousOrder, freshOrder));
}

export function mergeAuthoritativeOrderSnapshot<T extends Record<string, unknown>>(
  previousOrder: T,
  freshOrder: T,
) {
  return normalizeSellerOrderRecord({ ...previousOrder, ...freshOrder } as T);
}

export function promoteConfirmedOrderToHolding<T extends Record<string, unknown>>(order: T): T {
  return normalizeSellerOrderRecord({
    ...order,
    status: ORDER_STATUS.LIVE,
    sellerQuotePending: false,
  } as T);
}

export function mergeSellerOrderSnapshots<T extends Record<string, unknown>>(
  previousOrders: T[],
  freshOrders: T[]
) {
  const byId = new Map<number, T>();

  previousOrders.forEach((order) => {
    const orderId = orderIdOf(order);
    if (orderId) byId.set(orderId, normalizeSellerOrderRecord(order));
  });

  freshOrders.forEach((freshOrder) => {
    const orderId = orderIdOf(freshOrder);
    if (!orderId) return;

    const previousOrder = byId.get(orderId);
    byId.set(
      orderId,
      previousOrder ? mergeOrderSnapshot(previousOrder, freshOrder) : normalizeSellerOrderRecord(freshOrder)
    );
  });

  return Array.from(byId.values());
}
