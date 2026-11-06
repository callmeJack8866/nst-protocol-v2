import type { MouseEvent, PointerEvent, ReactNode, TouchEvent } from 'react';
import { formatUnits } from 'ethers';

import { resolveOrderAssetCategory } from '../constants/assetPresets';
import { TransactionHashPanel } from './TransactionHashPanel';
import { formatBeijingDateTime } from '../utils/beijingTime';
import { getUnderlyingCurrency } from '../utils/underlyingPrice';
import { getContractAddresses, TARGET_CHAIN_ID } from '../contracts/config';
import { isTradeSuccessfulStatus, readOrderTradeTransaction } from '../utils/orderTransaction';
import { hasAcceptedQuoteTerms } from '../../../shared/quoteSelectionLifecycle.mts';

function formatReferencePrice(value: string | number | bigint | null | undefined, prefix = '$') {
  if (value === null || value === undefined || value === '') return '--';

  const raw = String(value).trim();
  const parsed = Number(raw.replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(parsed)) return raw || '--';

  const isSmallNonZeroPrice = Math.abs(parsed) > 0 && Math.abs(parsed) < 1;
  const formatted = parsed.toLocaleString('en-US', {
    minimumFractionDigits: isSmallNonZeroPrice ? 0 : 2,
    maximumFractionDigits: isSmallNonZeroPrice ? 8 : 2,
  });

  return `${prefix}${formatted}`;
}

type FieldValue = string | number | bigint | boolean | null | undefined;

export interface OrderDetailLike {
  orderId?: FieldValue;
  underlyingName?: FieldValue;
  underlyingCode?: FieldValue;
  market?: FieldValue;
  country?: FieldValue;
  assetCategory?: FieldValue;
  direction?: FieldValue;
  status?: FieldValue;
  buyer?: FieldValue;
  seller?: FieldValue;
  designatedSeller?: FieldValue;
  sellerType?: FieldValue;
  refPrice?: FieldValue;
  quoteCurrency?: FieldValue;
  notionalUSDT?: FieldValue;
  marginAmount?: FieldValue;
  initialMargin?: FieldValue;
  buyerInitialMargin?: FieldValue;
  buyerCurrentMargin?: FieldValue;
  premiumRate?: FieldValue;
  maxPremiumRate?: FieldValue;
  premiumAmount?: FieldValue;
  marginRate?: FieldValue;
  minMarginRate?: FieldValue;
  settlementToken?: FieldValue;
  settlementCurrency?: FieldValue;
  contractStructure?: FieldValue;
  overnightRateBp?: FieldValue;
  profitShareRate?: FieldValue;
  buyerMarginRate?: FieldValue;
  buyerAdditionalMarginRate?: FieldValue;
  buyerMarginCallDeadline?: FieldValue;
  buyerMaintenanceMarginRate?: FieldValue;
  buyerLiquidationMarginRate?: FieldValue;
  buyerMaxOvernightRateBp?: FieldValue;
  sellerAdditionalMarginRate?: FieldValue;
  sellerMarginCallDeadline?: FieldValue;
  sellerMaintenanceMarginRate?: FieldValue;
  sellerLiquidationMarginRate?: FieldValue;
  expiryTimestamp?: FieldValue;
  createdAt?: FieldValue;
  startDate?: FieldValue;
  endDate?: FieldValue;
  feedRule?: FieldValue;
  liquidationRule?: FieldValue;
  consecutiveDays?: FieldValue;
  dailyLimitPercent?: FieldValue;
  exerciseDelay?: FieldValue;
  arbitrationWindow?: FieldValue;
  marginCallDeadline?: FieldValue;
  tradeTxHash?: FieldValue;
  creationTxHash?: FieldValue;
  txHash?: FieldValue;
}

interface OrderDetailModalProps {
  open: boolean;
  order: OrderDetailLike | null;
  title?: string;
  origin?: 'buyer' | 'seller';
  actions?: ReactNode;
  originalTermsOnly?: boolean;
  onClose: () => void;
}

const toNumber = (value: FieldValue) => {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  const next = Number(value);
  return Number.isFinite(next) ? next : undefined;
};

const toMoneyNumber = (value: FieldValue) => {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'bigint') return Number(formatUnits(value, 18));
  const amount = toNumber(value);
  if (amount === undefined) return undefined;
  // Detail data should already be human-readable. Recover safely if an older
  // normalization path converted an 18-decimal token amount directly to Number.
  if (typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value)) {
    return amount / 1e18;
  }
  return amount;
};

const text = (value: FieldValue, fallback = '--') => {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'boolean') return value ? '是' : '否';
  return String(value);
};

const currencyLabel = (tokenOrSymbol: FieldValue, fallback = 'USDT') => {
  const value = text(tokenOrSymbol, '').trim();
  if (!value) return fallback;
  if (!/^0x[a-fA-F0-9]{40}$/.test(value)) return value;
  const addresses = getContractAddresses(TARGET_CHAIN_ID);
  if (addresses.USDT && value.toLowerCase() === addresses.USDT.toLowerCase()) return 'USDT';
  const maybeUsdc = (addresses as Record<string, string>).USDC;
  if (maybeUsdc && value.toLowerCase() === maybeUsdc.toLowerCase()) return 'USDC';
  return fallback;
};

const money = (value: FieldValue, currency = 'USDT') => {
  const amount = toMoneyNumber(value);
  if (amount === undefined) return '--';
  return `${amount.toLocaleString('en-US', { maximumFractionDigits: amount < 1 ? 4 : 0 })} ${currency}`;
};

const percent = (value: FieldValue, fallback = '--') => {
  const amount = toNumber(value);
  if (amount === undefined) return fallback;
  // All margin and fee rates returned by OptionsCore use basis points.
  return `${(amount / 100).toFixed(2)}%`;
};

const hours = (value: FieldValue, fallback = '--') => {
  const seconds = toNumber(value);
  if (!seconds) return fallback;
  return `${Math.round(seconds / 3600)}小时`;
};

const dateOnly = (value: FieldValue, timeZone = 'Asia/Shanghai') => {
  if (typeof value === 'string' && value.includes('-')) return value.replace(/\//g, '-');
  const timestamp = toNumber(value);
  if (!timestamp) return '--';
  return new Date(timestamp * 1000)
    .toLocaleDateString('zh-CN', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    .replace(/\//g, '-');
};

const dateTime = (value: FieldValue) =>
  typeof value === 'boolean' ? '--' : formatBeijingDateTime(value);

const directionLabel = (value: FieldValue) => {
  const normalized = String(value ?? '').toUpperCase();
  if (normalized === '1' || normalized === 'PUT') return '看跌';
  return '看涨';
};

const structureLabel = (value: FieldValue) => {
  const normalized = Number(value || 0);
  if (normalized === 1) return '差价结构';
  if (normalized === 2) return '共赢结构';
  return '期权结构';
};

const sellerTypeLabel = (value: FieldValue) => {
  const normalized = String(value ?? '0');
  if (normalized === '1' || normalized === 'SeatSeller') return '席位卖方';
  if (normalized === '2' || normalized === 'DesignatedSeller') return '指定卖方';
  if (normalized === '卖方挂单') return '卖方挂单';
  return '开放 + 席位卖方';
};

const feedRuleLabel = (value: FieldValue) => {
  const normalized = Number(value || 0);
  if (normalized === 1) return '跟量成交';
  if (normalized === 2) return '5分钟均价';
  if (normalized === 3) return '15分钟均价';
  if (normalized === 4) return '30分钟均价';
  return '市价成交';
};

const liquidationRuleLabel = (value: FieldValue) => (Number(value || 0) === 0 ? '不接受强平' : '接受强平');

const assetCategoryLabel = (order: OrderDetailLike) => {
  return resolveOrderAssetCategory({
    assetCategory: text(order.assetCategory, ''),
    underlyingName: text(order.underlyingName, ''),
    underlyingCode: text(order.underlyingCode, ''),
    market: text(order.market, ''),
    country: text(order.country, ''),
  }, '--');
};

const contractDays = (order: OrderDetailLike) => {
  const start = toNumber(order.createdAt);
  const end = toNumber(order.expiryTimestamp);
  if (!start || !end || end <= start) return '--';
  return `${Math.max(1, Math.ceil((end - start) / 86400))}天`;
};

const buyerResponsibility = (order: OrderDetailLike) => {
  const isOption = Number(order.contractStructure || 0) === 0;
  if (isOption) {
    return {
      marginRate: '无',
      marginCallDeadline: '无',
      additionalMarginRate: '无',
      maintenanceMarginRate: '无',
      liquidationMarginRate: '无',
    };
  }
  return {
    marginRate: percent(order.buyerMarginRate, '0.00%'),
    marginCallDeadline: hours(order.buyerMarginCallDeadline, '0小时'),
    additionalMarginRate: percent(order.buyerAdditionalMarginRate, '0.00%'),
    maintenanceMarginRate: percent(order.buyerMaintenanceMarginRate, '0.00%'),
    liquidationMarginRate: percent(order.buyerLiquidationMarginRate, '0.00%'),
  };
};

const Field = ({ label, value, highlight = false, wide = false }: { label: string; value: ReactNode; highlight?: boolean; wide?: boolean }) => (
  <div className={`${wide ? 'col-span-2' : ''} min-w-0 py-1`}>
    <div className="text-[11px] leading-5 text-muted-foreground">{label}</div>
    <div className={`break-words text-[13px] font-semibold leading-5 ${highlight ? 'text-emerald-300' : 'text-foreground'}`}>{value}</div>
  </div>
);

const Module = ({ index, title, children }: { index: number; title: string; children: ReactNode }) => (
  <section className="rounded-lg border border-border/70 bg-secondary/15 p-3">
    <h3 className="mb-2 text-sm font-semibold text-foreground">{index} {title}</h3>
    <div className="grid grid-cols-2 gap-x-4 gap-y-1">{children}</div>
  </section>
);

export function OrderDetailModal({ open, order, title, origin = 'buyer', actions, originalTermsOnly = false, onClose }: OrderDetailModalProps) {
  if (!open || !order) return null;

  const currency = currencyLabel(order.settlementCurrency || order.settlementToken, 'USDT');
  const underlyingCurrency = getUnderlyingCurrency({
    quoteCurrency: text(order.quoteCurrency, ''), market: text(order.market, ''), assetCategory: assetCategoryLabel(order),
  });
  const structure = structureLabel(order.contractStructure);
  const isSellerOrder = origin === 'seller';
  const structureCode = Number(order.contractStructure || 0);
  const isSpread = structureCode === 1;
  const isWinwin = structureCode === 2;
  const createdAt = dateTime(order.createdAt);
  const startDate = dateOnly(order.startDate || order.createdAt);
  const expiryDate = dateOnly(order.endDate || order.expiryTimestamp);
  const sellerType = sellerTypeLabel(order.sellerType);
  const sellerInitialMarginRate = percent(order.minMarginRate || order.marginRate, '10.00%');
  const sellerMarginCallHours = hours(order.sellerMarginCallDeadline || order.marginCallDeadline, '12小时');
  const notionalAmount = toMoneyNumber(order.notionalUSDT) ?? 0;
  const buyerRateBp = toNumber(order.maxPremiumRate ?? order.premiumRate) ?? 0;
  const sellerRateBp = toNumber(order.premiumRate ?? order.maxPremiumRate) ?? 0;
  const overnightRateBp = toNumber(order.overnightRateBp) ?? 0;
  const profitShareRateBp = toNumber(order.profitShareRate) ?? 0;
  const buyerOpeningRate = `${(buyerRateBp / 100).toFixed(2)}%`;
  const sellerOpeningRate = `${(sellerRateBp / 100).toFixed(2)}%`;
  const overnightRate = `${(overnightRateBp / 100).toFixed(2)}%/天`;
  const profitShareRate = `${(profitShareRateBp / 100).toFixed(2)}%`;
  const acceptedQuoteTermsReady = hasAcceptedQuoteTerms(order as Record<string, unknown>);
  const finalOpeningRate = acceptedQuoteTermsReady ? sellerOpeningRate : '待卖方报价';
  const finalOvernightRate = acceptedQuoteTermsReady ? overnightRate : '待卖方报价';
  const finalProfitShareRate = acceptedQuoteTermsReady ? profitShareRate : '待卖方报价';
  const buyerOpeningFee = notionalAmount * buyerRateBp / 10000;
  const sellerOpeningFee = notionalAmount * sellerRateBp / 10000;
  const overnightInterest = notionalAmount * overnightRateBp / 10000;
  const protocolFeeAmount = notionalAmount * 0.001;
  const sellerInitialMargin = toMoneyNumber(order.initialMargin ?? order.marginAmount) ?? notionalAmount * ((toNumber(order.minMarginRate) ?? 0) / 10000);
  const buyerInitialMargin = structureCode === 0
    ? 0
    : toMoneyNumber(order.buyerInitialMargin ?? order.buyerCurrentMargin) ?? notionalAmount * ((toNumber(order.buyerMarginRate) ?? 0) / 10000);
  const moneyValue = (amount: number) => `${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${currency}`;
  const buyerPreparedTotal = buyerOpeningFee + buyerInitialMargin + protocolFeeAmount + 1;
  const sellerPreparedTotal = sellerInitialMargin + 1;
  const buyerTerms = buyerResponsibility(order);
  const orderId = toNumber(order.orderId) || 0;
  const tradeTxHash = isTradeSuccessfulStatus(order.status)
    ? text(order.tradeTxHash, '') || readOrderTradeTransaction(TARGET_CHAIN_ID, orderId)
    : '';

  const handleClose = (event: MouseEvent<HTMLButtonElement> | PointerEvent<HTMLButtonElement> | TouchEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/70 p-3 backdrop-blur-sm" onClick={onClose}>
      <div className="mx-auto flex h-full w-full max-w-[430px] items-center justify-center" onClick={(event) => event.stopPropagation()}>
        <div className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
          <div className="shrink-0 border-b border-border/70 px-4 py-3 text-center">
            <div className="text-base font-bold text-foreground">{title || (isSellerOrder ? '卖方报价订单详情' : '买方询价订单详情')}</div>
            <div className="mt-2 space-y-1 text-left text-xs text-muted-foreground">
              <div>当前合约结构：<span className="font-semibold text-foreground">{structure}</span></div>
              <div>订单创建时间（北京时间 UTC+8）：<span className="font-semibold text-foreground">{createdAt}</span></div>
            </div>
          </div>

          <div className="custom-scrollbar min-h-0 flex-1 space-y-2 overflow-y-scroll px-3 py-3">
            {tradeTxHash ? <TransactionHashPanel txHash={tradeTxHash} /> : null}
            <Module index={1} title="标的信息">
              <Field label="标的名称" value={text(order.underlyingName)} />
              <Field label="标的代码" value={text(order.underlyingCode)} />
              <Field label="交易市场" value={text(order.market)} />
              <Field label="资产类别" value={assetCategoryLabel(order)} />
              <Field label="所属区域" value={text(order.country)} />
              <Field label="当前参考价格" value={`${formatReferencePrice(text(order.refPrice, ''), '')} ${underlyingCurrency}`} />
            </Module>

            <Module index={2} title="合约参数">
              <Field label="合约结构" value={structure} />
              <Field label="方向" value={`${isSellerOrder ? '卖出' : '买入'}${directionLabel(order.direction)}`} />
              <Field label="名义本金" value={money(order.notionalUSDT, currency)} />
              <Field label="结算币种" value={currency} />
              <Field label="开仓费率" value={isSellerOrder ? sellerOpeningRate : buyerOpeningRate} highlight={isSellerOrder} />
              <Field label="合约期限" value={`${contractDays(order)}（${startDate} 至 ${expiryDate}）`} wide />
            </Module>

            <Module index={3} title={isSellerOrder ? '卖方费用确认' : '买方费用确认'}>
              {isSellerOrder ? (
                <>
                  <Field label="卖方收取开仓费率" value={sellerOpeningRate} highlight />
                  <Field label="卖方可收取开仓费" value={moneyValue(sellerOpeningFee)} />
                  <Field label="卖方收取隔夜利率" value={isSpread ? overnightRate : '0.00%/天（当前结构不适用）'} highlight={isSpread} />
                  <Field label="卖方可收取隔夜利息" value={isSpread ? `${moneyValue(overnightInterest)}/天` : '0 USDT/天（不适用）'} />
                  {isWinwin ? <Field label="卖方收取盈利分成" value={profitShareRate} highlight /> : null}
                  {isWinwin ? <Field label="卖方可收取盈利分成" value="按最终成交收益计算" /> : null}
                  <Field label="报价费" value={`1 ${currency}`} />
                  <Field label="协议费" value="成交时由买方支付" />
                </>
              ) : (
                <>
                  <Field label="买方最高开仓费率" value={<>{buyerOpeningRate} <span className="ml-1 text-emerald-300">已同步</span></>} highlight />
                  <Field label="最终成交开仓费率" value={finalOpeningRate} highlight={acceptedQuoteTermsReady} />
                  {isSpread ? <Field label="买方最高可接受隔夜利率" value={`${(toNumber(order.buyerMaxOvernightRateBp) ?? 0) / 100}%/天（已同步）`} highlight /> : null}
                  {isSpread ? <Field label="最终成交隔夜利率" value={finalOvernightRate} highlight={acceptedQuoteTermsReady} /> : null}
                  {isWinwin ? <Field label="买方最高可接受盈利分成" value={profitShareRate} highlight /> : null}
                  {isWinwin ? <Field label="最终成交盈利分成" value={finalProfitShareRate} highlight={acceptedQuoteTermsReady} /> : null}
                  <Field label="询价费" value={`1 ${currency}`} />
                  <Field label="协议费" value="名义本金 × 0.1%" />
                </>
              )}
            </Module>

            <Module index={4} title="履约责任与协商规则">
              {isSellerOrder ? (
                <>
                  <Field label="4.1 卖方初始保证金率" value={sellerInitialMarginRate} />
                  <Field label="卖方追保时限" value={sellerMarginCallHours} />
                  <Field label="卖方单次最低追加保证金率" value={percent(order.sellerAdditionalMarginRate, '3.00%')} />
                  <Field label="卖方追保触发线" value={percent(order.sellerMaintenanceMarginRate, '5.00%')} />
                  <Field label="卖方强平触发线" value={percent(order.sellerLiquidationMarginRate, '1.00%')} />
                  <Field label="4.2 买方初始保证金率" value={buyerTerms.marginRate} />
                  <Field label="买方追保时限" value={buyerTerms.marginCallDeadline} />
                  <Field label="买方单次最低追加保证金率" value={buyerTerms.additionalMarginRate} />
                  <Field label="买方追保触发线" value={buyerTerms.maintenanceMarginRate} />
                  <Field label="买方强平触发线" value={buyerTerms.liquidationMarginRate} />
                  <Field label="卖方类型" value={sellerType} highlight />
                </>
              ) : (
                <>
                  <Field label="4.1 买方初始保证金率" value={buyerTerms.marginRate} />
                  <Field label="买方追保时限" value={buyerTerms.marginCallDeadline} />
                  <Field label="买方单次最低追加保证金率" value={buyerTerms.additionalMarginRate} />
                  <Field label="买方追保触发线" value={buyerTerms.maintenanceMarginRate} />
                  <Field label="买方强平触发线" value={buyerTerms.liquidationMarginRate} />
                  <Field label="4.2 卖方类型" value={sellerType} highlight />
                  <Field label="卖方最低初始保证金率" value={sellerInitialMarginRate} />
                  <Field label="卖方追保时限" value={sellerMarginCallHours} />
                  <Field label="卖方追保触发线" value={percent(order.sellerMaintenanceMarginRate, '待卖方报价')} />
                  <Field label="卖方强平触发线" value={percent(order.sellerLiquidationMarginRate, '待卖方报价')} />
                </>
              )}
              <Field label="4.3 提前行权" value={`T+${text(order.exerciseDelay, '1')}`} />
              <Field label="喂价规则" value={feedRuleLabel(order.feedRule)} />
              <Field label="仲裁窗口" value={hours(order.arbitrationWindow, '24小时')} />
              <Field label="强平规则" value={liquidationRuleLabel(order.liquidationRule)} />
            </Module>

            {originalTermsOnly ? <Module index={5} title="原始资金条款（非退款凭证）">
              <Field label="名义本金" value={money(order.notionalUSDT, currency)} />
              <Field label="约定开仓费率" value={percent(order.premiumRate)} />
              <Field label="约定期权费" value={money(order.premiumAmount, currency)} />
              <Field label="原始保证金" value={money(order.marginAmount ?? order.initialMargin, currency)} />
              <Field label="实际退款及服务费" value="以取消结果中的已核验交易记录为准；不按当前配置重算。" wide />
            </Module> : <Module index={5} title={isSellerOrder ? '报价订单确认' : '询价订单确认'}>
              <Field label="合约结构" value={structure} />
              <Field label="方向" value={`${isSellerOrder ? '卖出' : '买入'}${directionLabel(order.direction)}`} />
              <Field label="名义本金" value={money(order.notionalUSDT, currency)} />
              <Field label="结算币种" value={currency} />
              <Field label="合约期限" value={`${contractDays(order)}（${startDate} 至 ${expiryDate}）`} wide />
              <Field label={isSellerOrder ? '卖方初始保证金' : '最高开仓费'} value={isSellerOrder ? `${moneyValue(sellerInitialMargin)}（${sellerInitialMarginRate}）` : `${moneyValue(buyerOpeningFee)}（${buyerOpeningRate}）`} highlight />
              <Field label={isSellerOrder ? '卖方需准备' : '买方需准备'} value={moneyValue(isSellerOrder ? sellerPreparedTotal : buyerPreparedTotal)} highlight />
              <Field label="协议费" value={isSellerOrder ? '发布时不由卖方支付' : moneyValue(protocolFeeAmount)} />
              <Field label={isSellerOrder ? '报价费' : '询价费'} value={`1 ${currency}`} />
              <Field label="执行规则" value={`提前行权 T+${text(order.exerciseDelay, '1')} / ${feedRuleLabel(order.feedRule)} / ${liquidationRuleLabel(order.liquidationRule)}`} wide />
            </Module>}

            {actions ? <div className="pt-1">{actions}</div> : null}
          </div>

          <div className="shrink-0 border-t border-border/70 bg-card px-3 py-3">
            <button
              type="button"
              onPointerDown={handleClose}
              onMouseDown={handleClose}
              onTouchStart={handleClose}
              onClick={handleClose}
              className="h-10 w-full rounded-md border border-primary/40 bg-primary/15 text-sm font-semibold text-foreground transition hover:bg-primary/25"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default OrderDetailModal;
