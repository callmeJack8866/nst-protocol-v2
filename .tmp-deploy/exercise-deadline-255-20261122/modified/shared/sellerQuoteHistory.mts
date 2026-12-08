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
