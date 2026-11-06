export type QuoteSubmissionRoute =
  | { kind: 'quote' }
  | { kind: 'seller-order'; confirmTitle: string; confirmMessage: string };

export function getPremiumRateLimitError(premiumRateBp: number, maxPremiumRateBp: number): string | null {
  if (!Number.isFinite(maxPremiumRateBp) || maxPremiumRateBp <= 0 || premiumRateBp <= maxPremiumRateBp) {
    return null;
  }

  return `卖方报价开仓费率 ${(premiumRateBp / 100).toFixed(2)}% 超过买方最高接受费率 ${(maxPremiumRateBp / 100).toFixed(2)}%，请调低后再提交。`;
}

export function getQuoteSubmissionRoute(premiumRateBp: number, maxPremiumRateBp: number): QuoteSubmissionRoute {
  if (!Number.isFinite(maxPremiumRateBp) || maxPremiumRateBp <= 0 || premiumRateBp <= maxPremiumRateBp) {
    return { kind: 'quote' };
  }

  return {
    kind: 'seller-order',
    confirmTitle: '报价高于买方最高接受价',
    confirmMessage: `当前报价条件高于买方需求，该报价无法进入买方报价列表，系统将自动转入卖方订单大厅公开展示。\n\n你的报价 ${(premiumRateBp / 100).toFixed(2)}%，买方最高接受价 ${(maxPremiumRateBp / 100).toFixed(2)}%。`,
  };
}
