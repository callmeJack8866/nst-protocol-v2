export function getUnderlyingCurrency(order: { quoteCurrency?: string; market?: string; assetCategory?: string }, feedCurrency?: string) {
  const explicit = String(feedCurrency || order.quoteCurrency || '').trim().toUpperCase();
  if (explicit && explicit !== '--') return explicit;
  // Only infer from explicit A-share metadata, never from the settlement token.
  if (/上交所|深交所|北交所/.test(order.market || '') || order.assetCategory === 'A股') return 'CNY';
  return '--';
}

export function formatUnderlyingPrice(amount: number, currency: string) {
  if (!Number.isFinite(amount) || amount <= 0) return '';
  return `${amount.toLocaleString('en-US', { maximumFractionDigits: 8 })} ${currency || '--'}`;
}
