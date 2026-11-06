export const MARKET_LISTING_VALIDITY_SECONDS = 60 * 60;
export const MAX_QUOTES_PER_BUYER_RFQ = 5;

type MarketLifecycleOrder = {
  createdAt?: number | bigint | string;
  expiryTimestamp?: number | bigint | string;
};

export function getMarketListingExpiresAt(order: MarketLifecycleOrder | null | undefined) {
  const createdAt = Number(order?.createdAt || 0);
  const contractExpiresAt = Number(order?.expiryTimestamp || 0);
  const rfqExpiresAt = createdAt > 0 ? createdAt + MARKET_LISTING_VALIDITY_SECONDS : 0;

  if (rfqExpiresAt > 0 && contractExpiresAt > 0) {
    return Math.min(rfqExpiresAt, contractExpiresAt);
  }
  return rfqExpiresAt || contractExpiresAt;
}

export function isMarketListingExpired(
  order: MarketLifecycleOrder | null | undefined,
  nowTimestamp = Math.floor(Date.now() / 1000),
) {
  const expiresAt = getMarketListingExpiresAt(order);
  return expiresAt > 0 && nowTimestamp >= expiresAt;
}

export function isBuyerRfqOpenForMarket(
  order: MarketLifecycleOrder & { status?: number | string },
  activeQuoteCount = 0,
  nowTimestamp = Math.floor(Date.now() / 1000),
) {
  return isBuyerRfqVisibleInMarket(order, nowTimestamp)
    && activeQuoteCount < MAX_QUOTES_PER_BUYER_RFQ;
}

export function isBuyerRfqVisibleInMarket(
  order: MarketLifecycleOrder & { status?: number | string },
  nowTimestamp = Math.floor(Date.now() / 1000),
) {
  const status = Number(order.status);
  return (status === 0 || status === 1 || order.status === 'RFQ_CREATED' || order.status === 'QUOTING')
    && !isMarketListingExpired(order, nowTimestamp);
}

export function isSellerOrderOpenForMarket(
  order: MarketLifecycleOrder & { status?: number | string; buyer?: string; seller?: string },
  nowTimestamp = Math.floor(Date.now() / 1000),
) {
  const status = Number(order.status);
  const buyer = String(order.buyer || '').toLowerCase();
  const seller = String(order.seller || '').toLowerCase();
  const zero = '0x0000000000000000000000000000000000000000';
  const pendingStatus = status === 0 || order.status === 'PENDING' || order.status === 'RFQ_CREATED';
  return pendingStatus && seller !== zero && buyer === zero && !isMarketListingExpired(order, nowTimestamp);
}

export function getMarketListingStatusLabel(
  order: MarketLifecycleOrder | null | undefined,
  nowTimestamp = Math.floor(Date.now() / 1000),
) {
  return isMarketListingExpired(order, nowTimestamp) ? '已过期，不可成交' : '询价中';
}
