/** Quote expiry only classifies unmatched market orders, never live contracts. */
export function isExpiredUnmatchedMarketOrder(status: number, listingExpired: boolean, quoteExpired: boolean) {
  return (status === 0 || status === 1) && (listingExpired || quoteExpired);
}
