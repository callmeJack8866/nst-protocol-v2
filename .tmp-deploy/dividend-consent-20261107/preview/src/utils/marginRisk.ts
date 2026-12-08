type NumericValue = string | number | bigint | null | undefined;

export type MarginRiskMetricsInput = {
  notionalAmount: NumericValue;
  currentMarginAmount: NumericValue;
  initialMarginAmount: NumericValue;
  currentMarginRateBp?: NumericValue;
  marginCallRateBp: NumericValue;
  liquidationRateBp: NumericValue;
};

const finiteNumber = (value: NumericValue) => {
  const parsed = typeof value === 'bigint' ? Number(value) : Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function normalizeBasisPoints(value: NumericValue) {
  return Math.max(0, finiteNumber(value));
}

export function calculateMarginRiskMetrics(input: MarginRiskMetricsInput) {
  const notionalAmount = Math.max(0, finiteNumber(input.notionalAmount));
  const currentMarginAmount = Math.max(0, finiteNumber(input.currentMarginAmount));
  const initialMarginAmount = Math.max(0, finiteNumber(input.initialMarginAmount));
  const marginCallRateBp = normalizeBasisPoints(input.marginCallRateBp);
  const liquidationRateBp = normalizeBasisPoints(input.liquidationRateBp);
  const calculatedCurrentRateBp = notionalAmount > 0
    ? currentMarginAmount * 10000 / notionalAmount
    : 0;
  const hasReaderCurrentRate = input.currentMarginRateBp !== undefined
    && input.currentMarginRateBp !== null;
  const currentMarginRateBp = hasReaderCurrentRate
    ? normalizeBasisPoints(input.currentMarginRateBp)
    : calculatedCurrentRateBp;
  const initialMarginRateBp = notionalAmount > 0
    ? initialMarginAmount * 10000 / notionalAmount
    : 0;
  const marginCallAmount = notionalAmount * marginCallRateBp / 10000;
  const liquidationAmount = notionalAmount * liquidationRateBp / 10000;
  const currentRiskMarginAmount = notionalAmount * currentMarginRateBp / 10000;

  return {
    notionalAmount,
    currentMarginAmount,
    initialMarginAmount,
    currentMarginRateBp,
    initialMarginRateBp,
    marginCallRateBp,
    liquidationRateBp,
    marginCallAmount,
    liquidationAmount,
    currentRiskMarginAmount,
    distanceToLiquidationAmount: Math.max(0, currentRiskMarginAmount - liquidationAmount),
  };
}
