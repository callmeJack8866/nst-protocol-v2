import { parseUnits } from 'ethers';

export type SellerOrderContractStructure = 'option' | 'spread' | 'winwin';
export type SellerOrderDirection = 'sell_call' | 'sell_put';
export type SellerOrderLiquidationRule = 'none' | 'strict';

type SellerOrderFinancialInput = {
  notionalAmount: number;
  initialMarginRate: number;
  premiumRate: number;
  overnightRatePercent: number;
  profitShareRate: number;
  expiryDays: number;
  platformFee?: number;
};

export type SellerOrderFinancials = {
  sellerInitialMargin: number;
  protocolFee: number;
  openingFee: number;
  overnightInterest: number;
  sellerLockedTotal: number;
  modalLockedTotal: number;
  platformFee: number;
};

export type SellerOrderCollectRow = {
  label: string;
  value: string;
};

const safeNumber = (value: number) => (Number.isFinite(value) ? value : 0);
const clampPercentNumber = (value: string, min = 0, max = 100) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, parsed));
};
const percentInputToBp = (value: string, min = 0, max = 100) => Math.round(clampPercentNumber(value || '0', min, max) * 100);
const dateValueToMs = (value: string) => new Date(`${value}T00:00:00`).getTime();
const clampIntNumber = (value: string, min: number, max: number) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, Math.round(parsed)));
};
const contractStructureToValue: Record<SellerOrderContractStructure, number> = { option: 0, spread: 1, winwin: 2 };
const feedRuleToContractValue = (value: string | number) => (String(value) === '1' ? 1 : 0);
const MIN_MARGIN_CALL_DEADLINE_HOURS = 1;
const MAX_MARGIN_CALL_DEADLINE_HOURS = 24;
const MIN_ARBITRATION_WINDOW_HOURS = 1;
const MAX_ARBITRATION_WINDOW_HOURS = 48;
// Matches the current Config.minMarginRate() on BSC Testnet: 1000 BP = 10%.
export const MIN_SELLER_INITIAL_MARGIN_RATE = 10;

export type SellerOrderCreateForm = {
  underlyingName: string;
  underlyingCode: string;
  market: string;
  country: string;
  refPrice: string;
  assetCategory: string;
  notionalUSDT: string;
  premiumRate: string;
  contractStructure: SellerOrderContractStructure;
  settlementCurrency: string;
  direction: SellerOrderDirection;
  endDate: string;
  exerciseDelay: string;
  initialMarginRate: string;
  sellerAdditionalMarginRate: string;
  sellerMaintenanceMarginRate: string;
  sellerLiquidationMarginRate: string;
  buyerMarginRate: string;
  buyerAdditionalMarginRate: string;
  buyerMaintenanceMarginRate: string;
  buyerLiquidationMarginRate: string;
  buyerMarginCallHours: string;
  overnightRateBp: string;
  profitShareRate: string;
  marginCallDeadline: string;
  arbitrationWindow: string;
  liquidationRule: SellerOrderLiquidationRule;
  consecutiveDays: string;
  dailyLimitPercent: string;
  feedRule: string;
  dividendAdjustment: boolean;
};

export type SellerOrderCreateParams = {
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
  sellerAdditionalMarginRate: number;
  sellerMaintenanceMarginRate: number;
  sellerLiquidationMarginRate: number;
  sellerWithdrawableMarginRate: number;
  buyerMarginRate: number;
  buyerMaintenanceMarginRate: number;
  buyerLiquidationMarginRate: number;
  buyerAdditionalMarginRate: number;
  buyerMarginCallDeadline: number;
  buyerWithdrawableMarginRate: number;
  overnightRateBp: number;
  profitShareRate: number;
  settlementToken: string;
  contractStructure: number;
  liquidationRule: number;
  consecutiveDays: number;
  dailyLimitPercent: number;
  exerciseDelay: number;
  feedRule: number;
  arbitrationWindow: number;
  marginCallDeadline: number;
  dividendAdjustment: boolean;
};

export function getSellerOrderSettlementCurrencyError(currency: string) {
  if (currency === 'USDT') return '';
  return '当前链上合约仅支持 USDT 结算，USDC 暂未接入。';
}

export function getSellerOrderDateRangeError(startDate: string, endDate: string) {
  const startMs = dateValueToMs(startDate);
  const endMs = dateValueToMs(endDate);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return '请选择有效的起始日期和结束日期。';
  if (startMs >= endMs) return '结束日期必须晚于起始日期。';
  return '';
}

export function buildSellerOrderSubmissionRates(input: {
  contractStructure: SellerOrderContractStructure;
  premiumRate: string;
  overnightRatePercent: string;
  profitShareRate: string;
}) {
  return {
    premiumRateBp: percentInputToBp(input.premiumRate, 0.01),
    overnightRateBp: input.contractStructure === 'spread' ? percentInputToBp(input.overnightRatePercent) : 0,
    profitShareRateBp: input.contractStructure === 'winwin' ? percentInputToBp(input.profitShareRate) : 0,
  };
}

export function buildSellerOrderCreateParams(input: {
  form: SellerOrderCreateForm;
  marginAmount: number;
  isStockAsset: boolean;
  settlementToken: string;
}): SellerOrderCreateParams {
  const { form, isStockAsset, marginAmount, settlementToken } = input;
  const contractStructure = form.contractStructure;
  const submissionRates = buildSellerOrderSubmissionRates({
    contractStructure,
    premiumRate: form.premiumRate,
    overnightRatePercent: form.overnightRateBp,
    profitShareRate: form.profitShareRate,
  });

  return {
    underlyingName: form.underlyingName.trim(),
    underlyingCode: form.underlyingCode.trim(),
    market: form.market,
    country: form.country,
    refPrice: form.refPrice,
    direction: form.direction === 'sell_call' ? 0 : 1,
    notionalUSDT: parseUnits(form.notionalUSDT || '0', 18),
    expiryTimestamp: Math.floor(new Date(form.endDate).getTime() / 1000),
    premiumRate: submissionRates.premiumRateBp,
    marginAmount: parseUnits(marginAmount.toFixed(2), 18),
    sellerAdditionalMarginRate: percentInputToBp(form.sellerAdditionalMarginRate || '0'),
    sellerMaintenanceMarginRate: percentInputToBp(form.sellerMaintenanceMarginRate || '0'),
    sellerLiquidationMarginRate: percentInputToBp(form.sellerLiquidationMarginRate || '0'),
    sellerWithdrawableMarginRate: 0,
    buyerMarginRate: contractStructure === 'option' ? 0 : percentInputToBp(form.buyerMarginRate),
    buyerMaintenanceMarginRate: contractStructure === 'option' ? 0 : percentInputToBp(form.buyerMaintenanceMarginRate),
    buyerLiquidationMarginRate: contractStructure === 'option' ? 0 : percentInputToBp(form.buyerLiquidationMarginRate),
    buyerAdditionalMarginRate: contractStructure === 'option' ? 0 : percentInputToBp(form.buyerAdditionalMarginRate || '0'),
    buyerMarginCallDeadline: contractStructure === 'option' ? 0 : clampIntNumber(form.buyerMarginCallHours || '0', 0, MAX_MARGIN_CALL_DEADLINE_HOURS) * 3600,
    buyerWithdrawableMarginRate: 0,
    overnightRateBp: submissionRates.overnightRateBp,
    profitShareRate: submissionRates.profitShareRateBp,
    settlementToken,
    contractStructure: contractStructureToValue[contractStructure],
    liquidationRule: form.liquidationRule === 'none' ? 0 : 1,
    consecutiveDays: Number(form.consecutiveDays),
    dailyLimitPercent: Number(form.dailyLimitPercent),
    exerciseDelay: Number(form.exerciseDelay),
    feedRule: feedRuleToContractValue(form.feedRule),
    arbitrationWindow: clampIntNumber(form.arbitrationWindow, MIN_ARBITRATION_WINDOW_HOURS, MAX_ARBITRATION_WINDOW_HOURS) * 3600,
    marginCallDeadline: clampIntNumber(form.marginCallDeadline, MIN_MARGIN_CALL_DEADLINE_HOURS, MAX_MARGIN_CALL_DEADLINE_HOURS) * 3600,
    dividendAdjustment: isStockAsset ? form.dividendAdjustment : false,
  };
}

export function validateSellerOrderDraft(input: {
  underlyingName?: string;
  underlyingCode?: string;
  notionalUSDT: string;
  premiumRate: string;
  contractStructure: SellerOrderContractStructure;
  settlementCurrency?: string;
  overnightRatePercent: string;
  profitShareRate: string;
  initialMarginRate: string;
  sellerAdditionalMarginRate: string;
  sellerMaintenanceMarginRate: string;
  sellerLiquidationMarginRate: string;
  buyerMarginRate: string;
  buyerMaintenanceMarginRate: string;
  buyerLiquidationMarginRate: string;
  marginCallDeadline: string;
  startDate: string;
  endDate: string;
}) {
  const settlementCurrencyError = getSellerOrderSettlementCurrencyError(input.settlementCurrency || 'USDT');
  if (settlementCurrencyError) return settlementCurrencyError;
  if (!input.underlyingName?.trim() || !input.underlyingCode?.trim()) return '标的名称/代码为必填项。';
  if (!input.notionalUSDT || Number(input.notionalUSDT) <= 0) return '请填写有效的名义本金。';
  if (!input.premiumRate || Number(input.premiumRate) <= 0) return '请重新填写收取开仓费率。';
  if (input.contractStructure === 'spread' && (input.overnightRatePercent === '' || Number(input.overnightRatePercent) < 0)) return '请重新填写收取隔夜利息费率。';
  if (input.contractStructure === 'winwin' && (!input.profitShareRate || Number(input.profitShareRate) <= 0)) return '请重新填写收取分成比例。';
  if (input.contractStructure === 'winwin' && Number(input.profitShareRate) > 100) return '盈利分成不能超过 100%。';
  if (!input.initialMarginRate || Number(input.initialMarginRate) <= 0) return '请重新填写卖方初始保证金率。';
  if (Number(input.initialMarginRate) < MIN_SELLER_INITIAL_MARGIN_RATE) return `卖方初始保证金率不能低于 ${MIN_SELLER_INITIAL_MARGIN_RATE}%。`;
  if (!input.sellerAdditionalMarginRate || Number(input.sellerAdditionalMarginRate) <= 0) return '请填写卖方单次最低追加保证金率。';
  if (!input.marginCallDeadline || Number(input.marginCallDeadline) <= 0) return '请重新填写追保时限。';
  const dateRangeError = getSellerOrderDateRangeError(input.startDate, input.endDate);
  if (dateRangeError) return dateRangeError;

  const sellerInitial = Number(input.initialMarginRate || 0);
  const sellerMarginTrigger = Number(input.sellerMaintenanceMarginRate || 0);
  const sellerLiquidationTrigger = Number(input.sellerLiquidationMarginRate || 0);
  if (!(sellerLiquidationTrigger > 0 && sellerMarginTrigger > 0 && sellerInitial > 0 && sellerLiquidationTrigger < sellerMarginTrigger && sellerMarginTrigger < sellerInitial)) {
    return '保证金风控线必须满足：强平触发线 < 追保触发线 < 初始保证金率。';
  }

  if (input.contractStructure !== 'option') {
    const buyerInitial = Number(input.buyerMarginRate);
    const buyerMarginTrigger = Number(input.buyerMaintenanceMarginRate);
    const buyerLiquidationTrigger = Number(input.buyerLiquidationMarginRate);
    if (buyerInitial < 5) return '买方初始保证金率不能低于 5%。';
    if (!(buyerLiquidationTrigger > 0 && buyerMarginTrigger > 0 && buyerInitial > 0 && buyerLiquidationTrigger < buyerMarginTrigger && buyerMarginTrigger < buyerInitial)) {
      return '买方资金责任必须满足：强平触发线 < 追保触发线 < 初始保证金率。';
    }
  }

  return '';
}

export function calculateSellerOrderFinancials(input: SellerOrderFinancialInput): SellerOrderFinancials {
  const notionalAmount = Math.max(0, safeNumber(input.notionalAmount));
  const initialMarginRate = Math.max(0, safeNumber(input.initialMarginRate));
  const premiumRate = Math.max(0, safeNumber(input.premiumRate));
  const overnightRatePercent = Math.max(0, safeNumber(input.overnightRatePercent));
  const expiryDays = Math.max(0, safeNumber(input.expiryDays));
  const platformFee = input.platformFee ?? 1;

  const sellerInitialMargin = notionalAmount * initialMarginRate / 100;
  const protocolFee = notionalAmount * 0.001;
  const openingFee = notionalAmount * premiumRate / 100;
  const overnightInterest = notionalAmount * overnightRatePercent / 100 * expiryDays;
  const sellerLockedTotal = sellerInitialMargin;

  return {
    sellerInitialMargin,
    protocolFee,
    openingFee,
    overnightInterest,
    sellerLockedTotal,
    modalLockedTotal: sellerInitialMargin + platformFee,
    platformFee,
  };
}

export function formatTokenDisplayAmount(value: number) {
  return safeNumber(value).toLocaleString(undefined, {
    maximumFractionDigits: 2,
  });
}

export function formatSellerOrderMoney(value: number, currency: string) {
  return `${formatTokenDisplayAmount(value)} ${currency}`;
}

type CollectRowsInput = {
  notionalAmount: number;
  premiumRate: number;
  openingFee: number;
  overnightRatePercent: number;
  overnightInterest: number;
  profitShareRate: number;
  expiryDays: number;
  currency: string;
};

export function getSellerOrderCollectRows(
  structure: SellerOrderContractStructure,
  input: CollectRowsInput,
): SellerOrderCollectRow[] {
  const rows: SellerOrderCollectRow[] = [
    {
      label: '开仓费',
      value: `${formatTokenDisplayAmount(input.notionalAmount)} x ${formatTokenDisplayAmount(input.premiumRate)}% = ${formatSellerOrderMoney(input.openingFee, input.currency)}`,
    },
  ];

  if (structure === 'spread') {
    rows.push({
      label: '隔夜利息',
      value: `${formatTokenDisplayAmount(input.notionalAmount)} x ${formatTokenDisplayAmount(input.overnightRatePercent)}% x ${input.expiryDays}天 = ${formatSellerOrderMoney(input.overnightInterest, input.currency)}`,
    });
  }

  if (structure === 'winwin') {
    rows.push({
      label: '盈利分成',
      value: `最终盈利 x ${formatTokenDisplayAmount(input.profitShareRate)}%（待结算）`,
    });
  }

  return rows;
}
