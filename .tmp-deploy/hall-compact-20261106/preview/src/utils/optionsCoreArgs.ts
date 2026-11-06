export type CreateSellerOrderMethodParams = {
  underlyingName: string;
  underlyingCode: string;
  market: string;
  country: string;
  refPrice: string;
  direction: number;
  notionalUSDT: bigint;
  expiryTimestamp: number;
  premiumRate: number;
  marginAmount: bigint;
  sellerAdditionalMarginRate?: number;
  sellerMaintenanceMarginRate?: number;
  sellerLiquidationMarginRate?: number;
  sellerWithdrawableMarginRate?: number;
  buyerMarginRate?: number;
  buyerMaintenanceMarginRate?: number;
  buyerLiquidationMarginRate?: number;
  buyerAdditionalMarginRate?: number;
  buyerMarginCallDeadline?: number;
  buyerWithdrawableMarginRate?: number;
  overnightRateBp?: number;
  profitShareRate?: number;
  settlementToken?: string;
  contractStructure?: number;
  liquidationRule: number;
  consecutiveDays: number;
  dailyLimitPercent: number;
  arbitrationWindow: number;
  marginCallDeadline?: number;
  dividendAdjustment: boolean;
  exerciseDelay: number;
  feedRule: number;
};

export const BUYER_RFQ_CREATION_FEE_USDT = 1;
export const TRADING_FEE_RATE_BP = 10;

export function calculateBuyerRfqFunding(params: {
  notional: bigint;
  maxPremiumRateBp: number;
  buyerMarginRateBp: number;
  creationFee: bigint;
}) {
  const maxPremiumReserve = params.notional * BigInt(params.maxPremiumRateBp) / 10000n;
  const buyerMarginReserve = params.notional * BigInt(params.buyerMarginRateBp) / 10000n;
  const tradingFeeReserve = params.notional * BigInt(TRADING_FEE_RATE_BP) / 10000n;
  const totalAuthorization = params.creationFee
    + maxPremiumReserve
    + buyerMarginReserve
    + tradingFeeReserve;

  return {
    maxPremiumReserve,
    buyerMarginReserve,
    tradingFeeReserve,
    totalAuthorization,
  };
}

export function calculateBuyerRfqFundingDisplay(params: {
  notional: number;
  maxPremiumRatePercent: number;
  buyerMarginRatePercent: number;
}) {
  const maxPremiumReserve = params.notional * params.maxPremiumRatePercent / 100;
  const buyerMarginReserve = params.notional * params.buyerMarginRatePercent / 100;
  const tradingFeeReserve = params.notional * TRADING_FEE_RATE_BP / 10000;
  const totalAuthorization = BUYER_RFQ_CREATION_FEE_USDT
    + maxPremiumReserve
    + buyerMarginReserve
    + tradingFeeReserve;

  return {
    maxPremiumReserve,
    buyerMarginReserve,
    tradingFeeReserve,
    totalAuthorization,
  };
}

export function buildCreateSellerOrderArgs(params: CreateSellerOrderMethodParams, fallbackSettlementToken = '') {
  return [
    params.underlyingName,
    params.underlyingCode,
    params.market,
    params.country,
    params.refPrice,
    params.direction,
    params.notionalUSDT,
    params.expiryTimestamp,
    params.premiumRate,
    params.marginAmount,
    params.sellerAdditionalMarginRate ?? 0,
    params.sellerMaintenanceMarginRate ?? 0,
    params.sellerLiquidationMarginRate ?? 0,
    params.sellerWithdrawableMarginRate ?? 0,
    params.buyerMarginRate ?? 0,
    params.buyerMaintenanceMarginRate ?? 0,
    params.buyerLiquidationMarginRate ?? 0,
    params.buyerAdditionalMarginRate ?? 0,
    params.buyerMarginCallDeadline ?? 0,
    params.buyerWithdrawableMarginRate ?? 0,
    params.overnightRateBp ?? 0,
    params.profitShareRate ?? 0,
    params.settlementToken || fallbackSettlementToken,
    params.contractStructure ?? 0,
    params.liquidationRule,
    params.consecutiveDays,
    params.dailyLimitPercent,
    params.arbitrationWindow,
    params.marginCallDeadline ?? 0,
    params.dividendAdjustment,
    params.exerciseDelay,
    params.feedRule,
  ] as const;
}
