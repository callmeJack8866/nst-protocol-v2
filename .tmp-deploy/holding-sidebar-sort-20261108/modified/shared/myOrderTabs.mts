import { ORDER_STATUS } from '../frontend/src/constants/orderStatus.ts';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

const PRE_TRADE_STATUSES = new Set<number>([
  ORDER_STATUS.RFQ_CREATED,
  ORDER_STATUS.QUOTING,
  ORDER_STATUS.MATCHED,
  ORDER_STATUS.WAITING_INITIAL_FEED,
]);

export type PreTradeOrderTab = 'inquiry' | 'quote';

function sameAddress(left?: unknown, right?: unknown) {
  return Boolean(
    left &&
    right &&
    String(left).toLowerCase() === String(right).toLowerCase()
  );
}

export function getPreTradeOrderTab(
  order: Record<string, unknown>,
  account?: string | null
): PreTradeOrderTab | null {
  const status = Number(order.status || 0);
  if (!account || !PRE_TRADE_STATUSES.has(status)) return null;

  if (order.sellerQuotePending || sameAddress(order.seller, account)) {
    return 'quote';
  }

  const buyer = String(order.buyer || ZERO_ADDRESS).toLowerCase();
  if (buyer !== ZERO_ADDRESS && sameAddress(buyer, account)) {
    return 'inquiry';
  }

  return null;
}
