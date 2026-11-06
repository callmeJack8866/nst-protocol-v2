export interface HallQuote {
  quoteId: number;
  seller: string;
  status?: number;
  expiresAt?: number;
  premiumRate?: number;
}

export interface HallQuoteSnapshot<T extends HallQuote> {
  quotes: T[];
  revision: number;
  error: string;
}

// Wallet drafts and pending approvals never reserve a quote slot.
export function activeHallQuotes<T extends HallQuote>(quotes: readonly T[], now: number): T[] {
  return quotes.filter(quote => Number(quote.quoteId) > 0 && Number(quote.status) === 0
    && (!Number(quote.expiresAt || 0) || now < Number(quote.expiresAt)));
}

export function visibleHallQuotes<T extends HallQuote>(quotes: readonly T[], buyer: string, account: string | null, now: number): T[] {
  if (!account) return [];
  const wallet = account.toLowerCase();
  return activeHallQuotes(quotes, now)
    .filter(quote => buyer.toLowerCase() === wallet || quote.seller.toLowerCase() === wallet)
    .sort((a, b) => Number(a.premiumRate || 0) - Number(b.premiumRate || 0));
}

export function mergeHallQuoteSnapshot<T extends HallQuote>(
  current: Record<number, HallQuoteSnapshot<T>>, orderId: number, next: HallQuoteSnapshot<T>,
): Record<number, HallQuoteSnapshot<T>> {
  if ((current[orderId]?.revision ?? -1) > next.revision) return current;
  return { ...current, [orderId]: next.error ? { ...next, quotes: current[orderId]?.quotes || [] } : next };
}
