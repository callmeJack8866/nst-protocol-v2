export type HoldingRiskStatus = 'normal' | 'margin_call' | 'pending_feed_confirm' | 'margin_call_timeout' | 'liquidation' | 'locked' | 'unknown';

const riskCodes: HoldingRiskStatus[] = ['normal', 'margin_call', 'pending_feed_confirm', 'margin_call_timeout', 'liquidation', 'locked'];
const fields = ['buyerSide', 'riskStatus', 'currentMargin', 'initialMargin', 'addedMargin', 'currentMarginRateBp', 'marginCallRateBp', 'liquidationRateBp', 'marginCallDeadline', 'requiredToMarginCallLine', 'withdrawableMargin', 'canDynamicFeed', 'canWithdrawMargin', 'canAddMargin', 'needDynamicFeedConfirm', 'buttonStatus', 'lastFeedTime', 'lastFeedStatus', 'isTradingSession', 'premiumFeeAmount', 'releasedPremiumAmount', 'overnightRateBp', 'latestFeedFeeAmount', 'feeDetailsStatus'] as const;
const booleanFields = new Set(['buyerSide', 'canDynamicFeed', 'canWithdrawMargin', 'canAddMargin', 'needDynamicFeedConfirm', 'isTradingSession']);
const stringFields = new Set(['buttonStatus', 'lastFeedStatus', 'feeDetailsStatus']);

export function normalizeRiskSnapshot(input: any, expectedBuyerSide?: boolean) {
  // ethers Contract returns the single tuple directly; decodeFunctionResult wraps it once.
  const value = input && typeof input[0] === 'object' ? input[0] : input;
  const result: Record<string, any> = {};
  for (const [index, field] of fields.entries()) {
    const item = value?.[field] ?? value?.[index];
    if (booleanFields.has(field)) {
      if (typeof item !== 'boolean') throw new Error(`风险接口字段异常：${field}`);
    } else if (stringFields.has(field)) {
      if (typeof item !== 'string') throw new Error(`风险接口字段异常：${field}`);
    } else if (typeof item !== 'bigint' || item < 0n) {
      throw new Error(`风险接口字段异常：${field}`);
    }
    result[field] = item;
  }
  if (expectedBuyerSide !== undefined && result.buyerSide !== expectedBuyerSide) throw new Error('风险接口买卖方身份不匹配');
  const status = riskCodes[Number(result.riskStatus)];
  if (!status) throw new Error('风险接口状态码异常');
  return { ...result, riskStatus: status } as {
    buyerSide: boolean; riskStatus: HoldingRiskStatus;
    currentMargin: bigint; initialMargin: bigint; addedMargin: bigint; currentMarginRateBp: bigint;
    marginCallRateBp: bigint; liquidationRateBp: bigint; marginCallDeadline: bigint;
    requiredToMarginCallLine: bigint; withdrawableMargin: bigint;
    canDynamicFeed: boolean; canWithdrawMargin: boolean; canAddMargin: boolean; needDynamicFeedConfirm: boolean;
    buttonStatus: string; lastFeedTime: bigint; lastFeedStatus: string; isTradingSession: boolean;
    premiumFeeAmount: bigint; releasedPremiumAmount: bigint; overnightRateBp: bigint; latestFeedFeeAmount: bigint; feeDetailsStatus: string;
  };
}

export type HoldingRiskSnapshot = ReturnType<typeof normalizeRiskSnapshot>;
export type HoldingRiskRead = { buyer?: HoldingRiskSnapshot; seller?: HoldingRiskSnapshot; orderKey?: string; blockNumber?: number; error?: string };

export async function withRiskReadTimeout<T>(operation: Promise<T>, timeoutMs = 15_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('链上风险读取超时，请重试。'), { code: 'RISK_READ_TIMEOUT' })), timeoutMs);
    })]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function getHoldingRiskReadKey(order: any) {
  return ['orderId', 'status', 'contractStructure', 'direction', 'notionalUSDT', 'strikePrice', 'lastFeedPrice', 'dividendAdjustment', 'dividendAmount', 'currentMargin', 'buyerCurrentMargin', 'initialMargin', 'buyerInitialMargin', 'marginCallDeadline', 'marginCallSide', 'sellerMaintenanceMarginRate', 'buyerMaintenanceMarginRate', 'sellerLiquidationMarginRate', 'buyerLiquidationMarginRate', 'minMarginRate'].map(field => String(order?.[field] ?? '')).join('|');
}

export function selectCurrentRiskRead(order: any, read?: HoldingRiskRead): HoldingRiskRead {
  if (read?.error) return { error: read.error };
  if (!read || read.orderKey !== getHoldingRiskReadKey(order)) return { error: '正在读取与最新价格及保证金一致的链上风险状态，请稍后或重试。' };
  return read;
}
