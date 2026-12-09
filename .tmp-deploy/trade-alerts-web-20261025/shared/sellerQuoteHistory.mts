function quoteField(quote: Record<string, unknown>, key: string, index: number) {
  const named = quote?.[key];
  if (named !== undefined && named !== null) return named;
  return quote?.[String(index)];
}

export function selectLatestSellerQuote<T extends Record<string, unknown>>(
  quotes: T[],
  sellerAddress: string
) {
  const normalizedSeller = sellerAddress.toLowerCase();
  return quotes
    .filter((quote) => String(quoteField(quote, 'seller', 2) || '').toLowerCase() === normalizedSeller)
    .reduce<T | null>((latest, quote) => {
      if (!latest) return quote;
      const latestId = Number(quoteField(latest, 'quoteId', 0) || 0);
      const quoteId = Number(quoteField(quote, 'quoteId', 0) || 0);
      return quoteId > latestId ? quote : latest;
    }, null);
}

/** Project earlier quotes from the same order snapshot, without any per-quote reads. */
export function getEarlierSellerQuotes(
  quotes: readonly Record<string, unknown>[], sellerAddress: string, orderId: number, latestQuoteId: number,
) {
  const seller = sellerAddress.toLowerCase();
  if (!seller || !Number.isSafeInteger(orderId) || orderId <= 0 || !Number.isSafeInteger(latestQuoteId)) return [];
  const earlier = new Map<number, SellerQuoteHistoryEntry>();
  for (const quote of quotes) {
    const quoteId = Number(quoteField(quote, 'quoteId', 0));
    if (!Number.isSafeInteger(quoteId) || quoteId <= 0 || quoteId >= latestQuoteId
      || Number(quoteField(quote, 'orderId', 1)) !== orderId
      || String(quoteField(quote, 'seller', 2) || '').toLowerCase() !== seller) continue;
    earlier.set(quoteId, {
      quoteId, orderId, seller,
      status: Number(quoteField(quote, 'status', 20)),
      createdAt: Number(quoteField(quote, 'createdAt', 18)),
      expiresAt: Number(quoteField(quote, 'expiresAt', 19)),
      premiumRate: Number(quoteField(quote, 'premiumRate', 4)),
      marginRate: Number(quoteField(quote, 'marginRate', 6)),
      overnightRateBp: Number(quoteField(quote, 'overnightRateBp', 8)),
      profitShareRate: Number(quoteField(quote, 'profitShareRate', 9)),
    });
  }
  return [...earlier.values()].sort((a, b) => b.quoteId - a.quoteId);
}

export type SellerQuoteHistoryEntry = {
  quoteId: number;
  orderId: number;
  seller: string;
  status: number;
  createdAt: number;
  expiresAt: number;
  premiumRate: number;
  marginRate: number;
  overnightRateBp: number;
  profitShareRate: number;
};

export function selectSellerQuotedOrderIds<T extends Record<string, unknown>>(
  quotes: T[],
  sellerAddress: string
) {
  const normalizedSeller = sellerAddress.toLowerCase();
  return Array.from(new Set(
    quotes
      .filter((quote) => String(quoteField(quote, 'seller', 2) || '').toLowerCase() === normalizedSeller)
      .map((quote) => Number(quoteField(quote, 'orderId', 1) || 0))
      .filter((orderId) => Number.isInteger(orderId) && orderId > 0)
  )).sort((a, b) => b - a);
}
