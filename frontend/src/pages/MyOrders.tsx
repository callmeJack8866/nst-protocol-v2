import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useCallback, useRef } from 'react';
import { getMarginCountdown } from '../utils/marginCountdown';
import { canAddPositionMargin, hasMarginAccount } from '../utils/marginActions';
import { getSellerMarginTarget } from '../utils/sellerMarginTarget';
import { createRpcHoldingRiskReader } from '../utils/holdingRiskReader';
import { dynamicFeedCompletion, matchesPendingDynamicFeed, type PendingDynamicFeed } from '../utils/dynamicRiskSync';
import { normalizeRiskSnapshot, getHoldingRiskReadKey, selectCurrentRiskRead, resolveHoldingRiskSides, type HoldingRiskStatus, type HoldingRiskSnapshot, type HoldingRiskRead } from '../utils/holdingRiskSnapshot';
import { getHoldingRiskSummary } from '../utils/holdingPortfolioRisk';
import { HoldingRiskBadge } from '../components/HoldingRiskBadge';
import { isExpiredUnmatchedMarketOrder } from '../utils/expiredMarketWindow';
import { getUnderlyingCurrency, formatUnderlyingPrice } from '../utils/underlyingPrice';
import { prepareQuoteStep, lockQuoteOperation, unlockQuoteOperation } from '../utils/quoteTransaction';
import { WalletSignatureCancelledError } from '../utils/walletSignature';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Contract, JsonRpcProvider, formatUnits, parseUnits, type TransactionReceipt } from 'ethers';
import { readInitialFeedFinancialRules, calculateInitialPriceRejection, type InitialFeedFinancialRules } from '../utils/initialFeedFinancialRules';

import { useFeedProtocol, useOptions, useVolumeBasedFeed } from '../hooks';
import { useToast } from '../components/Toast';
import { useWalletContext } from '../context/WalletContext';
import { FEED_TIER, FEED_TYPE, ORDER_STATUS } from '../constants/orderStatus';
import { resolveOrderAssetCategory } from '../constants/assetPresets';
import { ActionButton, EmptyState, PillTab, SectionCard, StatusBadge } from '../components/UI';
import OrderDetailModal from '../components/OrderDetailModal';
import NstSelect from '../components/NstSelect';
import { getNstArbitrationCaseStatus, registerNstArbitrationCase, type NstArbitrationCaseStatus } from '../services/feedEngineArbitration';
import { formatCountdownToTimestamp } from '../utils/countdown';
import { BEIJING_TIME_ZONE, formatBeijingDateTime } from '../utils/beijingTime';
import { getMarketListingExpiresAt, isMarketListingExpired } from '../utils/marketLifecycle';
import { getContractAddresses, getTargetChainConfig, TARGET_CHAIN_ID } from '../contracts/config';
import { ConfigABI, FeedProtocolABI, MarginRiskReaderABI, OptionsSettlementABI } from '../contracts/abis';
import { getPreTradeOrderTab } from '../../../shared/myOrderTabs.mts';
import { canRequoteSellerQuote, getSellerQuoteLifecycle } from '../../../shared/sellerQuoteLifecycle.mts';
import { buildActiveSellerRequote } from '../utils/sellerRequote';
import { countActiveQuotes, getBuyerAcceptedPhaseLabel, getBuyerQuoteLifecycle, isActiveQuote } from '../../../shared/quoteSelectionLifecycle.mts';
import { parseOrderTradeTransaction, saveOrderTradeTransaction } from '../utils/orderTransaction';
import { calculateMarginRiskMetrics, normalizeBasisPoints } from '../utils/marginRisk';
import { calculatePositionPnl } from '../../../shared/positionPnl.mts';
import { calculateHoldingFeeBreakdown, calculateHoldingNetPnl, type FundingRecord } from '../utils/holdingPnl';
import { HoldingFundingDetails } from '../components/HoldingFundingDetails';
import { DynamicFeedPaymentDetails } from '../components/DynamicFeedPaymentDetails';
import { createRpcDynamicFeedGateReader, pendingDynamicFeedMessage, isDuplicateDynamicFeedError, readDynamicFeedQuote, readDynamicFeedChoices, submitDynamicFeedPayment, parseDynamicFeedPayment, assertSameQuote, withFeedReadTimeout, type DynamicFeedChoice, type DynamicFeedQuote, type FeedPaymentProgress, type FeedPaymentResult } from '../utils/dynamicFeedPayment';
import { DynamicFeedChoices, DynamicFeedConfirmation } from '../components/DynamicFeedConfirmation';
import { mergeTradeInitialFeed } from '../utils/initialFeedHistory';
import { QuoteOrderHeading, QuoteOrderTag } from '../components/QuoteOrderHeading';
import { BuyerQuoteSyncNotice } from '../components/BuyerQuoteSyncNotice';
import { getBuyerQuoteRead, type BuyerQuoteReadPhase } from '../utils/buyerQuoteRead';
import { createBuyerQuoteScheduler, type BuyerQuoteCandidate } from '../utils/buyerQuoteScheduler';
import { applyBuyerQuoteAcceptance, isOpenBuyerQuotePhase, mergeBuyerOrderRead, readBuyerQuoteAcceptance } from '../utils/buyerQuoteAcceptance';
import { OrderProgressPanel } from '../components/OrderProgressPanel';
import { InitialTradeWindowNotice } from '../components/InitialTradeWindowNotice';
import { getInitialTradeWindow, initialWindowCountdown, initialWindowTimeoutLabel } from '../utils/initialTradeWindow';
import { assertInitialTradeDecision } from '../../../shared/initialTradeWindow.mts';
import { QuoteCancellationNotice, QuoteConditionRow, QuoteTradeInfo, QuoteRecordsGroup, QuoteIcon, QuoteCardDetails, QuoteCardToggle, QuoteSellerTerms } from '../components/QuoteConditionRow';
import { inactiveBuyerQuoteStatus, splitBuyerQuoteRecords } from '../utils/buyerHallQuotes';
import { getOrderFunding, invalidateOrderFunding, type OrderFundingLedger } from '../services/orderFunding';
import { OrderCancellationDetails } from '../components/OrderCancellationDetails';
import { createRpcCancellationReader } from '../services/cancellationReader';
import { OrderAlertsPanel } from '../components/TradeAlerts';
import { CancellationResultCard } from '../components/CancellationResultCard';
import { parseCancellationResult, readCancellationServiceFeeWithFallback, type CancellationOutcome, type CancellationContext } from '../services/cancellationResult';
import { isInitialFeedTimeoutEligible } from '../../../shared/initialFeedTimeout';
import { getFeedEngineOrderProfiles, getFeedEngineOrderResult, selectInitialFeedProfilesByOrder, type FeedEngineOrderProfile } from '../services/feedEngineOrders';
import { getFeedHistoryNodeStats, selectSettledSingleNodeFeeds, type SettledSingleNodeFeeds } from '../utils/feedHistoryNodes';
import { countSettledFeedNodes, knownFeedNodes, matchSettlementFeedProfile, settlementFeedReceiptCandidate, verifySettlementFeedHash } from '../utils/settlementFeedEvidence';
import { mergeAuthoritativeOrderSnapshot, mergeOrderSnapshot, mergeSellerOrderSnapshots, promoteConfirmedOrderToHolding } from '../../../shared/sellerOrderSync.mts';
import type { SellerQuoteHistoryEntry } from '../../../shared/sellerQuoteHistory.mts';
import { currentExerciseFeed, exerciseFeedDeadline, exerciseFeedFromReceipt, readExerciseFeedOpportunity, SellerExerciseFeedError, type ExerciseFeedTarget } from '../utils/exerciseSellerFeed';

type StatusFilter = 'all' | 'inquiry' | 'quote' | 'live' | 'settlement' | 'arbitration' | 'settled' | 'history';
type HoldingFilter = 'all' | 'exercise' | 'attention' | 'normal';
type InitialRejectionReview = {
  orderId: number;
  underlyingName: string;
  underlyingCode: string;
  decisionRound: string;
  rateBp: number;
  funds: ReturnType<typeof calculateInitialPriceRejection>;
};

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const DEFAULT_CLOSING_FEED_DEADLINE_SECONDS = 10 * 60;
const AUTO_PENDING_SETTLEMENT_SECONDS = 24 * 60 * 60;
const LEGACY_ACTIVE_ORDER_CLEANUP_MAX_ID = 40;
const SELLER_ORDER_READ_BATCH_SIZE = 4;
const QUOTE_CHANGED_FIELD = {
  premiumRate: 1 << 0,
  marginRate: 1 << 1,
  overnightRate: 1 << 2,
  profitShareRate: 1 << 3,
  sellerAdditionalMarginRate: 1 << 4,
  sellerMarginCallDeadline: 1 << 5,
  sellerMaintenanceMarginRate: 1 << 6,
  sellerLiquidationMarginRate: 1 << 7,
  sellerWithdrawableMarginRate: 1 << 8,
  liquidationRule: 1 << 9,
  consecutiveDays: 1 << 10,
  dailyLimitPercent: 1 << 11,
} as const;

const statusFilterOptions: { label: string; value: StatusFilter }[] = [
  { label: '全部', value: 'all' },
  { label: '询价中', value: 'inquiry' },
  { label: '报价中', value: 'quote' },
  { label: '持仓中', value: 'live' },
  { label: '待结算', value: 'settlement' },
  { label: '仲裁中', value: 'arbitration' },
  { label: '已结算', value: 'settled' },
  { label: '历史', value: 'history' },
];

type ExerciseReasonOption = {
  value: string;
  label: string;
  structure: string;
  reasonType: '正常' | '卖方违约' | '卖方完全违约';
};

const buyerExerciseReasons: ExerciseReasonOption[] = [
  { value: 'buyer_tn_or_expiry', label: '满足 T+N 提前 / 到期行权条件', structure: '全部结构', reasonType: '正常' },
  { value: 'buyer_consecutive_float', label: '满足连续 N 天浮动 X% 条件', structure: '全部结构', reasonType: '正常' },
  { value: 'seller_margin_timeout', label: '卖方追保超时未补足保证金', structure: '全部结构', reasonType: '卖方违约' },
  { value: 'seller_liquidation_trigger', label: '卖方保证金触发强平条件', structure: '全部结构', reasonType: '卖方违约' },
];

const sellerExerciseReasons: ExerciseReasonOption[] = [
  { value: 'seller_expiry_option', label: '满足到期行权条件', structure: '期权结构', reasonType: '正常' },
  { value: 'seller_consecutive_float', label: '满足连续 N 天浮动 X% 条件', structure: '共赢结构 / 差价结构', reasonType: '正常' },
  { value: 'buyer_margin_timeout', label: '买方追保超时未补足保证金', structure: '共赢结构 / 差价结构', reasonType: '正常' },
  { value: 'buyer_liquidation_trigger', label: '买方保证金触发强平条件', structure: '共赢结构 / 差价结构', reasonType: '正常' },
  { value: 'seller_full_default_early', label: '卖方主动发起提前行权终止', structure: '共赢结构 / 差价结构', reasonType: '卖方完全违约' },
];

const defaultBuyerExerciseReason = buyerExerciseReasons[0].value;

function toNumber(value: any) {
  if (typeof value === 'bigint') return Number(formatUnits(value, 18));
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Number(value || 0);
  return 0;
}

function formatMoney(value: any) {
  const num = toNumber(value);
  return `$${num.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function formatFeedPrice(value: any, order: any) {
  return formatUnderlyingPrice(toNumber(value), getUnderlyingCurrency(order)) || '等待 Feed 回传';
}

function getSettlementCurrencyLabel(order: any) {
  const currency = String(order?.settlementCurrency || '').trim();
  if (currency && !/^0x[a-fA-F0-9]{40}$/.test(currency)) {
    return currency.toUpperCase();
  }

  const token = String(order?.settlementToken || currency || '').trim();
  const configuredUsdt = String(getContractAddresses(TARGET_CHAIN_ID).USDT || '').toLowerCase();
  if (token && token.toLowerCase() === configuredUsdt) return 'USDT';

  // The current NST contracts only support USDT settlement. Unknown or legacy
  // token addresses stay in chain details instead of being shown as a symbol.
  return 'USDT';
}

function formatFeedPriceWithCurrency(value: any, currency: string) {
  return formatUnderlyingPrice(toNumber(value), currency);
}

function formatPercentFromBp(value: any) {
  const num = Number(value || 0) / 100;
  return `${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function quoteRateInputFromBp(value: any, emptyWhenZero = false) {
  const bp = Number(value || 0);
  if (emptyWhenZero && bp <= 0) return '';
  return (bp / 100).toFixed(2);
}

function formatBooleanStatus(value: boolean) {
  return value ? '可用' : '不可用';
}

function getLiquidationRuleLabel(value: any) {
  return Number(value || 0) === 0 ? '不接受强平' : '接受强平';
}

function formatShortAddress(address?: string) {
  if (!address) return '--';
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function isSameAddress(left?: string | null, right?: string | null) {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

const MONEY_FIELDS = new Set([
  'notionalUSDT',
  'strikePrice',
  'premiumAmount',
  'buyerPremiumReserve',
  'marginAmount',
  'initialMargin',
  'currentMargin',
  'buyerInitialMargin',
  'buyerCurrentMargin',
  'premiumEscrowAmount',
  'premiumReleasedAmount',
  'lastFeedPrice',
  'dividendAmount',
]);

const ORDER_DETAIL_FIELDS = [
  'orderId',
  'buyer',
  'seller',
  'underlyingName',
  'underlyingCode',
  'assetCategory',
  'market',
  'country',
  'refPrice',
  'settlementToken',
  'settlementCurrency',
  'contractStructure',
  'direction',
  'notionalUSDT',
  'strikePrice',
  'expiryTimestamp',
  'premiumRate',
  'premiumAmount',
  'buyerPremiumReserve',
  'initialMargin',
  'currentMargin',
  'buyerInitialMargin',
  'buyerCurrentMargin',
  'buyerMarginRate',
  'buyerMaintenanceMarginRate',
  'buyerLiquidationMarginRate',
  'minMarginRate',
  'maxPremiumRate',
  'premiumEscrowAmount',
  'premiumReleasedAmount',
  'overnightRateBp',
  'profitShareRate',
  'buyerAdditionalMarginRate',
  'buyerMarginCallDeadline',
  'buyerWithdrawableMarginRate',
  'buyerMaxOvernightRateBp',
  'sellerAdditionalMarginRate',
  'sellerMarginCallDeadline',
  'sellerMaintenanceMarginRate',
  'sellerLiquidationMarginRate',
  'sellerWithdrawableMarginRate',
  'liquidationRule',
  'consecutiveDays',
  'dailyLimitPercent',
  'exerciseDelay',
  'sellerType',
  'designatedSeller',
  'arbitrationWindow',
  'marginCallDeadline',
  'dividendAdjustment',
  'feedRule',
  'status',
  'createdAt',
  'matchedAt',
  'settledAt',
  'finalFeedRequestedAt',
  'lastFeedPrice',
  'dividendAmount',
  'marginCallSide',
] as const;

const ORDER_RESULT_FIELDS = [
  'orderId',
  'buyer',
  'seller',
  'underlyingName',
  'underlyingCode',
  'market',
  'country',
  'refPrice',
  'settlementToken',
  'contractStructure',
  'direction',
  'notionalUSDT',
  'strikePrice',
  'expiryTimestamp',
  'premiumRate',
  'premiumAmount',
  'buyerPremiumReserve',
  'initialMargin',
  'currentMargin',
  'buyerInitialMargin',
  'buyerCurrentMargin',
  'buyerMarginRate',
  'buyerMaintenanceMarginRate',
  'buyerLiquidationMarginRate',
  'minMarginRate',
  'maxPremiumRate',
  'premiumEscrowAmount',
  'premiumReleasedAmount',
  'overnightRateBp',
  'profitShareRate',
  'buyerAdditionalMarginRate',
  'buyerMarginCallDeadline',
  'buyerWithdrawableMarginRate',
  'buyerMaxOvernightRateBp',
  'sellerAdditionalMarginRate',
  'sellerMarginCallDeadline',
  'sellerMaintenanceMarginRate',
  'sellerLiquidationMarginRate',
  'sellerWithdrawableMarginRate',
  'liquidationRule',
  'consecutiveDays',
  'dailyLimitPercent',
  'exerciseDelay',
  'sellerType',
  'designatedSeller',
  'arbitrationWindow',
  'marginCallDeadline',
  'dividendAdjustment',
  'feedRule',
  'status',
  'createdAt',
  'matchedAt',
  'settledAt',
  'finalFeedRequestedAt',
  'lastFeedPrice',
  'dividendAmount',
] as const;

function readOrderField(order: any, key: string, index: number) {
  if (order && order.orderId === undefined && Array.isArray(order) && order.length === 1 && Array.isArray(order[0])) {
    return readOrderField(order[0], key, index);
  }
  if (order?.[key] !== undefined) return order[key];
  if (typeof order?.getValue === 'function') {
    try {
      const value = order.getValue(key);
      if (value !== undefined) return value;
    } catch {
      // ethers Result throws when a name does not exist; fall through to tuple index.
    }
  }
  return Array.isArray(order) ? order[index] : undefined;
}

function getOrderId(order: any) {
  return Number(readOrderField(order, 'orderId', 0) || 0);
}

function toPlainOrder(order: any) {
  if (!order) return order;
  if (order.__plainOrder) return order;
  const plain = Object.fromEntries(
    ORDER_RESULT_FIELDS.map((key, index) => [key, readOrderField(order, key, index)])
  );
  return { ...order, ...plain, __plainOrder: true };
}

function normalizeOrderField(key: string, value: any) {
  if (typeof value !== 'bigint') return value;
  if (MONEY_FIELDS.has(key)) return toNumber(value);
  return Number(value);
}

function normalizeOrderForDetail(order: any) {
  return Object.fromEntries(
    ORDER_DETAIL_FIELDS.map((key) => {
      const index = ORDER_RESULT_FIELDS.indexOf(key as typeof ORDER_RESULT_FIELDS[number]);
      return [key, normalizeOrderField(key, readOrderField(order, key, index))];
    })
  );
}

function formatDate(value: any) {
  const timestamp = typeof value === 'bigint' ? Number(value) : Number(value || 0);
  if (!timestamp) return '--';
  return new Date(timestamp * 1000).toLocaleDateString('zh-CN', {
    timeZone: BEIJING_TIME_ZONE,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatFullDateTime(value: any) {
  return formatBeijingDateTime(value);
}

function getBuyerInquiryContractPeriod(order: { createdAt?: unknown; expiryTimestamp?: unknown }) {
  const start = Number(order.createdAt || 0);
  const end = Number(order.expiryTimestamp || 0);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start <= 0 || end <= start) return '--';
  // Use the Beijing calendar dates, as in the published start/end date fields.
  const day = (timestamp: number) => Math.floor((timestamp + 8 * 3600) / 86400);
  const days = day(end) - day(start);
  return days > 0 ? `${days} 天` : '不足 1 天';
}

function getRfqDeadline(order: any) {
  const status = getStatusValue(order);
  const createdAt = Number(order.createdAt || 0);
  if (!createdAt) return 0;
  if (status !== ORDER_STATUS.RFQ_CREATED && status !== ORDER_STATUS.QUOTING && order.status !== 'PENDING') return 0;
  return getMarketListingExpiresAt(order);
}

function getRfqDeadlineText(order: any, nowTimestamp: number) {
  const deadline = getRfqDeadline(order);
  if (!deadline) return '--';
  if (nowTimestamp >= deadline) return '已过期，不可成交';
  return `剩余 ${formatCountdownToTimestamp(deadline, nowTimestamp)}`;
}

function getBuyerInquiryCollapsedStatus(order: any, quoteCapacity: number, nowTimestamp: number) {
  const acceptedPhaseLabel = getBuyerAcceptedPhaseLabel(order);
  if (acceptedPhaseLabel) return acceptedPhaseLabel;
  if (isOpenOrderExpired(order, nowTimestamp)) return '已过期';
  if (quoteCapacity >= 5) return '报价已满';
  return '等待报价';
}

function getChineseOrderStatusLabel(status: number) {
  switch (status) {
    case ORDER_STATUS.RFQ_CREATED:
      return '待报价';
    case ORDER_STATUS.QUOTING:
      return '报价中';
    case ORDER_STATUS.MATCHED:
      return '待卖方确认标的价格';
    case ORDER_STATUS.WAITING_INITIAL_FEED:
      return '报价已接受，待初始喂价';
    case ORDER_STATUS.LIVE:
      return '合约已生效 / 持仓中';
    case ORDER_STATUS.WAITING_FINAL_FEED:
      return '待行权喂价';
    case ORDER_STATUS.PENDING_SETTLEMENT:
      return '待结算';
    case ORDER_STATUS.ARBITRATION:
      return '仲裁中';
    case ORDER_STATUS.SETTLED:
      return '已结算';
    case ORDER_STATUS.LIQUIDATED:
      return '已强平';
    case ORDER_STATUS.CANCELLED:
      return '已取消';
    default:
      return '未知状态';
  }
}

function getMyOrderTypeLabel(order: { sellerQuotePending?: unknown }, isSellerOrder: boolean) {
  if (isSellerOrder) return order?.sellerQuotePending ? '卖单（报价）' : '卖单';
  return '买单';
}

function getMyOrderNumberText(orderId: number, isSellerOrder: boolean) {
  const prefix = isSellerOrder ? '卖单' : '买单';
  const codePrefix = isSellerOrder ? 'S' : 'B';
  return `${prefix} ${orderId} · #${codePrefix}-${orderId.toString().padStart(5, '0')}`;
}

function getPublicSellerOrderStatus(order: Record<string, unknown>, nowTimestamp: number) {
  const status = getStatusValue(order);
  if (
    status === ORDER_STATUS.CANCELLED ||
    status === ORDER_STATUS.SETTLED ||
    status === ORDER_STATUS.LIQUIDATED
  ) {
    return getChineseOrderStatusLabel(status);
  }
  if (isOpenOrderExpired(order, nowTimestamp)) return '已过期';
  if (status === ORDER_STATUS.RFQ_CREATED) return '等待成交';
  if (status === ORDER_STATUS.MATCHED) return '待卖方确认标的价格';
  if (status === ORDER_STATUS.WAITING_INITIAL_FEED) return '报价已接受，待初始喂价';
  return getChineseOrderStatusLabel(status);
}

function getMyOrderPhaseLabel(
  order: Record<string, unknown>,
  isSellerOrder: boolean,
  nowTimestamp: number
) {
  const status = getStatusValue(order);

  if (
    status === ORDER_STATUS.CANCELLED ||
    status === ORDER_STATUS.SETTLED ||
    status === ORDER_STATUS.LIQUIDATED
  ) {
    return getChineseOrderStatusLabel(status);
  }
  if (isOpenOrderExpired(order, nowTimestamp)) return '已过期';

  switch (status) {
    case ORDER_STATUS.RFQ_CREATED:
      return isSellerOrder ? '等待成交' : '询价/报价阶段';
    case ORDER_STATUS.QUOTING:
      return '询价/报价阶段';
    case ORDER_STATUS.MATCHED:
      return toNumber(order.lastFeedPrice) > 0 ? '待卖方确认标的价格' : '报价已接受，待初始喂价';
    case ORDER_STATUS.WAITING_INITIAL_FEED:
      return '报价已接受，待初始喂价';
    case ORDER_STATUS.LIVE:
      return '合约已生效 / 持仓中';
    case ORDER_STATUS.WAITING_FINAL_FEED:
      return '待行权喂价';
    case ORDER_STATUS.PENDING_SETTLEMENT:
      return '待结算';
    case ORDER_STATUS.ARBITRATION:
      return '仲裁中';
    default:
      return getChineseOrderStatusLabel(status);
  }
}

function isOpenOrderExpired(order: any, nowTimestamp: number) {
  return Boolean(getRfqDeadline(order) && isMarketListingExpired(order, nowTimestamp));
}

function isCancelStillAvailable(order: any, isSellerOrder: boolean) {
  const status = getStatusValue(order);
  if (isSellerOrder) {
    const buyer = String(order.buyer || ZERO_ADDRESS).toLowerCase();
    return buyer === ZERO_ADDRESS.toLowerCase() && status === ORDER_STATUS.RFQ_CREATED;
  }
  return status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING;
}

function getCancelErrorMessage(err: any) {
  const text = [err?.reason, err?.shortMessage, err?.message, err?.info?.error?.message].filter(Boolean).join(' ');
  if (/CannotCancelAfterMatch|InvalidStatus|NotInRFQPhase|already matched|execution reverted/i.test(text)) {
    return '订单已成交或状态已变化，当前无法取消。页面已刷新最新状态。';
  }
  return err?.reason || err?.shortMessage || err?.message || '取消订单失败';
}

function getStatusValue(order: any) {
  return typeof order.status === 'bigint' ? Number(order.status) : Number(order.status || 0);
}

function getOrderReadVersion(order: any) {
  return [
    getStatusValue(order),
    Number(order?.quoteStatus ?? 0),
    Number(order?.quoteId ?? 0),
    Number(order?.quoteVersion ?? 0),
    Number(order?.matchedAt ?? 0),
    Number(order?.settledAt ?? 0),
    Number(order?.finalFeedRequestedAt ?? 0),
    Number(order?.createdAt ?? 0),
  ].join(':');
}

function getSilentOrderRefreshVersion(order: any) {
  return [
    getStatusValue(order),
    Number(order?.matchedAt ?? 0),
    Number(order?.settledAt ?? 0),
    Number(order?.finalFeedRequestedAt ?? 0),
    String(order?.lastFeedPrice ?? 0),
    String(order?.strikePrice ?? 0),
    String(order?.currentMargin ?? 0),
    String(order?.buyerCurrentMargin ?? 0),
    Number(order?.marginCallSide ?? 0),
    String(order?.initialFeedExpiresAt ?? 'unknown'),
    String(order?.sellerConfirmationExpiresAt ?? 'unknown'),
    String(order?.initialWindowsRead ?? 'unknown'),
  ].join(':');
}

function mergeSilentlyRefreshedOrders(currentOrders: any[], freshById: Map<number, any>) {
  let changed = false;
  const nextOrders = currentOrders.map((currentOrder) => {
    const orderId = Number(currentOrder?.orderId || 0);
    const freshOrder = freshById.get(orderId);
    if (!freshOrder) {
      return currentOrder;
    }
    const mergedOrder = currentOrder.__buyerOrderReadBlock || freshOrder.__buyerOrderReadBlock
      ? mergeBuyerOrderRead(currentOrder, freshOrder) : mergeOrderSnapshot(currentOrder, freshOrder);
    if (mergedOrder.__buyerOrderReadBlock !== currentOrder.__buyerOrderReadBlock) {
      changed = true;
      return mergedOrder;
    }
    if (getSilentOrderRefreshVersion(currentOrder) === getSilentOrderRefreshVersion(mergedOrder)) return currentOrder;
    changed = true;
    return mergedOrder;
  });
  return changed ? nextOrders : currentOrders;
}

function isLegacyActiveInquiryOrQuote(order: any) {
  const orderId = getOrderId(order);
  if (!orderId || orderId > LEGACY_ACTIVE_ORDER_CLEANUP_MAX_ID) return false;
  const status = getStatusValue(order);
  return status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING || Boolean(order?.sellerQuotePending);
}

function getActiveQuotes(order: any) {
  const nowTimestamp = Math.floor(Date.now() / 1000);
  const quotes = Array.isArray(order?.quotes) ? order.quotes : [];
  return quotes
    .filter((quote: any) => isActiveQuote(quote, nowTimestamp))
    .slice()
    .sort((a: any, b: any) => Number(a.premiumRate || 0) - Number(b.premiumRate || 0));
}

function getDisplayQuotes(order: any) {
  const quotes = Array.isArray(order?.quotes) ? order.quotes : [];
  return quotes.slice().sort((a: any, b: any) => Number(a.createdAt || a.timestamp || a.quoteId || 0) - Number(b.createdAt || b.timestamp || b.quoteId || 0));
}

function getQuoteStatusText(quote: any, parentOrder?: any) {
  const status = Number(quote?.status || 0);
  if (status === 0) return '等待买方确认';
  if (status === 1) return '买方已接受';
  if (status === 2) {
    const parentStatus = parentOrder ? getStatusValue(parentOrder) : undefined;
    return parentStatus === ORDER_STATUS.MATCHED ? '已失效：买方已接受其他卖方报价' : '买方已拒绝';
  }
  if (status === 3) return '已失效';
  if (status === 4) return '卖方已取消';
  return '未知状态';
}

function getContractStructureLabel(value: any) {
  const normalized = Number(value || 0);
  if (normalized === 1) return '差价结构';
  if (normalized === 2) return '共赢结构';
  return '期权结构';
}

function getSellerExerciseReasons(order: any) {
  const structure = Number(order?.contractStructure || 0);
  if (structure === 0) return sellerExerciseReasons.filter((item) => item.value === 'seller_expiry_option');
  return sellerExerciseReasons.filter((item) => item.value !== 'seller_expiry_option');
}

function findExerciseReason(options: ExerciseReasonOption[], value: string) {
  return options.find((item) => item.value === value) ?? options[0];
}

function getFeedRuleLabel(value: any) {
  return Number(value || 0) === 1 ? '跟量成交' : '市价成交';
}

function formatHoursFromSeconds(value: any) {
  const seconds = Number(value || 0);
  if (!seconds) return '--';
  return `${Math.max(1, Math.round(seconds / 3600))} 小时`;
}

function getConfiguredMarginCallDuration(order: any, side: 'buyer' | 'seller') {
  const value = Number(side === 'buyer' ? order.buyerMarginCallDeadline : order.sellerMarginCallDeadline);
  if (value > 0) return value;
  const legacyValue = Number(order.marginCallDeadline || 0);
  return legacyValue > 0 && legacyValue <= 30 * 24 * 3600 ? legacyValue : 0;
}

function getQuoteStatusLabel(order: any) {
  const status = Number(order?.quoteStatus ?? order?.status ?? 0);
  const orderStatus = getStatusValue(order);
  if (status === 0) {
    return orderStatus === ORDER_STATUS.WAITING_INITIAL_FEED || orderStatus === ORDER_STATUS.MATCHED
      ? '等待已选报价处理'
      : '待买方处理';
  }
  if (status === 1) return orderStatus >= ORDER_STATUS.LIVE && orderStatus < ORDER_STATUS.CANCELLED ? '已成交' : '买方已选择成交';
  if (status === 2) return '买方已拒绝成交';
  if (status === 3) return '已过期';
  if (status === 4) return '已取消';
  return '待买方处理';
}

function isSellerQuoteExpired(order: any, nowTimestamp: number) {
  const deadline = Number(order?.quoteExpiresAt || 0) || getRfqDeadline(order);
  return Boolean(deadline && nowTimestamp >= deadline);
}

function isSellerQuotePending(order: any, nowTimestamp: number) {
  const orderStatus = getStatusValue(order);
  return (
    Number(order?.quoteStatus ?? 0) === 0
    && (orderStatus === ORDER_STATUS.RFQ_CREATED || orderStatus === ORDER_STATUS.QUOTING)
    && !isSellerQuoteExpired(order, nowTimestamp)
  );
}

function canArchiveSellerQuote(order: any, nowTimestamp: number) {
  return !Boolean(order?.archivedBySeller) && !isSellerQuotePending(order, nowTimestamp);
}

function getSellerQuoteArchiveKey(order: any) {
  return `${Number(order?.orderId || 0)}-${Number(order?.quoteId || 0)}`;
}

function getActiveQuoteCapacity(order: any) {
  const nowTimestamp = Math.floor(Date.now() / 1000);
  const quotes = Array.isArray(order?.quotes) ? order.quotes : [];
  if (quotes.length) return countActiveQuotes(quotes, nowTimestamp);
  return order?.sellerQuotePending && isActiveQuote({
    status: order.quoteStatus,
    expiresAt: order.quoteExpiresAt,
  }, nowTimestamp) ? 1 : 0;
}

function getQuoteKey(orderId: number, quote: any, index: number) {
  return `${orderId}-${Number(quote?.quoteId || index + 1)}`;
}

function getSellerTypeText(quote: any, order?: any) {
  if (Number(order?.sellerType || 0) === 2) return '指定卖方';
  const normalized = Number(quote?.sellerType || 0);
  if (normalized === 1) return '席位卖方';
  if (normalized === 2) return '指定卖方';
  return '开放卖方';
}

function getSellerNameText(order: any, quote: any, quotes: any[]) {
  const rawName = quote?.sellerName || quote?.sellerAlias || quote?.sellerLabel;
  if (rawName) return String(rawName);
  const sellerType = getSellerTypeText(quote, order);
  if (sellerType === '指定卖方') return sellerType;
  const sellerAddresses = Array.from(new Set(
    quotes.map((item) => String(item?.seller || '').toLowerCase()).filter(Boolean)
  ));
  const sellerIndex = Math.max(0, sellerAddresses.indexOf(String(quote?.seller || '').toLowerCase()));
  return `${sellerType}${String.fromCharCode(65 + sellerIndex)}`;
}

function getQuoteChangedCount(order: any, quote: any) {
  const chainCount = Number(quote?.changedFieldsCount ?? 0);
  if (chainCount > 0) return chainCount;
  return getQuoteChangeRows(order, quote).filter((row) => row.modified).length;
}

function getQuoteSummaryItems(order: any, quote: any) {
  const structure = Number(order.contractStructure || 0);
  const items = [
    { label: '卖方报价开仓费率', value: formatPercentFromBp(quote.premiumRate) },
  ];
  if (structure === 2) {
    items.push({ label: '卖方要求分成比例', value: formatPercentFromBp(quote.profitShareRate || 0) });
  }
  if (structure === 1) {
    items.push({ label: '卖方报价隔夜利率', value: `${formatPercentFromBp(quote.overnightRateBp || 0)}/天` });
  }
  items.push(
    { label: '卖方初始保证金率', value: formatPercentFromBp(quote.marginRate) },
    { label: '已更改', value: `${getQuoteChangedCount(order, quote)} 项` }
  );
  return items;
}

function makeQuoteChangeRow(label: string, original: ReactNode, changed: ReactNode, bit: number) {
  const originalText = String(original ?? '--');
  const changedText = String(changed ?? '--');
  return {
    label,
    original,
    changed,
    bit,
    modified: originalText !== changedText,
  };
}

function getQuoteChangeRows(order: any, quote: any, includeUnmodified = false) {
  const rows = [
    ...getBuyerResponsibilityPairs(order).map((item) => makeQuoteChangeRow(item.label, item.value, item.value, 0)),
    makeQuoteChangeRow('卖方报价开仓费率', formatPercentFromBp(order.maxPremiumRate), formatPercentFromBp(quote.premiumRate), QUOTE_CHANGED_FIELD.premiumRate),
    makeQuoteChangeRow('卖方初始保证金率', formatPercentFromBp(order.minMarginRate), formatPercentFromBp(quote.marginRate), QUOTE_CHANGED_FIELD.marginRate),
  ];
  if (Number(order.contractStructure || 0) === 2) {
    rows.push(
      makeQuoteChangeRow(
        '卖方要求分成比例',
        formatPercentFromBp(order.profitShareRate || 0),
        formatPercentFromBp(quote.profitShareRate || 0),
        QUOTE_CHANGED_FIELD.profitShareRate
      )
    );
  }
  if (Number(order.contractStructure || 0) === 1) {
    rows.push(
      makeQuoteChangeRow(
        '卖方报价隔夜利率',
        `${formatPercentFromBp(order.buyerMaxOvernightRateBp || 0)}/天`,
        `${formatPercentFromBp(quote.overnightRateBp || 0)}/天`,
        QUOTE_CHANGED_FIELD.overnightRate
      )
    );
  }
  rows.push(
    makeQuoteChangeRow(
      '卖方单次最低追加保证金率',
      formatPercentFromBp(order.sellerAdditionalMarginRate || 0),
      formatPercentFromBp(quote.sellerAdditionalMarginRate || order.sellerAdditionalMarginRate || 0),
      QUOTE_CHANGED_FIELD.sellerAdditionalMarginRate
    ),
    makeQuoteChangeRow(
      '卖方追保时限',
      formatHoursFromSeconds(order.sellerMarginCallDeadline || order.marginCallDeadline || 0),
      formatHoursFromSeconds(quote.sellerMarginCallDeadline || order.sellerMarginCallDeadline || order.marginCallDeadline || 0),
      QUOTE_CHANGED_FIELD.sellerMarginCallDeadline
    ),
    makeQuoteChangeRow(
      '卖方追保触发线',
      formatPercentFromBp(order.sellerMaintenanceMarginRate || 0),
      formatPercentFromBp(quote.sellerMaintenanceMarginRate || order.sellerMaintenanceMarginRate || 0),
      QUOTE_CHANGED_FIELD.sellerMaintenanceMarginRate
    ),
    makeQuoteChangeRow(
      '卖方强平触发线',
      formatPercentFromBp(order.sellerLiquidationMarginRate || 0),
      formatPercentFromBp(quote.sellerLiquidationMarginRate || order.sellerLiquidationMarginRate || 0),
      QUOTE_CHANGED_FIELD.sellerLiquidationMarginRate
    ),
    makeQuoteChangeRow(
      '卖方可提取线',
      formatPercentFromBp(order.sellerWithdrawableMarginRate || 0),
      formatPercentFromBp(quote.sellerWithdrawableMarginRate || order.sellerWithdrawableMarginRate || 0),
      QUOTE_CHANGED_FIELD.sellerWithdrawableMarginRate
    ),
    makeQuoteChangeRow(
      '强平规则',
      getLiquidationRuleLabel(order.liquidationRule),
      getLiquidationRuleLabel(order.liquidationRule),
      QUOTE_CHANGED_FIELD.liquidationRule
    ),
    makeQuoteChangeRow(
      '连续天数',
      `${Number(order.consecutiveDays || 0)}天`,
      `${Number(order.consecutiveDays || 0)}天`,
      QUOTE_CHANGED_FIELD.consecutiveDays
    ),
    makeQuoteChangeRow(
      '浮动比例',
      `${Number(order.dailyLimitPercent || 0)}%`,
      `${Number(order.dailyLimitPercent || 0)}%`,
      QUOTE_CHANGED_FIELD.dailyLimitPercent
    )
  );
  const changedFieldsMask = Number(quote?.changedFieldsMask || 0);
  const rowsWithChainStatus = changedFieldsMask > 0
    ? rows.map((row) => ({ ...row, modified: (changedFieldsMask & row.bit) !== 0 }))
    : rows;
  if (includeUnmodified) return rowsWithChainStatus;
  return rowsWithChainStatus.filter((row) => row.modified);
}

function getSubmittedSellerQuoteSummaryItems(order: any) {
  const structure = Number(order.contractStructure || 0);
  const changedCount = Number(order.changedFieldsCount ?? 0) || getSubmittedSellerQuoteChangeRows(order).filter((row) => row.modified).length;
  const items = [
    { label: '卖方报价开仓费率', value: formatPercentFromBp(order.premiumRate) },
    { label: '卖方初始保证金率', value: formatPercentFromBp(order.marginRate ?? order.minMarginRate) },
  ];
  if (structure === 2) {
    items.push({ label: '卖方要求分成比例', value: formatPercentFromBp(order.profitShareRate || 0) });
  }
  if (structure === 1) {
    items.push({ label: '卖方报价隔夜利率', value: `${formatPercentFromBp(order.overnightRateBp || 0)}/天` });
  }
  items.push(
    { label: '结算币种', value: getSettlementCurrencyLabel(order) },
    { label: '已更改', value: `${changedCount} 项` }
  );
  return items;
}

function SellerQuoteHistory({ order, account, now }: {
  order: { orderId: number; quoteId: number; seller: string; contractStructure?: number; settlementToken?: string; settlementCurrency?: string; sellerQuoteHistory?: readonly SellerQuoteHistoryEntry[] };
  account: string | null | undefined;
  now: number;
}) {
  if (!isSameAddress(order.seller, account)) return null;
  const history = order.sellerQuoteHistory?.filter(quote => quote.orderId === Number(order.orderId)
    && quote.quoteId < Number(order.quoteId) && isSameAddress(quote.seller, account));
  if (!history?.length) return null;

  const statuses = [
    ['已提交', 'text-muted-foreground'], ['买方已接受报价', 'quote-accepted'], ['买方已拒绝报价', 'quote-rejected'],
    ['报价已过期', 'quote-expired'], ['我方已取消报价', 'quote-cancelled'],
  ];
  const percent = (value: number) => Number.isFinite(value) ? formatPercentFromBp(value) : '--';
  const structure = Number(order.contractStructure || 0);
  return <details className="quote-history seller-quote-history">
    <summary><span className="quote-history-expand">查看我方报价历史</span><span className="quote-history-collapse">收起我方报价历史</span>（{history.length}）</summary>
    <div>{history.map(quote => {
      const status = inactiveBuyerQuoteStatus(quote, now) ?? quote.status;
      const [statusLabel, tone] = statuses[status] ?? ['报价状态待核实', 'text-muted-foreground'];
      const items = [{ label: '开仓费率', value: percent(quote.premiumRate) }, { label: '初始保证金率', value: percent(quote.marginRate) }];
      if (structure === 1) items.push({ label: '隔夜利率', value: Number.isFinite(quote.overnightRateBp) ? `${percent(quote.overnightRateBp)}/天` : '--' });
      if (structure === 2) items.push({ label: '盈利分成', value: percent(quote.profitShareRate) });
      items.push({ label: '结算币种', value: getSettlementCurrencyLabel(order) });
      return <article key={quote.quoteId} className="quote-condition-row">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h4>报价 #{quote.quoteId}</h4><span className={`text-xs font-semibold ${tone}`}>{statusLabel}</span></div>
        <div className="quote-timestamp">报价时间：{formatFullDateTime(quote.createdAt)}（北京时间）</div>
        <div className="quote-condition-metrics mt-2">{items.map(item => <div key={item.label}><span>{item.label}</span><strong>{item.value}</strong></div>)}</div>
      </article>;
    })}</div>
  </details>;
}

function makeSubmittedQuoteChangeRow(label: string, original: ReactNode, changed: ReactNode, bit: number) {
  const originalText = String(original ?? '--');
  const changedText = String(changed ?? '--');
  return {
    label,
    original,
    changed,
    bit,
    modified: originalText !== changedText,
  };
}

function getSubmittedSellerQuoteChangeRows(order: any, includeUnmodified = false) {
  const rows = [
    ...getBuyerResponsibilityPairs(order).map((item) => makeSubmittedQuoteChangeRow(item.label, item.value, item.value, 0)),
    makeSubmittedQuoteChangeRow('卖方报价开仓费率', formatPercentFromBp(order.maxPremiumRate), formatPercentFromBp(order.premiumRate), QUOTE_CHANGED_FIELD.premiumRate),
    makeSubmittedQuoteChangeRow('卖方初始保证金率', formatPercentFromBp(order.minMarginRate), formatPercentFromBp(order.marginRate), QUOTE_CHANGED_FIELD.marginRate),
  ];
  if (Number(order.contractStructure || 0) === 2) {
    rows.push(
      makeSubmittedQuoteChangeRow(
        '卖方要求分成比例',
        formatPercentFromBp(order.originalProfitShareRate ?? order.profitShareRate ?? 0),
        formatPercentFromBp(order.profitShareRate || 0),
        QUOTE_CHANGED_FIELD.profitShareRate
      )
    );
  }
  if (Number(order.contractStructure || 0) === 1) {
    rows.push(
      makeSubmittedQuoteChangeRow(
        '卖方报价隔夜利率',
        `${formatPercentFromBp(order.buyerMaxOvernightRateBp || 0)}/天`,
        `${formatPercentFromBp(order.overnightRateBp || 0)}/天`,
        QUOTE_CHANGED_FIELD.overnightRate
      )
    );
  }
  rows.push(
    makeSubmittedQuoteChangeRow(
      '卖方单次最低追加保证金率',
      formatPercentFromBp(order.originalSellerAdditionalMarginRate ?? order.sellerAdditionalMarginRate ?? 0),
      formatPercentFromBp(order.sellerAdditionalMarginRate || 0),
      QUOTE_CHANGED_FIELD.sellerAdditionalMarginRate
    ),
    makeSubmittedQuoteChangeRow(
      '卖方追保时限',
      formatHoursFromSeconds(order.originalSellerMarginCallDeadline ?? order.sellerMarginCallDeadline ?? order.marginCallDeadline),
      formatHoursFromSeconds(order.sellerMarginCallDeadline || 0),
      QUOTE_CHANGED_FIELD.sellerMarginCallDeadline
    ),
    makeSubmittedQuoteChangeRow(
      '卖方追保触发线',
      formatPercentFromBp(order.originalSellerMaintenanceMarginRate ?? order.sellerMaintenanceMarginRate ?? 0),
      formatPercentFromBp(order.sellerMaintenanceMarginRate || 0),
      QUOTE_CHANGED_FIELD.sellerMaintenanceMarginRate
    ),
    makeSubmittedQuoteChangeRow(
      '卖方强平触发线',
      formatPercentFromBp(order.originalSellerLiquidationMarginRate ?? order.sellerLiquidationMarginRate ?? 0),
      formatPercentFromBp(order.sellerLiquidationMarginRate || 0),
      QUOTE_CHANGED_FIELD.sellerLiquidationMarginRate
    ),
    makeSubmittedQuoteChangeRow(
      '卖方可提取线',
      formatPercentFromBp(order.originalSellerWithdrawableMarginRate ?? order.sellerWithdrawableMarginRate ?? 0),
      formatPercentFromBp(order.sellerWithdrawableMarginRate || 0),
      QUOTE_CHANGED_FIELD.sellerWithdrawableMarginRate
    ),
    makeSubmittedQuoteChangeRow(
      '强平规则',
      getLiquidationRuleLabel(order.originalLiquidationRule ?? order.liquidationRule),
      getLiquidationRuleLabel(order.originalLiquidationRule ?? order.liquidationRule),
      QUOTE_CHANGED_FIELD.liquidationRule
    ),
    makeSubmittedQuoteChangeRow(
      '连续天数',
      `${Number(order.originalConsecutiveDays ?? order.consecutiveDays ?? 0)}天`,
      `${Number(order.originalConsecutiveDays ?? order.consecutiveDays ?? 0)}天`,
      QUOTE_CHANGED_FIELD.consecutiveDays
    ),
    makeSubmittedQuoteChangeRow(
      '浮动比例',
      `${Number(order.originalDailyLimitPercent ?? order.dailyLimitPercent ?? 0)}%`,
      `${Number(order.originalDailyLimitPercent ?? order.dailyLimitPercent ?? 0)}%`,
      QUOTE_CHANGED_FIELD.dailyLimitPercent
    )
  );
  const changedFieldsMask = Number(order.changedFieldsMask || 0);
  const rowsWithChainStatus = changedFieldsMask > 0
    ? rows.map((row) => ({ ...row, modified: (changedFieldsMask & row.bit) !== 0 }))
    : rows;
  if (includeUnmodified) return rowsWithChainStatus;
  if (changedFieldsMask > 0) {
    return rowsWithChainStatus.filter((row) => row.modified);
  }
  return rowsWithChainStatus.filter((row) => row.modified);
}

function getBuyerResponsibilityPairs(order: any) {
  const isOption = Number(order?.contractStructure || 0) === 0;
  const pickOriginal = (primary: any, fallback: any) => (
    primary === undefined || primary === null || primary === '' ? fallback : primary
  );
  if (isOption) {
    return [
      { label: '买方初始保证金率', value: '无' },
      { label: '买方追保时限', value: '无' },
      { label: '买方单次最低追加保证金率', value: '无' },
      { label: '买方追保触发线', value: '无' },
      { label: '买方强平触发线', value: '无' },
    ];
  }
  return [
    { label: '买方初始保证金率', value: formatPercentFromBp(pickOriginal(order.buyerMarginRate, order.quoteBuyerMarginRate) || 0) },
    { label: '买方追保时限', value: formatHoursFromSeconds(pickOriginal(order.buyerMarginCallDeadline, order.quoteBuyerMarginCallDeadline) || 0) },
    { label: '买方单次最低追加保证金率', value: formatPercentFromBp(pickOriginal(order.buyerAdditionalMarginRate, order.quoteBuyerAdditionalMarginRate) || 0) },
    { label: '买方追保触发线', value: formatPercentFromBp(pickOriginal(order.buyerMaintenanceMarginRate, order.quoteBuyerMaintenanceMarginRate) || 0) },
    { label: '买方强平触发线', value: formatPercentFromBp(pickOriginal(order.buyerLiquidationMarginRate, order.quoteBuyerLiquidationMarginRate) || 0) },
  ];
}

function SellerQuotePair({ label, value, highlight = false }: { label: string; value: ReactNode; highlight?: boolean }) {
  return (
    <div className="grid grid-cols-[0.95fr_1fr] gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={`font-medium ${highlight ? 'text-primary' : 'text-foreground'}`}>{value || '--'}</span>
    </div>
  );
}

function BuyerInquiryChangeRow({
  label,
  original,
  changed,
  status = '已修改',
}: {
  label: string;
  original: ReactNode;
  changed: ReactNode;
  status?: string;
}) {
  const same = String(original ?? '') === String(changed ?? '');
  return (
    <div className="grid grid-cols-[1fr_0.8fr_0.8fr_0.6fr] items-center border-b border-border/50 px-3 py-2 text-xs last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-foreground">{original || '--'}</span>
      <span className={same ? 'text-muted-foreground' : 'font-semibold text-foreground'}>{changed || '--'}</span>
      <span className={same ? 'text-muted-foreground' : 'text-foreground'}>{status}</span>
    </div>
  );
}

function QuoteChangeRow({ row }: { row: { label: string; original: ReactNode; changed: ReactNode; modified: boolean } }) {
  return (
    <BuyerInquiryChangeRow
      label={row.label}
      original={row.original}
      changed={row.changed}
      status={row.modified ? '已修改' : '未修改'}
    />
  );
}

function QuoteDetailPairs({ order, quote }: { order: any; quote: any }) {
  const structure = Number(order.contractStructure || 0);
  return (
    <div className="grid gap-3 p-4 sm:grid-cols-2">
      <SellerQuotePair label="报价编号" value={quote.quoteId ? `#${quote.quoteId}` : '--'} />
      <SellerQuotePair label="报价时间" value={formatFullDateTime(quote.createdAt || quote.timestamp || order.createdAt)} />
      <SellerQuotePair label="报价有效期至" value={quote.expiresAt ? formatFullDateTime(quote.expiresAt) : '--'} />
      <SellerQuotePair label="卖方类型" value={getSellerTypeText(quote, order)} highlight />
      <SellerQuotePair label="卖方报价开仓费率" value={formatPercentFromBp(quote.premiumRate)} />
      <SellerQuotePair label="卖方初始保证金率" value={formatPercentFromBp(quote.marginRate)} />
      {structure === 2 ? <SellerQuotePair label="卖方要求分成比例" value={formatPercentFromBp(quote.profitShareRate || 0)} /> : null}
      {structure === 1 ? <SellerQuotePair label="卖方报价隔夜利率" value={`${formatPercentFromBp(quote.overnightRateBp || 0)}/天`} /> : null}
      <SellerQuotePair label="结算币种" value="USDT" />
      <SellerQuotePair label="已更改" value={`${getQuoteChangedCount(order, quote)} 项`} highlight />
      <SellerQuotePair label="卖方单次最低追加保证金率" value={formatPercentFromBp(quote.sellerAdditionalMarginRate || order.sellerAdditionalMarginRate || 0)} />
      <SellerQuotePair label="卖方追保时限" value={formatHoursFromSeconds(quote.sellerMarginCallDeadline || order.sellerMarginCallDeadline || order.marginCallDeadline || 0)} />
      <SellerQuotePair label="卖方追保触发线" value={formatPercentFromBp(quote.sellerMaintenanceMarginRate || order.sellerMaintenanceMarginRate || 0)} />
      <SellerQuotePair label="卖方强平触发线" value={formatPercentFromBp(quote.sellerLiquidationMarginRate || order.sellerLiquidationMarginRate || 0)} />
      <SellerQuotePair label="卖方可提取线" value={formatPercentFromBp(quote.sellerWithdrawableMarginRate || order.sellerWithdrawableMarginRate || 0)} />
      <SellerQuotePair label="强平规则" value={getLiquidationRuleLabel(order.liquidationRule)} />
      <SellerQuotePair label="连续天数" value={`${Number(order.consecutiveDays || 0)}天`} />
      <SellerQuotePair label="浮动比例" value={`${Number(order.dailyLimitPercent || 0)}%`} />
    </div>
  );
}

function getStatusLabel(status: number) {
  switch (status) {
    case ORDER_STATUS.RFQ_CREATED:
      return 'RFQ_CREATED';
    case ORDER_STATUS.QUOTING:
      return 'QUOTING';
    case ORDER_STATUS.MATCHED:
      return 'MATCHED';
    case ORDER_STATUS.WAITING_INITIAL_FEED:
      return 'WAITING_INITIAL_FEED';
    case ORDER_STATUS.LIVE:
      return 'LIVE';
    case ORDER_STATUS.WAITING_FINAL_FEED:
      return 'WAITING_FINAL_FEED';
    case ORDER_STATUS.PENDING_SETTLEMENT:
      return 'PENDING_SETTLEMENT';
    case ORDER_STATUS.ARBITRATION:
      return 'ARBITRATION';
    case ORDER_STATUS.SETTLED:
      return 'SETTLED';
    case ORDER_STATUS.LIQUIDATED:
      return 'LIQUIDATED';
    case ORDER_STATUS.CANCELLED:
      return 'CANCELLED';
    default:
      return 'UNKNOWN';
  }
}

function hasInitialFeed(status: number) {
  return (
    status === ORDER_STATUS.LIVE ||
    status === ORDER_STATUS.WAITING_FINAL_FEED ||
    status === ORDER_STATUS.PENDING_SETTLEMENT ||
    status === ORDER_STATUS.ARBITRATION ||
    status === ORDER_STATUS.SETTLED ||
    status === ORDER_STATUS.LIQUIDATED
  );
}

function getDirectionLabel(order: any) {
  return Number(order.direction || 0) === 0 ? '看涨 Call' : '看跌 Put';
}

function getExerciseEnableAt(order: any) {
  const matchedAt = Number(order.matchedAt || 0);
  const exerciseDelay = Number(order.exerciseDelay || 0);
  if (!matchedAt) return 0;
  return matchedAt + exerciseDelay * 24 * 60 * 60;
}

function getExerciseReady(order: any, nowTimestamp = Math.floor(Date.now() / 1000)) {
  const enableAt = getExerciseEnableAt(order);
  return Boolean(enableAt && nowTimestamp >= enableAt);
}

function getExerciseCountdownText(order: any, nowTimestamp = Math.floor(Date.now() / 1000)) {
  const exerciseDelay = Number(order.exerciseDelay || 0);
  const enableAt = getExerciseEnableAt(order);
  if (!enableAt) return '--';
  if (nowTimestamp >= enableAt) return `已满足 T+${exerciseDelay}，可申请行权`;
  return `T+${exerciseDelay}，${formatDate(enableAt)} 后可申请行权，剩余 ${formatCountdownToTimestamp(enableAt, nowTimestamp)}`;
}

function isMarginCallActive(order: any, nowTimestamp = Math.floor(Date.now() / 1000)) {
  const deadline = Number(order.marginCallDeadline || 0);
  return deadline > 0 && nowTimestamp <= deadline;
}

function getExerciseText(order: any, nowTimestamp = Math.floor(Date.now() / 1000)) {
  const exerciseDelay = Number(order.exerciseDelay || 0);
  const enableAt = getExerciseEnableAt(order);
  if (!enableAt) return '--';
  if (nowTimestamp >= enableAt) return `已满足 T+${exerciseDelay}，可提前行权`;
  return `T+${exerciseDelay}，${formatDate(enableAt)} 后可提前行权，剩余 ${formatCountdownToTimestamp(enableAt, nowTimestamp)}`;
}

function getEffectiveFeedPrice(order: any) {
  return toNumber(order.lastFeedPrice) || toNumber(order.strikePrice) || toNumber(order.refPrice);
}

function getDisplayedHoldingFees(order: any, side: 'buyer' | 'seller', feeRecords: HoldingFeeRecord[] = []) {
  const ledger = (feeRecords as HoldingFeeRecord[] & { ledger?: OrderFundingLedger }).ledger;
  const snapshot = ledger?.snapshot;
  const currentMatches = snapshot && ['premiumAmount', 'premiumEscrowAmount', 'premiumReleasedAmount'].every(key =>
    order[key] !== undefined && String(order[key]) === snapshot[key]) && Number(snapshot.status) === getStatusValue(order);
  const records: FundingRecord[] = feeRecords.flatMap((record) => {
    if (record.orderId !== Number(order.orderId)) return [];
    const code = `${record.feeName}:${record.feeType}`;
    const category: FundingRecord['category'] | undefined = record.category as FundingRecord['category'] || (/premium_receipt/.test(code) ? 'premium_receipt'
      : /premium_refund|:prr$/.test(code) ? 'premium_refund'
      : /premium_release|premium_prorata|:prp?$/.test(code) ? 'premium_release'
      : /feed/.test(code) ? 'feed'
      : /margin/.test(code) ? 'margin'
      : /creation_fee|quote_service_fee|trading_fee|seller_fee|^sf:|:sfl$/.test(code) ? 'fee' : undefined);
    return category ? [{ category, label: getOrderFeeNameText(record.feeName), amount: toNumber(record.amount),
      payer: record.payer, receiver: record.receiver, beneficiary: record.beneficiary, txHash: record.txHash || '', logIndex: record.logIndex }] : [];
  });
  return calculateHoldingFeeBreakdown({
    side, wallet: String(side === 'buyer' ? order.buyer : order.seller),
    premium: toNumber(order.premiumAmount),
    escrow: order.premiumEscrowAmount === undefined ? undefined : toNumber(order.premiumEscrowAmount),
    released: order.premiumReleasedAmount === undefined ? undefined : toNumber(order.premiumReleasedAmount),
    accountingAvailable: order.premiumEscrowAmount !== undefined && order.premiumReleasedAmount !== undefined,
    records,
    recordsComplete: Boolean(ledger?.complete && currentMatches),
    terminal: Boolean(snapshot && [8, 9, 10].includes(Number(snapshot.status))),
    closed: Boolean(snapshot && [8, 9, 10].includes(Number(snapshot.status)) && !(side === 'seller' && Number(snapshot.sellerType) === 1) &&
      ['buyerCurrentMargin', 'currentMargin', 'premiumEscrowAmount', 'buyerPremiumReserve'].every(key => BigInt(snapshot[key] || 0) === 0n)),
    vault: ledger?.addresses.vault,
  });
}

function calculatePnL(order: any, view: 'buyer' | 'seller', feeRecords: HoldingFeeRecord[] = []) {
  const notional = toNumber(order.notionalUSDT);
  const strikePrice = toNumber(order.strikePrice);
  const lastFeedPrice = getEffectiveFeedPrice(order);

  const { floating } = calculatePositionPnl({
    side: view,
    notionalAmount: notional,
    strikePrice,
    marketPrice: lastFeedPrice,
    direction: Number(order.direction || 0),
    premiumAmount: 0,
  });
  const funds = getDisplayedHoldingFees(order, view, feeRecords);
  const net = calculateHoldingNetPnl(floating, funds);
  return { floating, net, positive: net >= 0, verified: funds.verified };
}

type HoldingSideSnapshot = {
  side: 'buyer' | 'seller';
  riskStatus: HoldingRiskStatus;
  identityLabel: string;
  roleLabel: string;
  notional: ReactNode;
  initialMargin: ReactNode;
  addedMargin: ReactNode;
  withdrawnMargin: ReactNode;
  currentMargin: ReactNode;
  currentMarginRate: ReactNode;
  estimatedMarginRateAfterWithdraw: ReactNode;
  marginCallRate: ReactNode;
  liquidationRate: ReactNode;
  riskStatusText: string;
  countdown: ReactNode;
  requiredToMarginCallLine: ReactNode;
  withdrawableMargin: ReactNode;
  notionalAmount: number;
  initialMarginAmount: number;
  addedMarginAmount: number;
  withdrawnMarginAmount: number;
  currentMarginAmount: number;
  withdrawableMarginAmount: number;
  currentMarginRateBp: number;
  initialMarginRateBp: number;
  marginCallRateBp: number;
  liquidationRateBp: number;
  marginCallAmount: number;
  liquidationAmount: number;
  distanceToLiquidationAmount: number;
  minimumAdditionalMarginAmount: number;
  // Undefined outside live seller holdings; null if the current order/risk data is not verified.
  sellerTopUp?: ReturnType<typeof getSellerMarginTarget> | null;
  deadline: number;
};

type HoldingSnapshot = {
  mySide: HoldingSideSnapshot;
  counterSide: HoldingSideSnapshot;
  status: HoldingRiskStatus;
  statusText: string;
  statusHint: string;
  riskReadError?: string;
  sellerFinalFeedGraceDeadline: number;
  sellerFinalFeedGraceActive: boolean;
  sellerFinalFeedGraceExpired: boolean;
  finalFeedDeadline: number;
  finalFeedTimeoutActive: boolean;
  finalFeedTimeoutExpired: boolean;
  canDynamicFeed: boolean;
  canWithdrawMargin: boolean;
  canAddMargin: boolean;
  buttonStatusSource: 'reader' | 'missing';
  buttonStatusText: string;
  dynamicFeedHighlighted: boolean;
  exerciseInitiator: 'buyer' | 'seller' | null;
  currentFinalFeed?: HoldingFeedRecord;
  contractRows: { label: string; value: ReactNode; highlight?: boolean }[];
  exerciseRows: { label: string; value: ReactNode; highlight?: boolean; tone?: 'default' | 'warning' | 'danger' }[];
  feedRows: { label: string; value: ReactNode; tone?: 'default' | 'warning' | 'danger' }[];
  marginRows: { label: string; value: ReactNode }[];
  feeRows: { label: string; value: ReactNode }[];
  settlementRows: { label: string; value: ReactNode; highlight?: boolean; tone?: 'default' | 'warning' | 'danger' }[];
};

type HoldingFeedRecord = {
  source: 'normal' | 'volume' | 'core';
  requestId: number;
  feedType: number;
  tier: number;
  deadline: number;
  createdAt: number;
  totalFeeders: number;
  submittedCount: number;
  finalPrice: any;
  finalized: boolean;
  requester?: string;
  failureReason?: string;
  txHash?: string;
  failureTxHash?: string;
  status?: number;
  rejectReasonCode?: number;
  feeAmount?: any;
  isTimeoutFinalFeed?: boolean;
  isTradeInitial?: boolean;
  finalizedAt?: number;
};

type HoldingMarginRecord = {
  orderId: number;
  actor: string;
  buyerSide?: boolean;
  oldAmount: any;
  newAmount: any;
  changeType: string;
  timestamp: number;
  txHash?: string;
  currentMarginRateBp?: number;
  riskStatus?: number;
};

type HoldingFeeRecord = {
  orderId: number;
  category?: string;
  beneficiary?: string;
  feeName: string;
  feeType: string;
  amount: any;
  payer: string;
  receiver: string;
  relatedAction: string;
  timestamp?: number;
  txHash?: string;
  logIndex?: number;
};

type SettlementResultRecord = {
  orderId: number;
  buyerPayout: any;
  sellerPayout: any;
  settledAt: number;
  txHash?: string;
  arbitration?: {
    arbitrationId: string;
    initiator: string;
    originalPrice: any;
    arbitrationPrice: any;
    resultChanged: boolean;
    initiatorReward: any;
    timestamp: number;
    txHash?: string;
  };
};

type ArbitrationCaseRecord = {
  orderId: number;
  initiator: string;
  initiatedAt: number;
  txHash?: string;
  reason?: string;
};

type SettlementConfirmationView = {
  buyerConfirmed: boolean;
  sellerConfirmed: boolean;
  buyerConfirmedAt: number;
  sellerConfirmedAt: number;
  bothConfirmed: boolean;
  configured: boolean;
};

const emptySettlementConfirmation: SettlementConfirmationView = {
  buyerConfirmed: false,
  sellerConfirmed: false,
  buyerConfirmedAt: 0,
  sellerConfirmedAt: 0,
  bothConfirmed: false,
  configured: false,
};

function calcWithdrawnMarginFromRecords(marginRecords: HoldingMarginRecord[], side: 'buyer' | 'seller') {
  const withdrawn = marginRecords
    .filter((record) => {
      if (side === 'buyer') return record.changeType === 'buyer_withdraw';
      return record.changeType === 'withdraw';
    })
    .reduce((sum, record) => sum + Math.abs(toNumber(record.oldAmount) - toNumber(record.newAmount)), 0);
  return withdrawn > 0 ? formatMoney(withdrawn) : '$0';
}

function calcEstimatedMarginRateAfterWithdraw(currentMargin: any, withdrawableMargin: any, notional: any) {
  const principal = toNumber(notional);
  if (!principal) return '--';
  const afterWithdraw = Math.max(0, toNumber(currentMargin) - toNumber(withdrawableMargin));
  return `${((afterWithdraw / principal) * 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

function getLatestFeedRecord(feedRecords: HoldingFeedRecord[]) {
  return feedRecords
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}

function getLatestSuccessfulFeedRecord(feedRecords: HoldingFeedRecord[]) {
  return feedRecords
    .filter((record) => record.finalized && !record.failureReason)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}

function getFeedTradingSessionText(record: HoldingFeedRecord) {
  if (record.failureReason === 'non_trading_session') return '否';
  if (record.failureReason) return '未通过';
  if (record.finalized || record.status === 1 || record.status === 5) return '是';
  return '由后端/keeper 判断';
}

function getReaderFeedStatusText(value?: string) {
  if (value === 'finalized') return '已完成';
  if (value === 'pending') return '喂价中';
  if (value === 'expired') return '已过期';
  if (value === 'no_feed_request') return '暂无喂价请求';
  if (value === 'missing_feed_protocol') return '未配置喂价协议';
  if (value === 'non_trading_session') return '非交易时段失败';
  if (value === 'vbf_pending') return '跟量成交待验证';
  if (value === 'vbf_approved') return '跟量成交已通过';
  if (value === 'vbf_rejected') return '跟量成交已拒绝';
  if (value === 'vbf_modified') return '跟量成交已修正';
  if (value === 'vbf_expired') return '跟量成交已过期';
  if (value === 'vbf_finalized') return '跟量成交已完成';
  if (value === 'vbf_unknown') return '跟量成交未知状态';
  return value || '--';
}

function calcAddedMargin(current: any, initial: any) {
  return Math.max(0, toNumber(current) - toNumber(initial));
}

function calcRequiredToLine(order: any, current: any, rateBp: any) {
  const target = (toNumber(order.notionalUSDT) * Number(rateBp || 0)) / 10000;
  const required = Math.max(0, target - toNumber(current));
  return required > 0 ? formatMoney(required) : '$0';
}

function calcWithdrawable(order: any, current: any, floorRateBp: any, initial: any) {
  const rateFloor = Number(floorRateBp || 0) > 0 ? (toNumber(order.notionalUSDT) * Number(floorRateBp || 0)) / 10000 : toNumber(initial);
  const floor = Math.max(toNumber(initial), rateFloor);
  const amount = Math.max(0, toNumber(current) - floor);
  return amount > 0 ? formatMoney(amount) : '$0';
}

function getMarginChangeTypeText(changeType: string) {
  switch (changeType) {
    case 'add':
      return '卖方追加保证金';
    case 'withdraw':
      return '卖方提取保证金';
    case 'buyer_add':
      return '买方追加保证金';
    case 'buyer_withdraw':
      return '买方提取保证金';
    case 's':
      return '卖方结算扣减/返还';
    case 'bs':
      return '买方结算扣减/返还';
    case 'd':
      return '卖方违约结算';
    case 'bd':
      return '买方违约结算返还';
    case 'liq':
      return '卖方强平赔付';
    case 'bliq':
      return '买方强平返还';
    case 'pen':
      return '初始喂价超时罚扣';
    case 'binit':
      return '买方初始喂价超时退回';
    case 'fto':
      return '终轮喂价超时退回';
    case 'bfto':
      return '买方终轮喂价超时退回';
    case 'mliq':
      return '追保超时强平赔付';
    case 'bm':
      return '买方追保强平返还';
    default:
      return changeType || '保证金变更';
  }
}

function isBuyerMarginChange(changeType: string) {
  return ['buyer_add', 'buyer_withdraw', 'bs', 'bd', 'bliq', 'binit', 'bfto', 'bm'].includes(changeType);
}

function calcMarginRecordRateBp(newAmount: any, notional: any) {
  const principal = toNumber(notional);
  if (!principal) return undefined;
  return Math.round((toNumber(newAmount) / principal) * 10000);
}

function getMarginRecordRiskStatusText(value?: number) {
  if (value === undefined) return '看上方当前状态';
  if (value === 1) return '追保中';
  if (value === 2) return '已追加，待动态喂价确认';
  if (value === 3) return '追保超时';
  if (value === 4) return '触发强平线';
  if (value === 5) return '锁定/非持仓';
  return '正常';
}

function formatMarginRecordRate(value?: number) {
  if (value === undefined || Number.isNaN(value)) return '待增强事件';
  return `${(value / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

function getMarginRecordOperationType(record: HoldingMarginRecord) {
  if ((record.changeType === 'add' || record.changeType === 'buyer_add') && record.riskStatus === 2) {
    return '追保追加';
  }
  return getMarginChangeTypeText(record.changeType);
}

function getMarginRecordSideText(record: HoldingMarginRecord) {
  if (record.buyerSide === true) return '买方';
  if (record.buyerSide === false) return '卖方';
  return '保证金';
}

function buildMarginRecordRows(marginRecords: HoldingMarginRecord[]) {
  if (!marginRecords.length) {
    return [
      { label: '保证金流水', value: '等待后端/indexer 同步历史记录' },
      { label: '记录来源', value: '当前保证金与风险状态直接读取合约；历史操作流水由后端/indexer 持久化后展示，浏览器不再扫描链上事件。' },
    ];
  }

  return marginRecords
    .slice()
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 5)
    .map((record) => {
      const delta = Math.abs(toNumber(record.newAmount) - toNumber(record.oldAmount));
      return {
        label: getMarginChangeTypeText(record.changeType),
        value: feedDetailStack([
          { label: '时间', value: formatDate(record.timestamp) },
          { label: '操作类型', value: getMarginRecordOperationType(record) },
          { label: '保证金方', value: getMarginRecordSideText(record) },
          { label: '金额', value: formatMoney(delta) },
          { label: '操作人地址', value: formatShortAddress(record.actor) },
          { label: '交易哈希', value: record.txHash ? formatShortAddress(record.txHash) : '待事件索引' },
          { label: '操作后当前保证金', value: formatMoney(record.newAmount) },
          { label: '操作后保证金率', value: formatMarginRecordRate(record.currentMarginRateBp) },
          { label: '操作后状态', value: getMarginRecordRiskStatusText(record.riskStatus) },
        ]),
      };
    });
}

function getRiskAdjustedMarginAmount(order: any, side: 'buyer' | 'seller') {
  const current = toNumber(side === 'buyer' ? order.buyerCurrentMargin : order.currentMargin);
  const strike = toNumber(order.strikePrice);
  const adjustedStrike = order.dividendAdjustment ? Math.max(0, strike - toNumber(order.dividendAmount)) : strike;
  const { floating } = calculatePositionPnl({
    side, notionalAmount: toNumber(order.notionalUSDT), strikePrice: adjustedStrike,
    marketPrice: toNumber(order.lastFeedPrice), direction: Number(order.direction || 0), premiumAmount: 0,
  });
  return Math.max(0, current + floating);
}

function getHoldingRiskStatus(order: any, status: number, side: 'buyer' | 'seller', read?: HoldingRiskRead): HoldingRiskStatus {
  return resolveHoldingRiskSides({ ...order, status }, read)[side];
}

function normalizeFeedRecord(request: any): HoldingFeedRecord {
  return {
    source: 'normal',
    requestId: Number(request?.requestId || 0),
    feedType: Number(request?.feedType || 0),
    tier: Number(request?.tier || 0),
    deadline: Number(request?.deadline || 0),
    createdAt: Number(request?.createdAt || 0),
    totalFeeders: Number(request?.totalFeeders || 0),
    submittedCount: Number(request?.submittedCount || 0),
    finalPrice: request?.finalPrice || 0,
    finalized: Boolean(request?.finalized),
    requester: String(request?.requester || ''),
    failureReason: String(request?.failureReason || ''),
    txHash: request?.txHash ? String(request.txHash) : '',
    failureTxHash: request?.failureTxHash ? String(request.failureTxHash) : '',
  };
}

function getVolumeRejectReasonText(reason: number) {
  if (reason === 0) return '未满足 T+X 行权条件';
  if (reason === 1) return '无成交量';
  if (reason === 2) return '当前标的不在交易时间';
  if (reason === 3) return '无法获取价格';
  if (reason === 4) return '价格不合理';
  return '其他原因';
}

function normalizeVolumeFeedRecord(request: any): HoldingFeedRecord {
  const status = Number(request?.status || 0);
  const rejectReasonCode = Number(request?.rejectReason || 0);
  const rejectDescription = String(request?.rejectDescription || '');
  const isFailed = status === 2;
  const isFinalized = status === 1 || status === 3 || status === 5;

  return {
    source: 'volume',
    requestId: Number(request?.requestId || 0),
    feedType: Number(request?.feedType || 0),
    tier: 0,
    deadline: Number(request?.deadline || 0),
    createdAt: Number(request?.submittedAt || 0),
    totalFeeders: 1,
    submittedCount: Boolean(request?.isVerified) ? 1 : 0,
    finalPrice: request?.finalPrice || 0,
    finalized: isFinalized,
    requester: String(request?.seller || ''),
    failureReason: isFailed ? rejectDescription || getVolumeRejectReasonText(rejectReasonCode) : '',
    txHash: request?.txHash ? String(request.txHash) : '',
    failureTxHash: request?.failureTxHash ? String(request.failureTxHash) : '',
    status,
    rejectReasonCode,
  };
}

function getFeedTypeText(feed: any) {
  if (typeof feed === 'object' && feed?.isTradeInitial) return '初始喂价（成交）';
  if (typeof feed === 'object' && feed?.isTimeoutFinalFeed) return '超时喂价';
  const value = Number(typeof feed === 'object' ? feed?.feedType || 0 : feed || 0);
  if (value === FEED_TYPE.DYNAMIC) return '动态喂价';
  if (value === FEED_TYPE.FINAL) return '行权/终轮喂价';
  if (value === FEED_TYPE.ARBITRATION) return '仲裁喂价';
  return '初始喂价';
}

function getFeedPurposeText(feed: any) {
  if (typeof feed === 'object' && feed?.isTimeoutFinalFeed) return '超时行权结算';
  const value = Number(typeof feed === 'object' ? feed?.feedType || 0 : feed || 0);
  if (value === FEED_TYPE.DYNAMIC) return '风险计算';
  if (value === FEED_TYPE.FINAL) return '行权结算';
  if (value === FEED_TYPE.ARBITRATION) return '仲裁校验';
  return '订单成交';
}

function getFeedStatusText(record: HoldingFeedRecord, nowTimestamp = Math.floor(Date.now() / 1000)) {
  if (record.source === 'volume' && record.status === 1) return '跟量喂价已通过';
  if (record.source === 'volume' && record.status === 3) return '跟量喂价已修正';
  if (record.source === 'volume' && record.status === 4) return '跟量喂价已过期';
  if (record.source === 'volume' && record.status === 5) return '跟量喂价已完成';
  if (record.failureReason === 'seller_margin_insufficient') return '喂价失败：卖方保证金不足';
  if (record.failureReason === 'non_trading_session') return '拒绝喂价：非交易时段';
  if (record.failureReason === 'invalid_price') return '拒绝喂价：价格无效';
  if (record.failureReason === 'insufficient_valid_feeds') return '拒绝喂价：节点不足';
  if (record.failureReason) return `喂价失败：${record.failureReason}`;
  if (record.finalized) return '喂价成功';
  if (record.deadline > 0 && nowTimestamp > record.deadline) return '喂价超时/待处理';
  return '喂价中';
}

type InitialFeedLifecycle = {
  state: 'none' | 'waiting' | 'expired' | 'failed' | 'completed';
  record?: HoldingFeedRecord;
};

function getInitialFeedLifecycle(feedRecords: HoldingFeedRecord[], nowTimestamp: number): InitialFeedLifecycle {
  const record = feedRecords
    .filter((item) => item.feedType === FEED_TYPE.INITIAL)
    .slice()
    .sort((a, b) => (b.createdAt - a.createdAt) || (b.requestId - a.requestId))[0];

  if (!record) return { state: 'none' };

  const finalPrice = toNumber(record.finalPrice);
  const volumeCompleted = record.source === 'volume' && [1, 3, 5].includes(Number(record.status));
  const volumeFailed = record.source === 'volume' && Number(record.status) === 2;
  const volumeExpired = record.source === 'volume' && Number(record.status) === 4;

  if ((record.finalized || volumeCompleted) && finalPrice > 0) {
    return { state: 'completed', record };
  }
  if (record.failureReason || volumeFailed || (record.finalized && finalPrice <= 0)) {
    return { state: 'failed', record };
  }
  if (volumeExpired || (record.deadline > 0 && nowTimestamp > record.deadline)) {
    return { state: 'expired', record };
  }
  return { state: 'waiting', record };
}

function getFeedStateEffectText(record: HoldingFeedRecord) {
  if (!record.failureReason) {
    if (record.feedType === FEED_TYPE.FINAL && record.finalized) return '已进入待结算流程';
    if (record.feedType === FEED_TYPE.DYNAMIC && record.finalized) return '已按本次有效喂价更新风险状态';
    return record.finalized ? '已按本次有效喂价更新订单状态' : '等待喂价结果';
  }

  if (record.feedType === FEED_TYPE.DYNAMIC) {
    return '动态喂价失败，价格/保证金/风险状态保持喂价前结果';
  }
  if (record.feedType === FEED_TYPE.FINAL && record.isTimeoutFinalFeed) {
    return '超时喂价失败，未进入待结算，超时喂价权按后端规则保持';
  }
  if (record.feedType === FEED_TYPE.FINAL) {
    return '行权喂价失败，未进入待结算，行权状态按后端规则保持';
  }
  return '喂价失败，订单状态保持喂价前结果';
}

function feedDetailStack(rows: { label: string; value: ReactNode }[]) {
  return (
    <div className="space-y-1 text-right">
      {rows.map((row) => (
        <div key={row.label} className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
          <span className="text-muted-foreground">{row.label}</span>
          <span className="text-foreground">{row.value}</span>
        </div>
      ))}
    </div>
  );
}

function needsActiveHoldingReads(status: number) {
  return (
    status === ORDER_STATUS.LIVE ||
    status === ORDER_STATUS.WAITING_FINAL_FEED ||
    status === ORDER_STATUS.PENDING_SETTLEMENT ||
    status === ORDER_STATUS.ARBITRATION
  );
}

function SubmittedQuoteChangeRow({
  label,
  original,
  changed,
  modified = false,
}: {
  label: string;
  original: ReactNode;
  changed: ReactNode;
  modified?: boolean;
}) {
  return (
    <div className="grid grid-cols-[1fr_0.8fr_0.9fr_0.55fr] items-center border-b border-border/45 px-3 py-1.5 text-[11px] last:border-b-0 sm:text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-foreground">{original || '--'}</span>
      <span className="text-foreground">{changed || '--'}</span>
      <span className="text-foreground">{modified ? '已修改' : '未修改'}</span>
    </div>
  );
}

function getFeedRequesterText(record: HoldingFeedRecord) {
  if (record.requester && !isSameAddress(record.requester, ZERO_ADDRESS)) return formatShortAddress(record.requester);
  return '待事件索引';
}

function getFeedRejectReasonText(record: HoldingFeedRecord) {
  if (record.failureReason === 'seller_margin_insufficient') return '卖方保证金不足';
  if (record.failureReason === 'non_trading_session') return '当前标的不在交易时间';
  if (record.failureReason === 'invalid_price') return '价格无效';
  if (record.failureReason === 'insufficient_valid_feeds') return '有效节点不足';
  if (record.source === 'volume' && record.status === 2 && record.rejectReasonCode !== undefined) {
    return record.failureReason || getVolumeRejectReasonText(record.rejectReasonCode);
  }
  return record.failureReason || '--';
}

function getFeedTxHashText(record: HoldingFeedRecord) {
  const txHash = record.failureReason ? record.failureTxHash || record.txHash : record.txHash;
  return txHash ? formatShortAddress(txHash) : '待 indexer 归集';
}

function getFeedFeeTxHashText(record: HoldingFeedRecord) {
  return record.txHash ? formatShortAddress(record.txHash) : '待 indexer 归集';
}

function getFeedSourceText(record: HoldingFeedRecord) {
  return record.source === 'volume' ? 'VolumeBasedFeed' : 'FeedProtocol';
}

function getFeedNodeText(record: HoldingFeedRecord) {
  if (record.source === 'volume') {
    if (record.status === 0) return '待喂价员验证';
    if (record.status === 1) return '已通过';
    if (record.status === 2) return '已拒绝';
    if (record.status === 3) return '已修正';
    if (record.status === 4) return '已过期';
    if (record.status === 5) return '已完成';
    return '--';
  }
  return `${record.submittedCount}/${record.totalFeeders || '--'}`;
}

function getFeedFeeTypeText(record: HoldingFeedRecord) {
  if (record.isTimeoutFinalFeed) return '超时喂价费';
  return record.source === 'volume' ? '跟量成交验证费' : '喂价费';
}

function getFeedFeeAmountText(record: HoldingFeedRecord) {
  return record.feeAmount !== undefined ? formatMoney(record.feeAmount) : '实际扣费待流水核验';
}

function getFeedFeeStatusText(record: HoldingFeedRecord) {
  return record.feeAmount !== undefined ? `请求记录金额：${getFeedFeeAmountText(record)}（付款分摊待核验）` : '实际扣费待流水核验';
}

function getFeedFeeRecipientText(record: HoldingFeedRecord) {
  return record.source === 'volume' ? 'VolumeBasedFeed / 喂价员' : 'FeedProtocol / 喂价节点';
}

function getOrderFeeNameText(value: string) {
  if (value === 'creation_fee') return '挂单费';
  if (value === 'quote_service_fee') return '报价服务费';
  if (value === 'trading_fee') return '交易手续费';
  if (value === 'premium' || value === 'p') return '持仓/期权费';
  if (value === 'premium_release' || value === 'premium_prorata' || value === 'premium_refund' || value === 'pr' || value === 'prp' || value === 'prr') return '期权费释放/退回';
  if (value === 'seller_fee' || value === 'seller_fee_layer' || value === 'sf' || value === 'sfl') return '隔夜/分润费用';
  if (value === 'settle' || value === 'st') return '结算费用';
  if (value === 'seller_default' || value === 'sd') return '卖方违约处理';
  return value || '订单费用';
}

function getOrderFeeTypeText(value: string) {
  if (value === 'premium' || value === 'p') return '订单成交锁定';
  if (value === 'release' || value === 'r') return '结算释放';
  if (value === 'refund' || value === 'rf') return '结算退回';
  if (value === 'charge' || value === 'c') return '结算扣收';
  return value || '--';
}

function getOrderFeeActionText(value: string) {
  if (value === 'settle' || value === 'st') return '订单结算';
  if (value === 'seller_default' || value === 'sd') return '卖方违约结算';
  if (value === 'premium_release' || value === 'pr') return '期权费释放';
  if (value === 'premium_prorata' || value === 'prp') return '期权费按比例释放';
  if (value === 'premium_refund' || value === 'prr') return '期权费退回';
  return value || '--';
}

function buildFeeDetailStack(rows: {
  name: string;
  type: string;
  amount: ReactNode;
  payer: ReactNode;
  recipient: ReactNode;
  occurredAt: ReactNode;
  action: ReactNode;
  txHash?: ReactNode;
}) {
  return feedDetailStack([
    { label: '费用名称', value: rows.name },
    { label: '费用类型', value: rows.type },
    { label: '费用金额', value: rows.amount },
    { label: '支付方', value: rows.payer },
    { label: '收取方', value: rows.recipient },
    { label: '发生时间', value: rows.occurredAt },
    { label: '关联操作', value: rows.action },
    { label: '交易哈希', value: rows.txHash || '需后端/indexer归集' },
  ]);
}

function markTimeoutFinalFeedRecords(records: HoldingFeedRecord[]) {
  const marginFailureRecords = records.filter(
    (record) => record.feedType === FEED_TYPE.FINAL && record.failureReason === 'seller_margin_insufficient'
  );
  if (!marginFailureRecords.length) return records;

  return records.map((record) => {
    if (record.feedType !== FEED_TYPE.FINAL || record.failureReason || !record.requester) return record;
    const requester = record.requester.toLowerCase();
    const matchedFailure = marginFailureRecords.some((failure) => (
      failure.requester &&
      failure.requester.toLowerCase() !== requester &&
      record.createdAt > 0 &&
      failure.createdAt > 0 &&
      record.createdAt >= failure.createdAt + 3600
    ));
    return matchedFailure ? { ...record, isTimeoutFinalFeed: true } : record;
  });
}

function buildFeedRows(feedRecords: HoldingFeedRecord[]): { label: string; value: ReactNode; highlight?: boolean; tone?: 'default' | 'warning' | 'danger' }[] {
  if (!feedRecords.length) {
    return [
      { label: '最新有效喂价', value: '暂无链上 Feed 请求记录' },
      { label: '记录来源', value: '等待 FeedProtocol 产生请求后展示 requestId、类型、用途、状态、节点结果和费用。', tone: 'warning' as const },
    ];
  }

  const rows = feedRecords
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 5)
    .map((record) => {
      const statusText = getFeedStatusText(record);
      const priceText = record.finalized && toNumber(record.finalPrice) > 0 ? formatMoney(record.finalPrice) : '--';
      const nodeText = getFeedNodeText(record);
      return {
        label: `${getFeedSourceText(record)} #${record.requestId} ${getFeedTypeText(record)}`,
        value: feedDetailStack([
          { label: '时间', value: formatDate(record.createdAt) },
          { label: '用途', value: getFeedPurposeText(record) },
          { label: '来源', value: getFeedSourceText(record) },
          { label: '发起方', value: getFeedRequesterText(record) },
          { label: '喂价值', value: priceText },
          { label: '状态', value: statusText },
          { label: '状态影响', value: getFeedStateEffectText(record) },
          { label: '交易时段', value: getFeedTradingSessionText(record) },
          { label: '费用状态', value: getFeedFeeStatusText(record) },
          { label: '节点结果', value: nodeText },
          { label: '失败原因', value: getFeedRejectReasonText(record) },
          { label: '交易哈希', value: getFeedTxHashText(record) },
        ]),
        highlight: record.finalized && !record.failureReason,
        tone: record.failureReason ? 'danger' as const : record.finalized ? 'default' as const : 'warning' as const,
      };
    });

  return [
    ...rows,
    { label: '说明', value: '卖方期末喂价保证金不足、非交易时段拒绝等失败请求会保留记录；交易哈希和节点明细需后端/indexer 从事件归集。', tone: 'warning' as const },
  ];
}

function buildFeeRows(order: any, feedRecords: HoldingFeedRecord[], _riskSnapshot?: HoldingRiskSnapshot, feeRecords: HoldingFeeRecord[] = [], side: 'buyer' | 'seller' = 'buyer') {
  const funds = getDisplayedHoldingFees(order, side, feeRecords);
  const wallet = String(side === 'buyer' ? order.buyer : order.seller);
  return [
    { label: side === 'buyer' ? '支付期权费' : '收取期权费',
      value: `${funds.premiumStatus}；约定 ${funds.premium} USDT；已锁定 ${funds.premiumLocked} USDT；已释放 ${funds.premiumReleased} USDT` },
    ...feeRecords.filter(record => record.orderId === Number(order.orderId)
      && (isSameAddress(record.payer, wallet) || isSameAddress(record.receiver, wallet)) && record.txHash)
      .map(record => ({
        label: `${getOrderFeeNameText(record.feeName)} · ${getOrderFeeTypeText(record.feeType)}`,
        value: buildFeeDetailStack({
          name: getOrderFeeNameText(record.feeName), type: getOrderFeeTypeText(record.feeType),
          amount: formatMoney(record.amount), payer: formatShortAddress(record.payer),
          recipient: formatShortAddress(record.receiver), occurredAt: record.timestamp ? formatDate(record.timestamp) : '见交易时间',
          action: getOrderFeeActionText(record.relatedAction), txHash: record.txHash,
        }),
      })),
    ...feedRecords.filter(record => record.requester && isSameAddress(record.requester, wallet)).map(record => ({
      label: `${getFeedTypeText(record)}服务费（单独计算）`,
      value: buildFeeDetailStack({
        name: getFeedTypeText(record), type: getFeedFeeTypeText(record), amount: '实际扣费待流水核验',
        payer: getFeedRequesterText(record), recipient: getFeedFeeRecipientText(record),
        occurredAt: formatDate(record.createdAt), action: getFeedStatusText(record), txHash: getFeedFeeTxHashText(record),
      }),
    })),
    { label: '资金记录完整性', value: '历史手续费和钱包到账流水未完整接入；不按订单状态推断到账，不用固定费用替代实际扣款。保证金不是费用。' },
  ];
}

function calculateSettlementPreview(order: any) {
  const notional = toNumber(order.notionalUSDT);
  const strikePrice = toNumber(order.strikePrice);
  const finalPrice = getEffectiveFeedPrice(order);
  const sellerMargin = toNumber(order.currentMargin);
  const buyerMargin = toNumber(order.buyerCurrentMargin);
  const premium = toNumber(order.premiumEscrowAmount || order.premiumAmount);

  if (!notional || !strikePrice || !finalPrice) {
    return null;
  }

  const direction = Number(order.direction || 0);
  const buyerProfit = direction === 0
    ? Math.max(0, ((finalPrice - strikePrice) / strikePrice) * notional)
    : Math.max(0, ((strikePrice - finalPrice) / strikePrice) * notional);
  const sellerProfit = direction === 0
    ? Math.max(0, ((strikePrice - finalPrice) / strikePrice) * notional)
    : Math.max(0, ((finalPrice - strikePrice) / strikePrice) * notional);
  const sellerPays = Math.min(buyerProfit, sellerMargin);
  const buyerPays = Math.min(sellerProfit, buyerMargin);
  const buyerReceivable = buyerProfit > 0 ? sellerPays + buyerMargin : Math.max(0, buyerMargin - buyerPays);
  const sellerReceivable = sellerProfit > 0 ? sellerMargin + buyerPays : Math.max(0, sellerMargin - sellerPays);
  const sellerShortfall = Math.max(0, buyerProfit - sellerMargin);

  return {
    finalPrice,
    buyerProfit,
    sellerProfit,
    floatingPnl: buyerProfit - sellerProfit,
    netPnl: buyerProfit - sellerProfit - premium,
    buyerReceivable,
    sellerReceivable,
    sellerPays,
    sellerShortfall,
    buyerMargin,
    sellerMargin,
    partialDefault: sellerShortfall > 0 && sellerMargin > 0,
    fullDefault: buyerProfit > 0 && sellerMargin <= 0,
  };
}

function buildSettlementRows(order: any, status: number) {
  if (status !== ORDER_STATUS.PENDING_SETTLEMENT) {
    return [
      { label: '待结算状态', value: status === ORDER_STATUS.WAITING_FINAL_FEED ? '等待行权喂价完成' : '尚未进入待结算' },
    ];
  }

  const preview = calculateSettlementPreview(order);
  if (!preview) {
    return [
      { label: '待结算状态', value: '已进入待结算' },
      { label: '结算预估', value: '缺少成交价、最终行权价或名义本金，等待后端/indexer 归集。', tone: 'warning' as const },
    ];
  }

  return [
    { label: '标的成交价格', value: formatFeedPrice(order.strikePrice, order) },
    { label: '最终行权价格', value: formatMoney(preview.finalPrice), highlight: true },
    { label: '浮动盈亏', value: `${preview.floatingPnl >= 0 ? '+' : '-'}${formatMoney(Math.abs(preview.floatingPnl))}`, highlight: true },
    { label: '净盈亏', value: `${preview.netPnl >= 0 ? '+' : '-'}${formatMoney(Math.abs(preview.netPnl))}` },
    { label: '买方应收', value: formatMoney(preview.buyerReceivable), highlight: preview.buyerReceivable > 0 },
    { label: '卖方应收', value: formatMoney(preview.sellerReceivable), highlight: preview.sellerReceivable > 0 },
    { label: '卖方应赔', value: formatMoney(preview.sellerPays), tone: preview.sellerShortfall > 0 ? 'danger' as const : 'default' as const },
    { label: '买方保证金余额', value: formatMoney(preview.buyerMargin) },
    { label: '卖方保证金余额', value: formatMoney(preview.sellerMargin) },
    { label: '是否正常结算', value: preview.sellerShortfall > 0 || preview.fullDefault ? '否' : '是' },
    { label: '是否部分违约', value: preview.partialDefault ? '是' : '否', tone: preview.partialDefault ? 'warning' as const : 'default' as const },
    { label: '是否完全违约', value: preview.fullDefault ? '是' : '否', tone: preview.fullDefault ? 'danger' as const : 'default' as const },
    { label: '结算说明', value: '当前为页面预估，最终买方应收、卖方应收和费用释放以链上 settle 执行结果及后端/indexer 归集为准。', tone: 'warning' as const },
  ];
}

function getRiskStatusText(status: HoldingRiskStatus) {
  switch (status) {
    case 'margin_call':
      return '追保中';
    case 'pending_feed_confirm':
      return '达到追保线，待动态喂价确认';
    case 'unknown':
      return '风险状态待核实';
    case 'margin_call_timeout':
      return '追保超时';
    case 'liquidation':
      return '触发强平线';
    case 'locked':
      return '不可操作';
    default:
      return '正常';
  }
}

function buildHoldingSideSnapshot(
  order: any,
  side: 'buyer' | 'seller',
  identityLabel: string,
  riskStatus: HoldingRiskStatus,
  riskSnapshot?: HoldingRiskSnapshot,
  marginRecords: HoldingMarginRecord[] = []
): HoldingSideSnapshot {
  const initialMargin = riskSnapshot?.initialMargin ?? (side === 'buyer' ? order.buyerInitialMargin : order.initialMargin);
  const currentMargin = riskSnapshot?.currentMargin ?? (side === 'buyer' ? order.buyerCurrentMargin : order.currentMargin);
  const marginCallRate = riskSnapshot?.marginCallRateBp ?? (side === 'buyer' ? order.buyerMaintenanceMarginRate : order.sellerMaintenanceMarginRate || order.minMarginRate);
  const liquidationRate = riskSnapshot?.liquidationRateBp ?? (side === 'buyer' ? order.buyerLiquidationMarginRate : order.sellerLiquidationMarginRate);
  const withdrawRate = side === 'buyer' ? order.buyerWithdrawableMarginRate : order.sellerWithdrawableMarginRate;
  const orderMarginCallSide = Number(order.marginCallSide || 0);
  const orderDeadlineApplies = side === 'buyer'
    ? orderMarginCallSide === 2
    : orderMarginCallSide === 1 || (orderMarginCallSide === 0 && Number(order.marginCallDeadline || 0) > 0);
  const deadline = Number(riskSnapshot?.marginCallDeadline ?? (orderDeadlineApplies ? order.marginCallDeadline : 0) ?? 0);
  const withdrawableAmount = riskStatus === 'normal'
    ? (riskSnapshot?.withdrawableMargin ?? toNumber(calcWithdrawable(order, currentMargin, withdrawRate, initialMargin).replace('$', '').replace(/,/g, '')))
    : 0;
  const initialMarginAmount = toNumber(initialMargin);
  const currentMarginAmount = toNumber(currentMargin);
  const addedMarginAmount = toNumber(riskSnapshot?.addedMargin ?? calcAddedMargin(currentMargin, initialMargin));
  const withdrawnMarginAmount = marginRecords
    .filter((record) => getMarginRecordSideText(record) === (side === 'buyer' ? '买方' : '卖方') && getMarginRecordOperationType(record) === '提取保证金')
    .reduce((sum, record) => sum + Math.max(0, toNumber(record.oldAmount) - toNumber(record.newAmount)), 0);
  const marginRiskMetrics = calculateMarginRiskMetrics({
    notionalAmount: toNumber(order.notionalUSDT),
    currentMarginAmount,
    initialMarginAmount,
    currentMarginRateBp: riskSnapshot ? normalizeBasisPoints(riskSnapshot.currentMarginRateBp)
      : toNumber(order.notionalUSDT) > 0 ? getRiskAdjustedMarginAmount(order, side) * 10000 / toNumber(order.notionalUSDT) : 0,
    marginCallRateBp: normalizeBasisPoints(marginCallRate),
    liquidationRateBp: normalizeBasisPoints(liquidationRate),
  });
  let sellerTopUp: HoldingSideSnapshot['sellerTopUp'];
  if (side === 'seller' && getStatusValue(order) === ORDER_STATUS.LIVE) {
    sellerTopUp = null;
    if (riskSnapshot && riskStatus !== 'unknown') {
      try { sellerTopUp = getSellerMarginTarget(order); }
      catch { /* Incomplete order data is not a verified minimum. */ }
    }
  }

  return {
    side,
    riskStatus,
    identityLabel,
    roleLabel: side === 'buyer' ? '买方' : '卖方',
    notional: formatMoney(order.notionalUSDT),
    initialMargin: formatMoney(initialMargin),
    addedMargin: formatMoney(riskSnapshot?.addedMargin ?? calcAddedMargin(currentMargin, initialMargin)),
    withdrawnMargin: calcWithdrawnMarginFromRecords(marginRecords, side),
    currentMargin: formatMoney(currentMargin),
    currentMarginRate: formatPercentFromBp(marginRiskMetrics.currentMarginRateBp),
    estimatedMarginRateAfterWithdraw: withdrawableAmount ? calcEstimatedMarginRateAfterWithdraw(currentMargin, withdrawableAmount, order.notionalUSDT) : '--',
    marginCallRate: formatPercentFromBp(marginRiskMetrics.marginCallRateBp),
    liquidationRate: formatPercentFromBp(marginRiskMetrics.liquidationRateBp),
    riskStatusText: getRiskStatusText(riskStatus),
    countdown: deadline > 0 ? formatCountdownToTimestamp(deadline, Math.floor(Date.now() / 1000)) : '--',
    requiredToMarginCallLine:
      riskStatus === 'margin_call' || riskStatus === 'margin_call_timeout'
        ? (riskSnapshot && riskStatus !== 'margin_call_timeout' ? formatUsdtAmount(toNumber(riskSnapshot.requiredToMarginCallLine)) : calcRequiredToLine(order, getRiskAdjustedMarginAmount(order, side), marginCallRate))
        : riskStatus === 'pending_feed_confirm' ? '待动态喂价确认' : '--',
    withdrawableMargin: riskStatus === 'normal' ? formatMoney(withdrawableAmount) : '$0',
    notionalAmount: marginRiskMetrics.notionalAmount,
    initialMarginAmount,
    addedMarginAmount,
    withdrawnMarginAmount,
    currentMarginAmount,
    withdrawableMarginAmount: toNumber(withdrawableAmount),
    currentMarginRateBp: marginRiskMetrics.currentMarginRateBp,
    initialMarginRateBp: marginRiskMetrics.initialMarginRateBp,
    marginCallRateBp: marginRiskMetrics.marginCallRateBp,
    liquidationRateBp: marginRiskMetrics.liquidationRateBp,
    marginCallAmount: marginRiskMetrics.marginCallAmount,
    liquidationAmount: marginRiskMetrics.liquidationAmount,
    distanceToLiquidationAmount: marginRiskMetrics.distanceToLiquidationAmount,
    minimumAdditionalMarginAmount: toNumber(order.notionalUSDT) * Number(side === 'buyer' ? order.buyerAdditionalMarginRate || 0 : order.sellerAdditionalMarginRate || 0) / 10000,
    sellerTopUp,
    deadline,
  };
}

function buildHoldingSnapshot(
  order: any,
  account: string | null | undefined,
  status: number,
  pnl: { floating: number; net: number; positive: boolean; verified: boolean },
  feedRecords: HoldingFeedRecord[] = [],
  marginRecords: HoldingMarginRecord[] = [],
  feeRecords: HoldingFeeRecord[] = [],
  riskSnapshots?: HoldingRiskRead,
  sellerFinalFeedGraceDeadline = 0,
  closingFeedDeadlineSeconds = DEFAULT_CLOSING_FEED_DEADLINE_SECONDS,
  currentTime = Math.floor(Date.now() / 1000)
): HoldingSnapshot {
  const viewerSide = getOrderSide(order, account);
  riskSnapshots = selectCurrentRiskRead(order, riskSnapshots);
  const viewerRiskSnapshot = viewerSide === 'buyer' ? riskSnapshots?.buyer : riskSnapshots?.seller;
  const myRisk = getHoldingRiskStatus(order, status, viewerSide, riskSnapshots);
  const counterSide = viewerSide === 'buyer' ? 'seller' : 'buyer';
  const counterRiskSnapshot = counterSide === 'buyer' ? riskSnapshots?.buyer : riskSnapshots?.seller;
  const counterRisk = getHoldingRiskStatus(order, status, counterSide, riskSnapshots);
  const riskStatusText = getRiskStatusText(myRisk);
  const isLocked = myRisk === 'locked';
  const finalGraceActive = sellerFinalFeedGraceDeadline > 0 && currentTime <= sellerFinalFeedGraceDeadline && status === ORDER_STATUS.LIVE;
  const finalGraceExpired = sellerFinalFeedGraceDeadline > 0 && currentTime > sellerFinalFeedGraceDeadline && status === ORDER_STATUS.LIVE;
  const finalFeedRequestedAt = Number(order.finalFeedRequestedAt || 0);
  const finalFeedDeadline = exerciseFeedDeadline(finalFeedRequestedAt, closingFeedDeadlineSeconds);
  const currentFinalFeed = currentExerciseFeed(feedRecords, finalFeedRequestedAt);
  const mayAwaitSeller = status === ORDER_STATUS.WAITING_FINAL_FEED && finalFeedDeadline > 0 && !currentFinalFeed;
  const finalFeedTimeoutActive = mayAwaitSeller && currentTime < finalFeedDeadline;
  const finalFeedTimeoutExpired = mayAwaitSeller && currentTime >= finalFeedDeadline;
  const autoPendingSettlementAt = finalFeedRequestedAt > 0 ? finalFeedRequestedAt + AUTO_PENDING_SETTLEMENT_SECONDS : 0;
  const autoPendingSettlementDue = status === ORDER_STATUS.WAITING_FINAL_FEED && autoPendingSettlementAt > 0 && currentTime > autoPendingSettlementAt;
  const latestSellerMarginFailure = feedRecords
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .find((record) => record.feedType === FEED_TYPE.FINAL && record.failureReason === 'seller_margin_insufficient');
  const hasViewerRiskSnapshot = Boolean(viewerRiskSnapshot);
  const canDynamicFeed = hasViewerRiskSnapshot
    ? Boolean(viewerRiskSnapshot?.canDynamicFeed)
    : status === ORDER_STATUS.LIVE;
  const canWithdraw = hasMarginAccount(Number(order.contractStructure || 0), viewerSide)
    && hasViewerRiskSnapshot && Boolean(viewerRiskSnapshot?.canWithdrawMargin);
  const canAdd = canAddPositionMargin(status, Number(order.contractStructure || 0), viewerSide, myRisk);
  const buttonStatusText = `动态喂价 ${formatBooleanStatus(canDynamicFeed)} / 提取保证金 ${formatBooleanStatus(canWithdraw)} / 追加保证金 ${formatBooleanStatus(canAdd)}；追加前核验链上持仓及卖方身份`;

  const hint =
    riskSnapshots.error ? '风险数据读取未完成，请重新读取；暂不推断正常或已补款。'
    : myRisk === 'margin_call'
      ? '已触发追保线，请在倒计时内追加保证金，并发起动态喂价确认。'
      : myRisk === 'pending_feed_confirm'
        ? '风险保证金已达到追保线，请发起动态喂价确认；原倒计时保持不变。'
        : myRisk === 'margin_call_timeout'
          ? '追保期限已过，存在平仓风险；卖方仍可在合约保持持仓状态时追加，但补款不重置期限或自动解除追保。'
          : myRisk === 'liquidation'
            ? '已触发强平风险；卖方可在合约仍为持仓状态时追加保证金，原截止时间和强平规则不变。'
            : isLocked
              ? '订单已进入行权、待结算、仲裁或结算状态，保证金操作已关闭。'
              : myRisk === 'unknown' ? '风险数据读取未完成，请重试；暂不推断正常或已补款。' : '保证金状态正常。';
  const mySideSnapshot = buildHoldingSideSnapshot(order, viewerSide, '我方', myRisk, viewerRiskSnapshot, marginRecords);
  const counterSideSnapshot = buildHoldingSideSnapshot(order, counterSide, '对方', counterRisk, counterRiskSnapshot, marginRecords);
  const latestFeed = getLatestFeedRecord(feedRecords);
  const latestSuccessfulFeed = getLatestSuccessfulFeedRecord(feedRecords);
  const exerciseInitiator = finalFeedRequestedAt > 0
    ? (Number(order.contractStructure) !== 0 && Number(order.marginCallSide || 0) === 2 ? 'seller' : 'buyer')
    : null;
  const latestFeedTime = viewerRiskSnapshot?.lastFeedTime || latestSuccessfulFeed?.createdAt || latestFeed?.createdAt || order.lastFeedTime || 0;
  const latestFeedStatus = viewerRiskSnapshot?.lastFeedStatus
    ? getReaderFeedStatusText(viewerRiskSnapshot.lastFeedStatus)
    : latestFeed ? getFeedStatusText(latestFeed) : Number(order.lastFeedPrice || 0) > 0 ? '已有效' : '--';
  const tradingSessionText = viewerRiskSnapshot
    ? (viewerRiskSnapshot.isTradingSession ? '是' : '否')
    : latestFeed ? getFeedTradingSessionText(latestFeed) : '--';

  return {
    mySide: mySideSnapshot,
    counterSide: counterSideSnapshot,
    status: myRisk,
    statusText: riskStatusText,
    statusHint: hint,
    riskReadError: riskSnapshots.error,
    sellerFinalFeedGraceDeadline,
    sellerFinalFeedGraceActive: finalGraceActive,
    sellerFinalFeedGraceExpired: finalGraceExpired,
    finalFeedDeadline,
    finalFeedTimeoutActive,
    finalFeedTimeoutExpired,
    canDynamicFeed,
    canWithdrawMargin: canWithdraw,
    canAddMargin: canAdd,
    buttonStatusSource: hasViewerRiskSnapshot ? 'reader' : 'missing',
    buttonStatusText,
    dynamicFeedHighlighted: myRisk === 'pending_feed_confirm',
    exerciseInitiator,
    currentFinalFeed,
    contractRows: [
      { label: '名义本金', value: formatMoney(order.notionalUSDT) },
      { label: '合约方向', value: getDirectionLabel(order) },
      { label: '买方地址', value: formatShortAddress(order.buyer) },
      { label: '卖方地址', value: formatShortAddress(order.seller) },
      { label: '标的成交价格', value: formatFeedPrice(order.strikePrice, order) },
      { label: '最新动态价格', value: formatMoney(getEffectiveFeedPrice(order)), highlight: true },
      { label: '最新喂价时间', value: formatDate(latestFeedTime) },
      { label: '最新喂价状态', value: latestFeedStatus },
      { label: '最新喂价交易时段', value: tradingSessionText },
      { label: '买方当前状态', value: getRiskStatusText(getHoldingRiskStatus(order, status, 'buyer', riskSnapshots)) },
      { label: '卖方当前状态', value: getRiskStatusText(getHoldingRiskStatus(order, status, 'seller', riskSnapshots)) },
      { label: '买方追保线/强平线', value: `${formatPercentFromBp(order.buyerMaintenanceMarginRate)} / ${formatPercentFromBp(order.buyerLiquidationMarginRate)}` },
      { label: '卖方追保线/强平线', value: `${formatPercentFromBp(order.sellerMaintenanceMarginRate || order.minMarginRate)} / ${formatPercentFromBp(order.sellerLiquidationMarginRate)}` },
      { label: '合同约定买方追保时限', value: formatHoursFromSeconds(getConfiguredMarginCallDuration(order, 'buyer')) },
      { label: '合同约定卖方追保时限', value: formatHoursFromSeconds(getConfiguredMarginCallDuration(order, 'seller')) },
      { label: '追保倒计时', value: Number(order.marginCallDeadline || 0) > 0 ? formatCountdownToTimestamp(Number(order.marginCallDeadline), Math.floor(Date.now() / 1000)) : '--' },
      { label: '按钮状态来源', value: hasViewerRiskSnapshot ? '后端/reader 返回' : '等待后端/reader' },
      { label: '按钮状态', value: buttonStatusText },
      { label: '浮动盈亏', value: `${pnl.floating >= 0 ? '+' : '-'}${Math.abs(pnl.floating).toFixed(2)} ${getSettlementCurrencyLabel(order)}`, highlight: true },
      { label: '净盈亏（浮动盈亏＋收入－支出）', value: pnl.verified ? `${pnl.net >= 0 ? '+' : '-'}${Math.abs(pnl.net).toFixed(2)} ${getSettlementCurrencyLabel(order)}` : '待资金流水核验', highlight: true },
    ],
    exerciseRows: [
      {
        label: '行权资格',
        value: status === ORDER_STATUS.WAITING_FINAL_FEED
          ? '已进入行权状态'
          : status === ORDER_STATUS.PENDING_SETTLEMENT
            ? '已完成行权喂价，待结算'
            : getExerciseReady(order, currentTime)
              ? '满足 T+N / 到期条件，可申请行权'
              : '暂未满足 T+N / 到期条件',
        highlight: getExerciseReady(order, currentTime) || status === ORDER_STATUS.WAITING_FINAL_FEED || status === ORDER_STATUS.PENDING_SETTLEMENT,
      },
      {
        label: '行权倒计时',
        value: status === ORDER_STATUS.LIVE ? getExerciseCountdownText(order, currentTime) : '--',
        highlight: status === ORDER_STATUS.LIVE && getExerciseReady(order, currentTime),
      },
      {
        label: '卖方行权喂价状态',
        value: finalGraceActive
          ? '发起失败：卖方保证金不足'
          : finalGraceExpired
            ? '卖方补仓窗口已超时'
            : status === ORDER_STATUS.WAITING_FINAL_FEED
              ? '行权喂价中'
              : status === ORDER_STATUS.PENDING_SETTLEMENT
                ? '已进入待结算'
                : latestSellerMarginFailure
                  ? '上次失败已处理'
                  : '未发起',
        highlight: finalGraceActive || finalGraceExpired || status === ORDER_STATUS.WAITING_FINAL_FEED,
        tone: finalGraceExpired ? 'danger' as const : finalGraceActive ? 'warning' as const : 'default' as const,
      },
      {
        label: '卖方行权喂价超时倒计时',
        value: finalFeedTimeoutActive
          ? formatCountdownToTimestamp(finalFeedDeadline, currentTime)
          : finalFeedTimeoutExpired
            ? '已超时，买方可发起超时喂价'
            : '--',
        highlight: finalFeedTimeoutActive || finalFeedTimeoutExpired,
        tone: finalFeedTimeoutExpired ? 'danger' as const : finalFeedTimeoutActive ? 'warning' as const : 'default' as const,
      },
      {
        label: '卖方补保证金倒计时',
        value: finalGraceActive
          ? formatCountdownToTimestamp(sellerFinalFeedGraceDeadline, currentTime)
          : finalGraceExpired
            ? '已超时'
            : '--',
        highlight: finalGraceActive,
        tone: finalGraceExpired ? 'danger' as const : finalGraceActive ? 'warning' as const : 'default' as const,
      },
      {
        label: '买方超时喂价权',
        value: finalFeedTimeoutExpired || finalGraceExpired ? '可发起超时喂价' : finalGraceActive ? '等待卖方补足并重试' : finalFeedTimeoutActive ? '等待卖方完成行权喂价' : '--',
        highlight: finalFeedTimeoutExpired || finalGraceExpired,
        tone: finalFeedTimeoutExpired || finalGraceExpired ? 'danger' as const : 'default' as const,
      },
      {
        label: '待结算状态',
        value: status === ORDER_STATUS.PENDING_SETTLEMENT ? '已进入待结算' : status === ORDER_STATUS.WAITING_FINAL_FEED ? '等待行权喂价完成' : '--',
        highlight: status === ORDER_STATUS.PENDING_SETTLEMENT,
      },
      {
        label: '自动待结算兜底',
        value: status === ORDER_STATUS.PENDING_SETTLEMENT
          ? '已进入待结算'
          : autoPendingSettlementDue
            ? '已到第二天兜底时间，等待 keeper 自动推进待结算'
            : status === ORDER_STATUS.WAITING_FINAL_FEED && autoPendingSettlementAt > 0
              ? formatCountdownToTimestamp(autoPendingSettlementAt, currentTime)
              : '--',
        highlight: autoPendingSettlementDue || status === ORDER_STATUS.PENDING_SETTLEMENT,
        tone: autoPendingSettlementDue ? 'warning' as const : 'default' as const,
      },
    ],
    feedRows: [
      { label: '最新动态价格', value: formatMoney(getEffectiveFeedPrice(order)), highlight: Number(order.lastFeedPrice || order.strikePrice || 0) > 0 },
      { label: '喂价规则', value: getFeedRuleLabel(order.feedRule) },
      ...buildFeedRows(feedRecords),
    ],
    marginRows: [
      { label: '初始保证金', value: `${mySideSnapshot.initialMargin} / ${counterSideSnapshot.initialMargin}` },
      { label: '追加保证金', value: `${mySideSnapshot.addedMargin} / ${counterSideSnapshot.addedMargin}` },
      { label: '已提取保证金', value: `${mySideSnapshot.withdrawnMargin} / ${counterSideSnapshot.withdrawnMargin}` },
      { label: '当前保证金率', value: `${mySideSnapshot.currentMarginRate} / ${counterSideSnapshot.currentMarginRate}` },
      { label: '预估提取后保证金率', value: `${mySideSnapshot.estimatedMarginRateAfterWithdraw} / ${counterSideSnapshot.estimatedMarginRateAfterWithdraw}` },
      ...buildMarginRecordRows(marginRecords),
    ],
    feeRows: buildFeeRows(order, feedRecords, viewerRiskSnapshot, feeRecords, viewerSide),
    settlementRows: buildSettlementRows(order, status),
  };
}

function SnapshotLine({ label, value, highlight = false }: { label: string; value: ReactNode; highlight?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/50 py-2 text-sm last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className={`text-right font-medium ${highlight ? 'text-primary' : 'text-foreground'}`}>{value}</span>
    </div>
  );
}

function formatUsdtAmount(value: number) {
  return `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;
}

function MarginRiskScale({ snapshot }: { snapshot: HoldingSideSnapshot }) {
  const warning = snapshot.riskStatus === 'margin_call' || snapshot.riskStatus === 'margin_call_timeout';
  const danger = snapshot.riskStatus === 'liquidation';
  const activeColor = danger ? 'bg-rose-500' : warning ? 'bg-orange-400' : 'bg-emerald-400';
  const activeText = danger ? 'text-rose-300' : warning ? 'text-orange-300' : 'text-emerald-300';
  const points = [
    { key: 'liquidation', label: '强平线', value: snapshot.liquidationRateBp, color: danger ? activeColor : 'bg-slate-400' },
    { key: 'marginCall', label: '追保线', value: snapshot.marginCallRateBp, color: warning ? activeColor : 'bg-slate-400' },
    { key: 'initial', label: '初始保证金率', value: snapshot.initialMarginRateBp, color: 'bg-slate-400' },
    { key: 'current', label: '当前点', value: snapshot.currentMarginRateBp, color: activeColor },
  ].sort((a, b) => a.value - b.value);
  const scaleMax = Math.max(1, ...points.map(({ value }) => value));
  const position = (value: number) => (value / scaleMax) * 100;

  return (
    <div className="mt-4">
      <div aria-hidden="true" data-margin-scale-track className="relative mx-2 h-2 rounded-full bg-border/70">
        <div data-margin-scale-fill className={`absolute inset-y-0 left-0 rounded-full ${activeColor}`} style={{ width: `${position(snapshot.currentMarginRateBp)}%` }} />
        {points.map((point) => (
          <span
            key={point.key}
            data-margin-scale-point={point.key}
            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card ${point.color} ${
              point.key === 'current' ? 'z-10 h-4 w-4 ring-1 ring-current' : 'h-3 w-3'
            } ${point.key === 'current' ? activeText : ''}`}
            style={{ left: `${position(point.value)}%` }}
            title={`${point.label} ${formatPercentFromBp(point.value)}`}
          />
        ))}
      </div>
      <ul aria-label="保证金刻度（从低到高）" className="mt-2 grid list-none grid-cols-4 gap-1 text-center text-[10px] text-muted-foreground sm:text-xs">
        {points.map((point) => (
          <li key={point.key} data-margin-scale-label={point.key} className={point.key === 'current' ? `font-semibold ${activeText}` : ''}>
            <div>{point.label}</div>
            <div className="mt-1 font-medium">{formatPercentFromBp(point.value)}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HoldingMarginColumn({ snapshot, contractStructure }: { snapshot: HoldingSideSnapshot; contractStructure: number }) {
  if (!hasMarginAccount(contractStructure, snapshot.side)) {
    return (
      <div className="rounded-lg border border-border bg-secondary/20 p-4">
        <div className="text-base font-semibold text-foreground">{snapshot.identityLabel}（{snapshot.roleLabel}）</div>
        <div className="mt-4 text-lg font-semibold text-emerald-300">期权买方无需缴纳保证金</div>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">期权结构仅卖方需要保证金，买方不参与追保。</p>
      </div>
    );
  }
  if (snapshot.riskStatus === 'unknown') {
    return (
      <div className="rounded-lg border border-orange-400/30 bg-orange-400/5 p-4">
        <div className="font-semibold">{snapshot.identityLabel}保证金（{snapshot.roleLabel}）</div>
        <div className="mt-3 text-orange-200">风险状态待核实</div>
        <SnapshotLine label="已锁定保证金（订单记录）" value={formatUsdtAmount(snapshot.currentMarginAmount)} />
        {snapshot.sellerTopUp === null && <SnapshotLine label="本次实际最低补足" value="待核验" />}
        <p className="mt-2 text-xs text-muted-foreground">尚未取得有效的链上风险比率，不显示正常或已补款状态。</p>
      </div>
    );
  }
  const warning = snapshot.riskStatus === 'margin_call' || snapshot.riskStatus === 'margin_call_timeout';
  const sellerTopUp = snapshot.sellerTopUp;
  const showSellerTopUp = sellerTopUp !== undefined && (warning || snapshot.riskStatus === 'liquidation');
  const valueTone = warning ? 'text-orange-300' : snapshot.riskStatus === 'liquidation' ? 'text-rose-300' : 'text-emerald-300';
  return (
    <div className={`rounded-lg border p-4 ${snapshot.riskStatus === 'liquidation' ? 'border-rose-400/60 bg-rose-500/10' : 'border-border bg-secondary/20'}`}>
      <div className="mb-3 flex items-center justify-between">
        <div className="text-base font-semibold text-foreground">{snapshot.identityLabel}保证金（{snapshot.roleLabel}）</div>
        <span className={`rounded-md px-2 py-1 text-xs font-semibold ${snapshot.riskStatus === 'liquidation' ? 'border border-rose-400/60 bg-rose-500/20 text-rose-200' : warning ? 'bg-orange-400/15 text-orange-300' : 'bg-emerald-400/15 text-emerald-300'}`}>{snapshot.riskStatusText}</span>
      </div>
      <div className="text-xs text-muted-foreground">已锁定保证金</div>
      <div className="mt-1 text-2xl font-bold text-foreground">{formatUsdtAmount(snapshot.currentMarginAmount)}</div>
      <div className="mt-3 text-xs text-muted-foreground">风险保证金率（已计入浮动盈亏）</div>
      <div className={`mt-1 text-2xl font-bold ${valueTone}`}>{formatPercentFromBp(snapshot.currentMarginRateBp)}</div>
      <MarginRiskScale snapshot={snapshot} />
      <div className="mt-4 border-t border-border/70 pt-2">
      <SnapshotLine label="名义本金" value={formatUsdtAmount(snapshot.notionalAmount)} />
      <SnapshotLine label="初始保证金" value={snapshot.initialMargin} />
      <SnapshotLine label="累计追加保证金" value={formatUsdtAmount(snapshot.addedMarginAmount)} />
      <SnapshotLine label="累计提取保证金" value={formatUsdtAmount(snapshot.withdrawnMarginAmount)} />
      <SnapshotLine label="追保线" value={`${formatUsdtAmount(snapshot.marginCallAmount)}（${snapshot.marginCallRate}）`} />
      <SnapshotLine label="当前追保状态" value={snapshot.riskStatusText} highlight={warning} />
      {snapshot.riskStatus !== 'pending_feed_confirm' && <SnapshotLine label="距追保线差额（非提交金额）" value={snapshot.requiredToMarginCallLine} />}
      <SnapshotLine label="单次最低追加（订单约定）" value={sellerTopUp
        ? (sellerTopUp.orderMinimum > 0n ? `${formatUnits(sellerTopUp.orderMinimum, 18)} USDT` : '大于 0 USDT')
        : snapshot.minimumAdditionalMarginAmount > 0 ? formatUsdtAmount(snapshot.minimumAdditionalMarginAmount) : '大于 0 USDT'} />
      {showSellerTopUp ? <div className="my-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
        <div className="font-semibold text-primary">本次实际最低补足</div>
        <div className="mt-1 font-semibold text-foreground tabular-nums [overflow-wrap:anywhere]">{sellerTopUp ? `${formatUnits(sellerTopUp.required, 18)} USDT` : '待核验'}</div>
        <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{sellerTopUp
          ? `恢复至初始保证金率（${formatPercentFromBp(snapshot.initialMarginRateBp)}）需补 ${formatUnits(sellerTopUp.restoreAmount, 18)} USDT；与订单单次最低额取较高值。`
          : '请重新读取风险或打开追加弹窗核对，距追保线差额不作为可提交金额。'}</p>
      </div> : null}
      <p className="py-2 text-xs text-muted-foreground">动态喂价确认前保留原追保倒计时。</p>
      <SnapshotLine label="强平线" value={`${formatUsdtAmount(snapshot.liquidationAmount)}（${snapshot.liquidationRate}）`} />
      <SnapshotLine label="当前强平状态" value={snapshot.riskStatus === 'liquidation' ? '已触发' : '未触发'} highlight={snapshot.riskStatus === 'liquidation'} />
      <SnapshotLine label="距离强平线差额" value={formatUsdtAmount(snapshot.distanceToLiquidationAmount)} />
      <SnapshotLine label="当前可提取保证金" value={snapshot.withdrawableMargin} highlight={snapshot.withdrawableMarginAmount > 0} />
      </div>
    </div>
  );
}

function MarginOverviewAlert({ snapshot, currentTime, contractStructure }: { snapshot: HoldingSnapshot; currentTime: number; contractStructure: number }) {
  const sides = [snapshot.mySide, snapshot.counterSide].filter(side => hasMarginAccount(contractStructure, side.side)
    && ['liquidation', 'margin_call', 'margin_call_timeout', 'pending_feed_confirm'].includes(side.riskStatus));
  if (!sides.length) return null;
  return (
    <div className="space-y-3" aria-label="保证金风险警示">
      {sides.map(side => {
        const danger = side.riskStatus === 'liquidation';
        const timer = getMarginCountdown(side.riskStatus, side.deadline, currentTime);
        const hasDeadline = Number.isFinite(side.deadline) && side.deadline >= 1_000_000_000;
        return (
          <section key={side.side} role="alert" className={`rounded-xl border-2 p-4 ${danger ? 'border-rose-400/70 bg-rose-500/15 text-rose-100' : 'border-orange-400/60 bg-orange-400/10 text-orange-100'}`}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-base font-bold sm:text-lg"><span aria-hidden="true">⚠</span>{side.roleLabel}{danger ? '已触发强平线' : side.riskStatus === 'pending_feed_confirm' ? '待动态喂价确认追保解除' : '保证金不足，追保中'}</div>
                <p className="mt-2 text-sm leading-6">{danger
                  ? '已达到强平风险条件，具体处置以链上状态及合约规则为准。'
                  : side.riskStatus === 'pending_feed_confirm' ? '保证金已达到追保线，需动态喂价确认后解除追保。' : '请在原追保截止时间前补足保证金，否则将触发平仓。'}</p>
              </div>
              {hasDeadline ? (
                <div className={`w-full rounded-lg border px-4 py-3 sm:w-auto ${danger ? 'border-rose-400/50 bg-rose-950/35' : 'border-orange-400/40 bg-orange-950/20'}`}>
                  <div className="text-sm font-semibold">{timer.expired ? '原追保期限已超时' : '剩余补款时间（原追保期限）'}</div>
                  <div role="timer" aria-label={`${side.roleLabel}剩余补款时间`} className="mt-1 font-mono text-3xl font-bold tabular-nums sm:text-4xl">{timer.text}</div>
                  <div className="mt-1 text-xs">截止：{formatFullDateTime(side.deadline)}（UTC+8）</div>
                </div>
              ) : <div className="text-sm font-semibold">{danger ? '链上未设置补款截止时间，请按强平规则处理' : '追保截止时间同步中'}</div>}
            </div>
            <p className="mt-3 text-xs leading-5 opacity-90">{hasDeadline ? '倒计时沿用链上原截止时间，刷新、补款和再次喂价均不重新计时；不代表新增强平宽限期。倒计时结束不代表已自动平仓。' : '不创建额外的12小时倒计时，不改变合约强平规则。'}</p>
          </section>
        );
      })}
    </div>
  );
}

function MarginCallProgress({ snapshot, currentTime, contractStructure }: { snapshot: HoldingSnapshot; currentTime: number; contractStructure: number }) {
  const marginSides = [snapshot.mySide, snapshot.counterSide].filter(side => hasMarginAccount(contractStructure, side.side));
  return (
    <div className={`grid gap-3 ${marginSides.length > 1 ? 'sm:grid-cols-2' : ''}`} aria-label="追保倒计时">
      {marginSides.map(side => {
        const timer = getMarginCountdown(side.riskStatus, side.deadline, currentTime);
        const danger = side.riskStatus === 'liquidation';
        return (
          <section key={side.side} className={`rounded-xl border p-4 ${danger ? 'border-rose-400/60 bg-rose-500/10' : timer.active ? 'border-orange-400/40 bg-orange-400/10' : 'border-border bg-secondary/15'}`}>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold">{side.identityLabel}（{side.roleLabel}）追保倒计时</span>
              <span className={timer.expired ? 'text-rose-400' : 'text-muted-foreground'}>{timer.expired ? '已超时' : side.riskStatusText}</span>
            </div>
            <div role="timer" className={`mt-3 font-mono text-2xl font-semibold tabular-nums ${timer.expired || danger ? 'text-rose-300' : timer.active ? 'text-orange-300' : 'text-muted-foreground'}`}>{side.riskStatus === 'unknown' ? '待核实' : timer.text}</div>
            {timer.active && side.deadline >= 1_000_000_000 && <div className="mt-2 text-xs text-muted-foreground">截止：{formatFullDateTime(side.deadline)}（UTC+8）</div>}
            {timer.active && <p className="mt-2 text-xs text-muted-foreground">{timer.expired ? '追保期限已过，请按订单当前状态处理；倒计时结束不代表已自动清仓。' : side.riskStatus === 'pending_feed_confirm' ? '已达到追保线，等待动态喂价确认风险状态；原倒计时保持不变。' : '请在期限内补足保证金，操作结果以链上状态为准。'}</p>}
          </section>
        );
      })}
    </div>
  );
}

function HoldingInfoPanel({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; value: ReactNode; highlight?: boolean; tone?: 'default' | 'warning' | 'danger' }[];
}) {
  return (
    <div className="rounded-xl border border-border bg-secondary/20 p-4">
      <div className="mb-3 text-sm font-semibold text-foreground">{title}</div>
      <div className="space-y-0">
        {rows.map((row) => (
          <SnapshotLine key={row.label} label={row.label} value={row.value} highlight={row.highlight || row.tone === 'warning'} />
        ))}
      </div>
    </div>
  );
}

function getSettlementFeeTotal(feeRecords: HoldingFeeRecord[]) {
  return feeRecords.filter(record => record.category === 'fee').reduce((sum, record) => sum + toNumber(record.amount), 0);
}

function getActualPlatformFees(order: any, feeRecords: HoldingFeeRecord[]) {
  const own = (wallet: string, names?: string[]) => feeRecords.filter(record => record.category === 'fee'
    && isSameAddress(record.payer, wallet) && record.feeName !== 'seller_fee'
    && (!names || names.includes(record.feeName))).reduce((n, record) => n + toNumber(record.amount), 0);
  return {
    buyerCreationFee: own(order.buyer, ['creation_fee', 'quote_service_fee']),
    buyerTradingFee: own(order.buyer, ['trading_fee']),
    sellerCreationFee: own(order.seller, ['creation_fee', 'quote_service_fee']),
    sellerTradingFee: own(order.seller, ['trading_fee']),
    buyerPlatformFee: own(order.buyer), sellerPlatformFee: own(order.seller),
  };
}

function calculatePendingSettlementLedger(order: any, feeRecords: HoldingFeeRecord[]) {
  const premium = toNumber(order.premiumEscrowAmount || order.premiumAmount);
  const buyerMargin = toNumber(order.buyerCurrentMargin);
  const sellerMargin = toNumber(order.currentMargin);
  const { buyerCreationFee, buyerTradingFee, sellerCreationFee, sellerTradingFee, buyerPlatformFee, sellerPlatformFee } = getActualPlatformFees(order, feeRecords);
  const structure = Number(order.contractStructure || 0);
  const holdingFee = structure === 0 ? 0 : premium;
  const optionFee = structure === 0 ? premium : 0;
  const profitShare = 0;
  const overnightInterest = 0;
  const buyerPaysSellerFee = optionFee + holdingFee + profitShare + overnightInterest;
  const sellerCollectsBuyerFee = buyerPaysSellerFee;
  const preview = calculateSettlementPreview(order);
  const buyerFloatingPnl = preview?.floatingPnl ?? 0;
  const buyerDeposit = buyerMargin + premium + buyerPlatformFee;
  const sellerDeposit = sellerMargin + sellerPlatformFee;
  const orderTotal = buyerDeposit + sellerDeposit;
  const platformReceives = buyerPlatformFee + sellerPlatformFee;
  const distributable = Math.max(0, orderTotal - platformReceives);
  const buyerDesired = buyerDeposit - buyerPlatformFee - buyerPaysSellerFee + buyerFloatingPnl;
  const buyerFinal = Math.min(distributable, Math.max(0, buyerDesired));
  const sellerFinal = Math.max(0, distributable - buyerFinal);
  const balanceDelta = orderTotal - (buyerFinal + sellerFinal + platformReceives);
  const balanced = Math.abs(balanceDelta) < 0.000001 && Boolean(preview);
  const recordedFeeTotal = getSettlementFeeTotal(feeRecords);

  return {
    preview,
    premium,
    buyerMargin,
    sellerMargin,
    buyerPlatformFee,
    sellerPlatformFee,
    buyerCreationFee,
    buyerTradingFee,
    sellerCreationFee,
    sellerTradingFee,
    buyerDeposit,
    sellerDeposit,
    orderTotal,
    holdingFee,
    optionFee,
    profitShare,
    overnightInterest,
    buyerPaysSellerFee,
    sellerCollectsBuyerFee,
    buyerFloatingPnl,
    sellerFloatingPnl: -buyerFloatingPnl,
    buyerFinal,
    sellerFinal,
    platformReceives,
    distributable,
    balanceDelta,
    balanced,
    recordedFeeTotal,
    buyerMaxProfit: Math.max(0, sellerDeposit - sellerPlatformFee),
    buyerMaxLoss: Math.max(0, buyerDeposit - buyerPlatformFee),
    sellerMaxProfit: Math.max(0, buyerDeposit - buyerPlatformFee),
    sellerMaxLoss: Math.max(0, sellerDeposit - sellerPlatformFee),
  };
}

function getSettlementCloseMargin(marginRecords: HoldingMarginRecord[], side: 'buyer' | 'seller', fallback: any) {
  const closed = marginRecords
    .filter((record) => (side === 'buyer' ? record.buyerSide : !record.buyerSide) && toNumber(record.oldAmount) > 0 && toNumber(record.newAmount) === 0)
    .sort((a, b) => b.timestamp - a.timestamp)[0];
  return toNumber(closed?.oldAmount ?? fallback);
}

function calculateSettledLedger(
  order: any,
  result: SettlementResultRecord | undefined,
  feeRecords: HoldingFeeRecord[],
  marginRecords: HoldingMarginRecord[]
) {
  const premium = toNumber(order.premiumEscrowAmount || order.premiumAmount);
  const buyerMargin = getSettlementCloseMargin(marginRecords, 'buyer', order.buyerCurrentMargin);
  const sellerMargin = getSettlementCloseMargin(marginRecords, 'seller', order.currentMargin);
  const { buyerCreationFee, buyerTradingFee, sellerCreationFee, sellerTradingFee, buyerPlatformFee, sellerPlatformFee } = getActualPlatformFees(order, feeRecords);
  const structure = Number(order.contractStructure || 0);
  const holdingFee = structure === 0 ? 0 : premium;
  const optionFee = structure === 0 ? premium : 0;
  const buyerPaysSellerFee = optionFee + holdingFee;
  const sellerCollectsBuyerFee = buyerPaysSellerFee;
  const buyerPayout = result ? toNumber(result.buyerPayout) : 0;
  const sellerPayout = result ? toNumber(result.sellerPayout) : 0;
  const recordedFeeTotal = getSettlementFeeTotal(feeRecords);
  const buyerDeposit = buyerMargin + premium + buyerPlatformFee;
  const sellerDeposit = sellerMargin + sellerPlatformFee;
  const orderTotal = buyerDeposit + sellerDeposit;
  const eventTotal = buyerPayout + sellerPayout + recordedFeeTotal;
  const distributedTotal = result ? eventTotal : orderTotal;
  const buyerFunds = getDisplayedHoldingFees(order, 'buyer', feeRecords);
  const sellerFunds = getDisplayedHoldingFees(order, 'seller', feeRecords);
  const buyerNet = buyerFunds.settledNet ?? (result ? buyerPayout - buyerDeposit : 0);
  const sellerNet = sellerFunds.settledNet ?? (result ? sellerPayout - sellerDeposit : 0);

  return {
    premium,
    buyerMargin,
    sellerMargin,
    buyerCreationFee,
    buyerTradingFee,
    sellerCreationFee,
    sellerTradingFee,
    buyerPlatformFee,
    sellerPlatformFee,
    holdingFee,
    optionFee,
    buyerPaysSellerFee,
    sellerCollectsBuyerFee,
    buyerDeposit,
    sellerDeposit,
    orderTotal,
    buyerPayout,
    sellerPayout,
    recordedFeeTotal,
    distributedTotal,
    buyerNet,
    sellerNet,
    fundsVerified: buyerFunds.verified && sellerFunds.verified,
    buyerMaxProfit: Math.max(0, sellerDeposit - sellerPlatformFee),
    buyerMaxLoss: Math.max(0, buyerDeposit - buyerPlatformFee),
    sellerMaxProfit: Math.max(0, buyerDeposit - buyerPlatformFee),
    sellerMaxLoss: Math.max(0, sellerDeposit - sellerPlatformFee),
  };
}

function PendingSettlementPanel({
  order,
  confirmation,
  account,
  chainId = TARGET_CHAIN_ID,
  feedRecords,
  feeRecords,
  currentTime,
  busy,
  seatTopUp,
  onConfirmSettlement,
  onOpenArbitration,
  onSeatTopUp,
}: {
  order: any;
  confirmation: SettlementConfirmationView;
  account?: string | null;
  chainId?: number;
  feedRecords: HoldingFeedRecord[];
  feeRecords: HoldingFeeRecord[];
  currentTime: number;
  busy: boolean;
  seatTopUp?: any;
  onConfirmSettlement: () => void;
  onOpenArbitration: () => void;
  onSeatTopUp: () => void;
}) {
  const viewerSide = getOrderSide(order, account);
  const isBuyer = viewerSide === 'buyer';
  const roleLabel = isBuyer ? '买方' : '卖方';
  const roleTone = isBuyer
    ? 'border-primary/30 bg-primary/10 text-primary'
    : 'border-orange-400/35 bg-orange-400/10 text-orange-300';
  const panelTone = isBuyer ? 'border-primary/25 bg-primary/5' : 'border-orange-400/25 bg-orange-400/5';
  const finalRequests = feedRecords
    .filter((record) => record.feedType === FEED_TYPE.FINAL)
    .sort((a, b) => b.createdAt - a.createdAt);
  const finalFeed = finalRequests.find(r => r.finalized && !r.failureReason && toNumber(r.finalPrice) > 0
    && String(r.finalPrice) === String(order.lastFeedPrice)) ?? finalRequests[0];
  const orderId = Number(order.orderId), requestId = Number(finalFeed?.requestId), priceRaw = String(finalFeed?.finalPrice ?? '');
  const isReturnedNormalFeed = finalFeed?.source === 'normal' && finalFeed.finalized && !finalFeed.failureReason
    && requestId > 0 && toNumber(finalFeed.finalPrice) > 0 && priceRaw === String(order.lastFeedPrice);
  const nativeNodes = knownFeedNodes(finalFeed);
  const feeLedger = (feeRecords as HoldingFeeRecord[] & { ledger?: OrderFundingLedger }).ledger;
  const candidate = isReturnedNormalFeed
    ? settlementFeedReceiptCandidate(feeLedger, chainId, { orderId, requestId, priceRaw }, Number(order.settledAt || 0)) : null;
  const evidenceKey = `${chainId}:${orderId}:${requestId}:${priceRaw}`;
  const receiptKey = `${evidenceKey}:${candidate || ''}`;
  const [externalNodes, setExternalNodes] = useState<{ key: string; text: string }>();
  const [verifiedReceipt, setVerifiedReceipt] = useState<{ key: string; hash: string }>();
  useEffect(() => {
    if (chainId !== 97 || nativeNodes || !isReturnedNormalFeed) return;
    const controller = new AbortController();
    let retry: number | undefined;
    const load = async (force = false) => {
      const target = { orderId, requestId, priceRaw };
      try {
        const profile = matchSettlementFeedProfile(await getFeedEngineOrderProfiles(force), target);
        if (controller.signal.aborted) return;
        if (profile?.id) {
          const result = await getFeedEngineOrderResult(profile.id, controller.signal);
          const text = countSettledFeedNodes(result, profile, target);
          if (text && !controller.signal.aborted) { setExternalNodes({ key: evidenceKey, text }); return; }
        }
      } catch { /* leave the number pending if evidence is temporarily unavailable */ }
      if (!force && !controller.signal.aborted) retry = window.setTimeout(() => void load(true), 12_000);
    };
    void load();
    return () => { controller.abort(); if (retry !== undefined) window.clearTimeout(retry); };
  }, [chainId, nativeNodes, isReturnedNormalFeed, orderId, requestId, priceRaw, evidenceKey]);
  useEffect(() => {
    if (!candidate) return;
    const controller = new AbortController();
    void verifySettlementFeedHash(chainId, candidate, { orderId, requestId, priceRaw }, controller.signal).then(hash => {
      if (hash && !controller.signal.aborted) setVerifiedReceipt({ key: receiptKey, hash });
    }).catch(() => { /* do not show an unverified hash */ });
    return () => controller.abort();
  }, [chainId, candidate, orderId, requestId, priceRaw, receiptKey]);
  const ledger = calculatePendingSettlementLedger(order, feeRecords);
  const preview = ledger.preview;
  const settlementStartedAt = Number(order.settledAt || order.matchedAt || 0);
  const arbitrationWindow = Number(order.arbitrationWindow || 0);
  const arbitrationDeadline = settlementStartedAt > 0 && arbitrationWindow > 0 ? settlementStartedAt + arbitrationWindow : 0;
  const countdown = arbitrationDeadline > 0
    ? (currentTime >= arbitrationDeadline ? '已结束' : formatCountdownToTimestamp(arbitrationDeadline, currentTime))
    : '--';
  const viewerConfirmed = isBuyer ? confirmation.buyerConfirmed : confirmation.sellerConfirmed;
  const canArbitrate = !confirmation.configured || !viewerConfirmed;
  const feedHash = verifiedReceipt?.key === receiptKey ? verifiedReceipt.hash
    : [finalFeed?.failureReason ? finalFeed.failureTxHash : finalFeed?.txHash].find(hash => /^0x[0-9a-f]{64}$/i.test(hash || ''));
  const txText = feedHash ? <a href={`${getTargetChainConfig().blockExplorer}/tx/${feedHash}`} title={feedHash}
    className="text-primary underline" target="_blank" rel="noreferrer">{formatShortAddress(feedHash)}</a> : '待同步';
  const feedNodes = nativeNodes ?? (isReturnedNormalFeed && externalNodes?.key === evidenceKey ? externalNodes.text : '待同步');
  const finalPrice = finalFeed?.finalized && toNumber(finalFeed.finalPrice) > 0 ? finalFeed.finalPrice : preview?.finalPrice || getEffectiveFeedPrice(order);
  const confirmDisabled = busy || viewerConfirmed || !confirmation.configured || !ledger.balanced;
  const showSeatTopUp = Number(order.sellerType || 0) === 1 && !isBuyer && seatTopUp?.configured && BigInt(seatTopUp?.remainingAmount || 0) > 0n;

  return (
    <div className={`space-y-4 rounded-xl border p-4 ${panelTone}`}>
      <div className="flex flex-col gap-3 rounded-lg border border-border/70 bg-background/50 px-3 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className={`rounded-full border px-3 py-1 font-semibold ${roleTone}`}>我的身份：{roleLabel}</span>
          <span className="text-muted-foreground">状态：<span className="font-semibold text-foreground">待双方确认结算</span></span>
          <span className="text-muted-foreground">仲裁倒计时：<span className="font-semibold text-foreground">{countdown}</span></span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <ActionButton size="sm" onClick={onConfirmSettlement} disabled={confirmDisabled}>
            {viewerConfirmed ? '我方已确认' : !confirmation.configured ? '确认合约未配置' : !ledger.balanced ? '资金未平衡' : '确认结算'}
          </ActionButton>
          <ActionButton size="sm" variant="ghost" onClick={onOpenArbitration} disabled={busy || !canArbitrate}>
            {canArbitrate ? '发起仲裁' : '已确认不可仲裁'}
          </ActionButton>
        </div>
      </div>

      {showSeatTopUp ? (
        <div className="grid gap-3 rounded-lg border border-orange-400/25 bg-orange-400/10 p-3 text-sm md:grid-cols-[1fr_auto] md:items-center">
          <div className="grid gap-2 sm:grid-cols-3">
            <SnapshotLine label="席位应补" value={formatMoney(seatTopUp.requiredAmount)} highlight />
            <SnapshotLine label="已补资金池" value={formatMoney(seatTopUp.paidAmount)} />
            <SnapshotLine label="剩余应补" value={formatMoney(seatTopUp.remainingAmount)} highlight />
          </div>
          <ActionButton size="sm" onClick={onSeatTopUp} disabled={busy}>
            {busy ? '处理中...' : '立即补足'}
          </ActionButton>
        </div>
      ) : null}

      <div className="grid gap-3 xl:grid-cols-2">
        <HoldingInfoPanel
          title="1. 订单基本信息"
          rows={[
            { label: '订单号', value: `#${Number(order.orderId || 0)}` },
            { label: '合约结构', value: getContractStructureLabel(order.contractStructure) },
            { label: '标的', value: `${order.underlyingName || '--'} / ${order.underlyingCode || '--'}` },
            { label: '名义本金', value: formatMoney(order.notionalUSDT), highlight: true },
            { label: '期限', value: formatDate(order.expiryTimestamp) },
            { label: '成交时间', value: formatDate(order.matchedAt || order.createdAt) },
            { label: '行权时间', value: formatDate(order.exerciseTimestamp || order.finalFeedRequestedAt || order.expiryTimestamp) },
            { label: '结算币种', value: getSettlementCurrencyLabel(order) },
            { label: '标的成交价格', value: formatFeedPrice(order.strikePrice, order), highlight: true },
          ]}
        />
        <HoldingInfoPanel
          title="2. 喂价记录"
          rows={[
            { label: '喂价类型', value: finalFeed ? getFeedTypeText(finalFeed) : '最终行权喂价' },
            { label: '喂价时间', value: finalFeed ? formatDate(finalFeed.createdAt) : formatDate(order.finalFeedRequestedAt || 0) },
            { label: '喂价值', value: formatFeedPrice(finalPrice, order), highlight: true },
            { label: '喂价员', value: feedNodes },
            { label: '数据源', value: finalFeed ? getFeedSourceText(finalFeed) : getFeedRuleLabel(order.feedRule) },
            { label: '交易哈希', value: txText },
            { label: '状态', value: finalFeed ? getFeedStatusText(finalFeed) : '已进入待结算', highlight: true },
          ]}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_1fr_0.8fr]">
        <HoldingInfoPanel
          title="3. 入金明细及总额"
          rows={[
            { label: '买方保证金', value: formatMoney(order.buyerCurrentMargin) },
            { label: Number(order.contractStructure || 0) === 0 ? '买方期权费' : '买方持仓费', value: formatMoney(ledger.premium) },
            { label: '买方协议费用', value: formatMoney(ledger.buyerTradingFee) },
            { label: '买方建仓费用', value: formatMoney(ledger.buyerCreationFee) },
            { label: '买方入金总额', value: formatMoney(ledger.buyerDeposit), highlight: true },
          ]}
        />
        <HoldingInfoPanel
          title="卖方入金明细"
          rows={[
            { label: '卖方保证金', value: formatMoney(order.currentMargin) },
            { label: '卖方协议费用', value: formatMoney(ledger.sellerTradingFee) },
            { label: '卖方建仓费用', value: ledger.sellerCreationFee > 0 ? formatMoney(ledger.sellerCreationFee) : '按订单来源归集' },
            { label: '卖方入金总额', value: formatMoney(ledger.sellerDeposit), highlight: true },
          ]}
        />
        <HoldingInfoPanel
          title="双方订单总额"
          rows={[
            { label: '买方订单总额', value: formatMoney(ledger.buyerDeposit) },
            { label: '卖方订单总额', value: formatMoney(ledger.sellerDeposit) },
            { label: '订单资金总额', value: formatMoney(ledger.orderTotal), highlight: true },
          ]}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_0.9fr_1fr]">
        <HoldingInfoPanel
          title="4. 合约盈亏与应收应付计算"
          rows={[
            { label: '买方入金总额', value: formatMoney(ledger.buyerDeposit) },
            { label: '减：买方付平台费用', value: formatMoney(ledger.buyerPlatformFee) },
            { label: '减：买方付卖方费用', value: formatMoney(ledger.buyerPaysSellerFee) },
            { label: '加：买方浮动盈亏', value: `${ledger.buyerFloatingPnl >= 0 ? '+' : '-'}${formatMoney(Math.abs(ledger.buyerFloatingPnl))}`, highlight: true },
            { label: '买方总应收', value: formatMoney(ledger.buyerFinal), highlight: true },
          ]}
        />
        <HoldingInfoPanel
          title="卖方收买方费用状态"
          rows={[
            { label: '期权费/持仓费', value: formatMoney(ledger.optionFee + ledger.holdingFee) },
            { label: '盈利分成', value: formatMoney(ledger.profitShare) },
            { label: '隔夜利息', value: formatMoney(ledger.overnightInterest) },
            { label: '卖方收买方费用', value: formatMoney(ledger.sellerCollectsBuyerFee), highlight: true },
            { label: '链上已记录费用事件', value: formatMoney(ledger.recordedFeeTotal) },
            { label: '当前确认状态', value: confirmation.bothConfirmed ? '双方已确认' : `买方${confirmation.buyerConfirmed ? '已' : '未'}确认 / 卖方${confirmation.sellerConfirmed ? '已' : '未'}确认`, highlight: confirmation.bothConfirmed },
          ]}
        />
        <HoldingInfoPanel
          title="卖方计算区"
          rows={[
            { label: '卖方入金总额', value: formatMoney(ledger.sellerDeposit) },
            { label: '减：卖方付平台费用', value: formatMoney(ledger.sellerPlatformFee) },
            { label: '加：卖方收买方费用', value: formatMoney(ledger.sellerCollectsBuyerFee) },
            { label: '加：卖方浮动盈亏', value: `${ledger.sellerFloatingPnl >= 0 ? '+' : '-'}${formatMoney(Math.abs(ledger.sellerFloatingPnl))}`, highlight: true },
            { label: '卖方总应收', value: formatMoney(ledger.sellerFinal), highlight: true },
          ]}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-[0.9fr_1.1fr]">
        <HoldingInfoPanel
          title="5. 最大盈利 / 最大亏损提示"
          rows={[
            { label: '买方最大盈利', value: formatMoney(ledger.buyerMaxProfit), highlight: true },
            { label: '买方最大亏损', value: formatMoney(ledger.buyerMaxLoss) },
            { label: '卖方最大盈利', value: formatMoney(ledger.sellerMaxProfit), highlight: true },
            { label: '卖方最大亏损', value: formatMoney(ledger.sellerMaxLoss) },
          ]}
        />
        <HoldingInfoPanel
          title="6. 资金分配总账"
          rows={[
            { label: '买方入金总额', value: formatMoney(ledger.buyerDeposit) },
            { label: '卖方入金总额', value: formatMoney(ledger.sellerDeposit) },
            { label: '双方订单总额', value: formatMoney(ledger.orderTotal) },
            { label: '买方最终获得', value: formatMoney(ledger.buyerFinal), highlight: true },
            { label: '卖方最终获得', value: formatMoney(ledger.sellerFinal), highlight: true },
            { label: '平台获得', value: formatMoney(ledger.platformReceives) },
            { label: '资金平衡校验', value: ledger.balanced ? '已平衡' : '未平衡，请检查结算数据', highlight: ledger.balanced },
            { label: '分配状态', value: ledger.balanced ? (confirmation.bothConfirmed ? '双方已确认，可执行结算' : '等待双方链上确认') : '资金未平衡，不允许确认结算' },
          ]}
        />
      </div>

      <div className="rounded-lg border border-border/70 bg-background/45 px-3 py-2 text-xs text-muted-foreground">
        注：当前金额为页面预览，最终资金转移以链上 settle 执行结果和后端/indexer 归集为准。
      </div>
    </div>
  );
}

function ArbitrationPanel({
  order,
  arbitrationCase,
  feedEngineCase,
  account,
  feedRecords,
  feeRecords,
  marginRecords,
  currentTime,
  busy,
  onOpenArbitrationRegistration,
}: {
  order: any;
  arbitrationCase?: ArbitrationCaseRecord;
  feedEngineCase?: NstArbitrationCaseStatus | null;
  account?: string | null;
  feedRecords: HoldingFeedRecord[];
  feeRecords: HoldingFeeRecord[];
  marginRecords: HoldingMarginRecord[];
  currentTime: number;
  busy: boolean;
  onOpenArbitrationRegistration: () => void;
}) {
  const viewerSide = getOrderSide(order, account);
  const isBuyer = viewerSide === 'buyer';
  const roleLabel = isBuyer ? '买方' : '卖方';
  const roleTone = isBuyer
    ? 'border-primary/30 bg-primary/10 text-primary'
    : 'border-orange-400/35 bg-orange-400/10 text-orange-300';
  const panelTone = isBuyer ? 'border-primary/25 bg-primary/5' : 'border-orange-400/25 bg-orange-400/5';
  const finalFeed = feedRecords
    .filter((record) => record.feedType === FEED_TYPE.FINAL)
    .sort((a, b) => b.createdAt - a.createdAt)[0] || getLatestSuccessfulFeedRecord(feedRecords) || getLatestFeedRecord(feedRecords);
  const arbitrationFeed = feedRecords
    .filter((record) => record.feedType === FEED_TYPE.ARBITRATION)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  const preview = calculateSettlementPreview(order);
  const ledger = calculatePendingSettlementLedger(order, feeRecords);
  const settledLedger = calculateSettledLedger(order, undefined, feeRecords, marginRecords);
  const finalPrice = finalFeed?.finalized && toNumber(finalFeed.finalPrice) > 0 ? finalFeed.finalPrice : order.lastFeedPrice || getEffectiveFeedPrice(order);
  const arbitrationStartedAt = arbitrationCase?.initiatedAt || order.settledAt;
  const arbitrationWindow = Number(order.arbitrationWindow || 0);
  const arbitrationDeadline = Number(order.settledAt || 0) > 0 && arbitrationWindow > 0 ? Number(order.settledAt) + arbitrationWindow : 0;
  const remainingText = arbitrationDeadline > 0
    ? (currentTime >= arbitrationDeadline ? '已进入后台处理' : formatCountdownToTimestamp(arbitrationDeadline, currentTime))
    : '后台处理中';
  const applicantText = arbitrationCase?.initiator && !isSameAddress(arbitrationCase.initiator, ZERO_ADDRESS)
    ? (isSameAddress(arbitrationCase.initiator, order.buyer) ? '买方' : isSameAddress(arbitrationCase.initiator, order.seller) ? '卖方' : formatShortAddress(arbitrationCase.initiator))
    : '待链上事件归集';
  const feedEngineStatus = feedEngineCase?.status || (arbitrationCase ? '链上已进入仲裁，等待后端登记' : '待登记');
  const viewerExpected = isBuyer ? ledger.buyerFinal : ledger.sellerFinal;
  const counterExpected = isBuyer ? ledger.sellerFinal : ledger.buyerFinal;

  return (
    <div className={`space-y-4 rounded-xl border p-4 ${panelTone}`}>
      <div className="flex flex-col gap-3 rounded-lg border border-border/70 bg-background/50 px-3 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className={`rounded-full border px-3 py-1 font-semibold ${roleTone}`}>我的身份：{roleLabel}</span>
          <span className="text-muted-foreground">状态：<span className="font-semibold text-foreground">仲裁中</span></span>
          <span className="text-muted-foreground">仲裁发起方：<span className="font-semibold text-foreground">{applicantText}</span></span>
          <span className="text-muted-foreground">仲裁发起时间：<span className="font-semibold text-foreground">{formatDate(arbitrationStartedAt)}</span></span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <ActionButton size="sm" disabled>仲裁处理中</ActionButton>
          <ActionButton size="sm" variant="ghost" onClick={onOpenArbitrationRegistration} disabled={busy}>
            登记/查看仲裁案件
          </ActionButton>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <HoldingInfoPanel
          title="1. 订单基本信息"
          rows={[
            { label: '订单号', value: `#${Number(order.orderId || 0)}` },
            { label: '合约结构', value: getContractStructureLabel(order.contractStructure) },
            { label: '标的', value: `${order.underlyingName || '--'} / ${order.underlyingCode || '--'}` },
            { label: '名义本金', value: formatMoney(order.notionalUSDT), highlight: true },
            { label: '期限', value: formatDate(order.expiryTimestamp) },
            { label: '成交时间', value: formatDate(order.matchedAt || order.createdAt) },
            { label: '行权时间', value: formatDate(order.exerciseTimestamp || order.finalFeedRequestedAt || order.expiryTimestamp) },
            { label: '结算币种', value: getSettlementCurrencyLabel(order) },
            { label: '原行权价格', value: formatMoney(finalPrice), highlight: true },
          ]}
        />
        <div className="rounded-xl border border-border bg-secondary/20 p-4">
          <div className="mb-3 text-sm font-semibold text-foreground">2. 喂价记录（原行权价格结果）</div>
          <div className="space-y-0">
            <SnapshotLine label="原始喂价时间" value={finalFeed ? formatDate(finalFeed.createdAt) : formatDate(order.finalFeedRequestedAt || 0)} />
            <SnapshotLine label="原行权价格" value={formatMoney(finalPrice)} highlight />
            <SnapshotLine label="喂价员地址" value={finalFeed ? getFeedNodeText(finalFeed) : '--'} />
            <SnapshotLine label="数据来源" value={finalFeed ? getFeedSourceText(finalFeed) : getFeedRuleLabel(order.feedRule)} />
            <SnapshotLine label="交易哈希" value={finalFeed?.txHash ? formatShortAddress(finalFeed.txHash) : '待 indexer 归集'} />
            <SnapshotLine label="状态" value="已采用" highlight />
          </div>
          <div className="mt-3 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
            当前仲裁申请状态：等待仲裁
          </div>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_1fr_0.8fr]">
        <HoldingInfoPanel
          title="3. 入金明细及总额"
          rows={[
            { label: '买方保证金', value: formatMoney(settledLedger.buyerMargin || ledger.buyerMargin) },
            { label: Number(order.contractStructure || 0) === 0 ? '买方期权费' : '买方持仓费', value: formatMoney(ledger.premium) },
            { label: '买方交易费用', value: formatMoney(ledger.buyerTradingFee) },
            { label: '买方建仓费用', value: formatMoney(ledger.buyerCreationFee) },
            { label: '买方入金总额', value: formatMoney(ledger.buyerDeposit), highlight: true },
          ]}
        />
        <HoldingInfoPanel
          title="卖方入金明细"
          rows={[
            { label: '卖方保证金', value: formatMoney(settledLedger.sellerMargin || ledger.sellerMargin) },
            { label: '卖方交易费用', value: formatMoney(ledger.sellerTradingFee) },
            { label: '卖方建仓费用', value: ledger.sellerCreationFee > 0 ? formatMoney(ledger.sellerCreationFee) : '按订单来源归集' },
            { label: '卖方入金总额', value: formatMoney(ledger.sellerDeposit), highlight: true },
          ]}
        />
        <HoldingInfoPanel
          title="双方订单总额"
          rows={[
            { label: '买方订单总额', value: formatMoney(ledger.buyerDeposit) },
            { label: '卖方订单总额', value: formatMoney(ledger.sellerDeposit) },
            { label: '双方订单总额', value: formatMoney(ledger.orderTotal), highlight: true },
          ]}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_0.9fr_1fr]">
        <HoldingInfoPanel
          title="4. 待审核计算区（待定中）"
          rows={[
            { label: '买方收益方式', value: '待仲裁最终价生成' },
            { label: '买方浮动盈亏', value: preview ? `${preview.floatingPnl >= 0 ? '+' : '-'}${formatMoney(Math.abs(preview.floatingPnl))}` : '等待仲裁价' },
            { label: '买方持仓费用', value: formatMoney(ledger.buyerPaysSellerFee) },
            { label: '买方待分配金额', value: formatMoney(ledger.buyerFinal), highlight: true },
          ]}
        />
        <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-4">
          <div className="mb-3 text-sm font-semibold text-amber-100">原行权价格已被争议</div>
          <div className="flex min-h-[150px] flex-col items-center justify-center rounded-lg border border-amber-400/25 bg-background/50 p-4 text-center">
            <div className="text-lg font-bold text-amber-200">请等待高级喂价及审核</div>
            <div className="mt-2 text-xs text-muted-foreground">当前页面仅展示原行权价格预估，不作为最终结算结果</div>
            <div className="mt-4 text-2xl font-bold text-rose-300">等待仲裁价</div>
          </div>
          <SnapshotLine label="剩余处理时间" value={remainingText} />
          <SnapshotLine label="仲裁喂价状态" value={arbitrationFeed ? getFeedStatusText(arbitrationFeed) : '待高级喂价'} />
        </div>
        <HoldingInfoPanel
          title="卖方"
          rows={[
            { label: '卖方收益方式', value: '待仲裁最终价生成' },
            { label: '卖方浮动盈亏', value: preview ? `${-preview.floatingPnl >= 0 ? '+' : '-'}${formatMoney(Math.abs(preview.floatingPnl))}` : '等待仲裁价' },
            { label: '卖方收买方费用', value: formatMoney(ledger.sellerCollectsBuyerFee) },
            { label: '卖方待分配金额', value: formatMoney(ledger.sellerFinal), highlight: true },
          ]}
        />
      </div>

      <div className="rounded-xl border border-border bg-secondary/20 p-4">
        <div className="mb-3 text-sm font-semibold text-foreground">5. 仲裁进度跟踪</div>
        <div className="grid gap-3 md:grid-cols-5">
          {[
            ['1', '仲裁已提交', '已完成'],
            ['2', '等待后台审核', '处理中'],
            ['3', '生成仲裁喂价', arbitrationFeed ? '已生成' : '待生成'],
            ['4', '等待确认', '等待仲裁价'],
            ['5', '最终结算', '未完成'],
          ].map(([step, title, desc], index) => (
            <div key={step} className="rounded-lg border border-border/70 bg-background/50 p-3 text-center">
              <div className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${index <= 1 ? (isBuyer ? 'bg-primary text-primary-foreground' : 'bg-orange-500 text-white') : 'bg-muted text-muted-foreground'}`}>
                {step}
              </div>
              <div className="mt-2 text-xs font-semibold text-foreground">{title}</div>
              <div className="mt-1 text-xs text-muted-foreground">{desc}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[0.8fr_1.1fr_0.8fr]">
        <HoldingInfoPanel
          title="6. 最大盈利 / 最大亏损提示"
          rows={[
            { label: '买方最大盈利', value: formatMoney(ledger.buyerMaxProfit), highlight: true },
            { label: '买方最大亏损', value: formatMoney(ledger.buyerMaxLoss) },
            { label: '卖方最大盈利', value: formatMoney(ledger.sellerMaxProfit), highlight: true },
            { label: '卖方最大亏损', value: formatMoney(ledger.sellerMaxLoss) },
          ]}
        />
        <HoldingInfoPanel
          title="7. 资金分配总账（待更新）"
          rows={[
            { label: '买方入金总额', value: formatMoney(ledger.buyerDeposit) },
            { label: '卖方入金总额', value: formatMoney(ledger.sellerDeposit) },
            { label: '买方当前预估', value: formatMoney(isBuyer ? viewerExpected : counterExpected), highlight: true },
            { label: '卖方当前预估', value: formatMoney(isBuyer ? counterExpected : viewerExpected), highlight: true },
            { label: '资金分配状态', value: '待仲裁最终价格确认' },
          ]}
        />
        <HoldingInfoPanel
          title="8. 仲裁归档信息"
          rows={[
            { label: '仲裁状态', value: '等待后台审核', highlight: true },
            { label: 'SCT 案件状态', value: feedEngineStatus },
            { label: '仲裁申请方', value: applicantText },
            { label: '申请时间', value: formatDate(arbitrationStartedAt) },
            { label: '链上交易', value: arbitrationCase?.txHash ? formatShortAddress(arbitrationCase.txHash) : '待事件索引' },
            { label: '案件编号', value: feedEngineCase?.caseId || feedEngineCase?.externalCaseId || '--' },
          ]}
        />
      </div>

      <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs text-amber-100">
        注：在仲裁期间，订单暂时暂停原价格结算结果展示。待仲裁最终价生成后，订单将进入最终结算流程，待买卖双方确认。
      </div>
    </div>
  );
}

function SettledResultPanel({
  order,
  result,
  account,
  feedRecords,
  feeRecords,
  marginRecords,
}: {
  order: any;
  result?: SettlementResultRecord;
  account?: string | null;
  feedRecords: HoldingFeedRecord[];
  feeRecords: HoldingFeeRecord[];
  marginRecords: HoldingMarginRecord[];
}) {
  const viewerSide = getOrderSide(order, account);
  const isBuyer = viewerSide === 'buyer';
  const roleLabel = isBuyer ? '买方' : '卖方';
  const arbitration = result?.arbitration;
  const isArbitrationSettled = Boolean(arbitration);
  const roleTone = isBuyer
    ? 'border-primary/30 bg-primary/10 text-primary'
    : 'border-orange-400/35 bg-orange-400/10 text-orange-300';
  const panelTone = isArbitrationSettled ? 'border-amber-400/25 bg-amber-400/5' : isBuyer ? 'border-primary/25 bg-primary/5' : 'border-orange-400/25 bg-orange-400/5';
  const finalFeed = feedRecords
    .filter((record) => record.feedType === FEED_TYPE.FINAL || record.feedType === FEED_TYPE.ARBITRATION)
    .sort((a, b) => b.createdAt - a.createdAt)[0] || getLatestSuccessfulFeedRecord(feedRecords) || getLatestFeedRecord(feedRecords);
  const originalFinalFeed = feedRecords
    .filter((record) => record.feedType === FEED_TYPE.FINAL)
    .sort((a, b) => b.createdAt - a.createdAt)[0] || finalFeed;
  const finalPrice = arbitration?.arbitrationPrice || order.lastFeedPrice || getEffectiveFeedPrice(order);
  const ledger = calculateSettledLedger(order, result, feeRecords, marginRecords);
  const viewerPayout = isBuyer ? ledger.buyerPayout : ledger.sellerPayout;
  const viewerPayoutTone = isBuyer ? 'text-primary' : 'text-orange-300';
  const sideAccent = isBuyer ? 'text-primary' : 'text-orange-300';
  const txText = result?.txHash ? formatShortAddress(result.txHash) : '待 indexer 归集';
  const settlementTime = result?.settledAt || order.settledAt;
  const feedTxText = finalFeed?.txHash || finalFeed?.failureTxHash ? formatShortAddress(finalFeed.txHash || finalFeed.failureTxHash) : '待 indexer 归集';
  const archiveItems = [
    { label: '结算状态', value: '已完成' },
    { label: '结算完成时间', value: formatDate(settlementTime) },
    { label: '结算发起合约', value: 'OptionsSettlement' },
    { label: '归档编号', value: result?.orderId ? `#${result.orderId}` : `#${Number(order.orderId || 0)}` },
    { label: '最终审核状态', value: '已归档' },
    { label: '归档说明', value: isArbitrationSettled ? '仲裁后结算记录' : '历史持仓结算记录' },
    ...(isArbitrationSettled ? [
      { label: '仲裁处理时间', value: formatDate(arbitration?.timestamp || 0) },
      { label: '结算依据', value: arbitration?.resultChanged ? '采用仲裁最终价格' : '仲裁复核维持原价' },
    ] : []),
  ];

  return (
    <div className={`space-y-4 rounded-xl border p-4 ${panelTone}`}>
      <div className="flex flex-col gap-3 rounded-lg border border-border/70 bg-background/50 px-3 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className={`rounded-full border px-3 py-1 font-semibold ${roleTone}`}>我的身份：{roleLabel}</span>
          <span className="text-muted-foreground">状态：<span className="font-semibold text-foreground">已结算</span></span>
          {isArbitrationSettled ? (
            <span className="rounded-full border border-amber-400/35 bg-amber-400/10 px-2 py-1 text-xs font-semibold text-amber-200">仲裁最终价采用</span>
          ) : null}
          <span className="text-muted-foreground">结算完成时间：<span className="font-semibold text-foreground">{formatDate(settlementTime)}</span></span>
        </div>
        <StatusBadge status={getStatusLabel(ORDER_STATUS.SETTLED)} />
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <HoldingInfoPanel
          title="1. 订单基本信息"
          rows={[
            { label: '订单号', value: `#${Number(order.orderId || 0)}` },
            { label: '合约结构', value: getContractStructureLabel(order.contractStructure) },
            { label: '标的', value: `${order.underlyingName || '--'} / ${order.underlyingCode || '--'}` },
            { label: '名义本金', value: formatMoney(order.notionalUSDT), highlight: true },
            { label: '期限', value: formatDate(order.expiryTimestamp) },
            { label: '成交时间', value: formatDate(order.matchedAt || order.createdAt) },
            { label: '行权时间', value: formatDate(order.exerciseTimestamp || order.finalFeedRequestedAt || order.expiryTimestamp) },
            { label: '结算币种', value: getSettlementCurrencyLabel(order) },
            { label: '行权价格', value: formatMoney(finalPrice), highlight: true },
          ]}
        />
        <HoldingInfoPanel
          title="2. 喂价记录"
          rows={isArbitrationSettled ? [
            { label: '原始行权价格（最终喂价）', value: formatMoney(arbitration?.originalPrice) },
            { label: '原始喂价时间', value: originalFinalFeed ? formatDate(originalFinalFeed.createdAt) : formatDate(order.finalFeedRequestedAt || 0) },
            { label: '仲裁喂价（最终采用）', value: formatMoney(arbitration?.arbitrationPrice), highlight: true },
            { label: '仲裁时间', value: formatDate(arbitration?.timestamp || settlementTime) },
            { label: '喂价员', value: finalFeed ? getFeedNodeText(finalFeed) : formatShortAddress(arbitration?.initiator) },
            { label: '数据源', value: finalFeed ? getFeedSourceText(finalFeed) : getFeedRuleLabel(order.feedRule) },
            { label: '交易哈希', value: arbitration?.txHash ? formatShortAddress(arbitration.txHash) : feedTxText },
            { label: '状态', value: '已采用', highlight: true },
          ] : [
            { label: '喂价类型', value: finalFeed ? getFeedTypeText(finalFeed) : '最终行权喂价' },
            { label: '喂价时间', value: finalFeed ? formatDate(finalFeed.createdAt) : formatDate(order.finalFeedRequestedAt || 0) },
            { label: '喂价值', value: formatMoney(finalPrice), highlight: true },
            { label: '喂价员', value: finalFeed ? getFeedNodeText(finalFeed) : '--' },
            { label: '数据源', value: finalFeed ? getFeedSourceText(finalFeed) : getFeedRuleLabel(order.feedRule) },
            { label: '交易哈希', value: feedTxText },
            { label: '状态', value: '已采用', highlight: true },
          ]}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_1fr_0.8fr]">
        <HoldingInfoPanel
          title="3. 入金明细及总额"
          rows={[
            { label: '买方保证金', value: formatMoney(ledger.buyerMargin) },
            { label: Number(order.contractStructure || 0) === 0 ? '买方期权费' : '买方持仓费', value: formatMoney(ledger.premium) },
            { label: '买方交易费用', value: formatMoney(ledger.buyerTradingFee) },
            { label: '买方建仓费用', value: formatMoney(ledger.buyerCreationFee) },
            { label: '买方入金总额', value: formatMoney(ledger.buyerDeposit), highlight: true },
          ]}
        />
        <HoldingInfoPanel
          title="卖方入金明细"
          rows={[
            { label: '卖方保证金', value: formatMoney(ledger.sellerMargin) },
            { label: '卖方交易费用', value: formatMoney(ledger.sellerTradingFee) },
            { label: '卖方建仓费用', value: ledger.sellerCreationFee > 0 ? formatMoney(ledger.sellerCreationFee) : '按订单来源归集' },
            { label: '卖方入金总额', value: formatMoney(ledger.sellerDeposit), highlight: true },
          ]}
        />
        <HoldingInfoPanel
          title="双方订单总额"
          rows={[
            { label: '买方订单总额', value: formatMoney(ledger.buyerDeposit) },
            { label: '卖方订单总额', value: formatMoney(ledger.sellerDeposit) },
            { label: '双方订单总额', value: formatMoney(ledger.orderTotal || ledger.distributedTotal), highlight: true },
          ]}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_0.9fr_1fr]">
        <HoldingInfoPanel
          title="4. 合约盈亏与应收应付计算"
          rows={[
            { label: '买方入金总额', value: formatMoney(ledger.buyerDeposit) },
            { label: '减：买方付平台费用', value: formatMoney(ledger.buyerPlatformFee) },
            { label: '减：买方付卖方费用', value: formatMoney(ledger.buyerPaysSellerFee) },
            { label: '买方最终应收', value: result ? formatMoney(ledger.buyerPayout) : '等待结算事件归集', highlight: Boolean(result) },
            { label: '买方结算净额', value: result && ledger.fundsVerified ? `${ledger.buyerNet >= 0 ? '+' : '-'}${formatMoney(Math.abs(ledger.buyerNet))}` : '资金流水同步中', highlight: ledger.fundsVerified && ledger.buyerNet >= 0 },
          ]}
        />
        <div className="rounded-xl border border-border bg-secondary/20 p-4">
          <div className="mb-3 text-sm font-semibold text-foreground">卖方收买方费用状态</div>
          <div className="flex min-h-[150px] flex-col items-center justify-center rounded-lg border border-border/70 bg-background/50 p-4 text-center">
            <div className={isArbitrationSettled ? 'text-amber-200' : 'text-emerald-300'}>{isArbitrationSettled ? '仲裁结果已采用' : '资金去向已平衡'}</div>
            <div className="mt-2 text-xs text-muted-foreground">
              {isArbitrationSettled ? '已按仲裁最终价格重新结算' : '买方应付卖方费用已嵌入最终分配'}
            </div>
            <div className="mt-4 text-2xl font-bold text-rose-300">{formatMoney(ledger.sellerCollectsBuyerFee)}</div>
            <div className="mt-1 text-xs text-muted-foreground">卖方收买方费用</div>
          </div>
          <SnapshotLine label="链上费用记录" value={formatMoney(ledger.recordedFeeTotal)} />
          <SnapshotLine label="结算交易" value={txText} />
        </div>
        <HoldingInfoPanel
          title="卖方"
          rows={[
            { label: '卖方入金总额', value: formatMoney(ledger.sellerDeposit) },
            { label: '减：卖方付平台费用', value: formatMoney(ledger.sellerPlatformFee) },
            { label: '加：卖方收买方费用', value: formatMoney(ledger.sellerCollectsBuyerFee) },
            { label: '卖方最终应收', value: result ? formatMoney(ledger.sellerPayout) : '等待结算事件归集', highlight: Boolean(result) },
            { label: '卖方结算净额', value: result && ledger.fundsVerified ? `${ledger.sellerNet >= 0 ? '+' : '-'}${formatMoney(Math.abs(ledger.sellerNet))}` : '资金流水同步中', highlight: ledger.fundsVerified && ledger.sellerNet >= 0 },
          ]}
        />
      </div>

      {isArbitrationSettled ? (
        <div className="rounded-xl border border-border bg-secondary/20 p-4">
          <div className="mb-3 text-sm font-semibold text-foreground">仲裁结果与说明（后台审核与高级喂价后，已采用仲裁最终价格）</div>
          <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-center">
            <div className="rounded-lg border border-border/70 bg-background/50 p-3">
              <div className="text-xs text-muted-foreground">原始行权价格</div>
              <div className="mt-2 text-base font-semibold text-foreground">{formatMoney(arbitration?.originalPrice)}</div>
              <div className="mt-1 text-xs text-muted-foreground">{originalFinalFeed ? formatDate(originalFinalFeed.createdAt) : '最终喂价记录'}</div>
            </div>
            <div className={`hidden text-xl font-semibold md:block ${sideAccent}`}>→</div>
            <div className="rounded-lg border border-border/70 bg-background/50 p-3">
              <div className="text-xs text-muted-foreground">仲裁最终价格</div>
              <div className={`mt-2 text-base font-semibold ${sideAccent}`}>{formatMoney(arbitration?.arbitrationPrice)}</div>
              <div className="mt-1 text-xs text-muted-foreground">{arbitration?.resultChanged ? '价格已修正' : '维持原价格'}</div>
            </div>
            <div className={`hidden text-xl font-semibold md:block ${sideAccent}`}>→</div>
            <div className="rounded-lg border border-border/70 bg-background/50 p-3">
              <div className="text-xs text-muted-foreground">最终结算结果</div>
              <div className={`mt-2 text-base font-semibold ${viewerPayoutTone}`}>{formatMoney(viewerPayout)}</div>
              <div className="mt-1 text-xs text-muted-foreground">{roleLabel}最终应收</div>
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 xl:grid-cols-[0.9fr_0.8fr]">
        <HoldingInfoPanel
          title="5. 最大盈利 / 最大亏损提示"
          rows={[
            { label: '买方最大盈利', value: formatMoney(ledger.buyerMaxProfit), highlight: true },
            { label: '买方最大亏损', value: formatMoney(ledger.buyerMaxLoss) },
            { label: '卖方最大盈利', value: formatMoney(ledger.sellerMaxProfit), highlight: true },
            { label: '卖方最大亏损', value: formatMoney(ledger.sellerMaxLoss) },
          ]}
        />
        <div className="rounded-xl border border-border bg-secondary/20 p-4">
          <div className="mb-3 text-sm font-semibold text-foreground">6. 应收/领取</div>
          <div className="flex h-full min-h-[150px] flex-col items-center justify-center rounded-lg border border-border/70 bg-background/50 p-4 text-center">
            <div className="text-xs text-muted-foreground">{roleLabel}可领取应收金额</div>
            <div className={`mt-2 text-2xl font-bold ${viewerPayoutTone}`}>{result ? formatMoney(viewerPayout) : '--'}</div>
            <button
              type="button"
              disabled
              className={`mt-4 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-80 ${isBuyer ? 'bg-primary' : 'bg-orange-500'}`}
            >
              链上结算已自动划转
            </button>
          </div>
        </div>
      </div>

      <HoldingInfoPanel
        title="7. 资金分配总账"
        rows={[
          { label: '买方入金总额', value: formatMoney(ledger.buyerDeposit) },
          { label: '卖方入金总额', value: formatMoney(ledger.sellerDeposit) },
          { label: '双方订单总额', value: formatMoney(ledger.orderTotal || ledger.distributedTotal) },
          { label: '买方最终获得', value: result ? formatMoney(ledger.buyerPayout) : '--', highlight: Boolean(result) },
          { label: '卖方最终获得', value: result ? formatMoney(ledger.sellerPayout) : '--', highlight: Boolean(result) },
          { label: '平台/费用扣减', value: formatMoney(ledger.recordedFeeTotal) },
          { label: '最终可分配状态', value: result ? '已完成链上分配' : '等待结算事件归集', highlight: Boolean(result) },
        ]}
      />

      <div className="rounded-xl border border-border bg-secondary/20 p-4">
        <div className="mb-3 text-sm font-semibold text-foreground">8. 结算结果与归档信息</div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {archiveItems.map((item) => (
            <div key={item.label} className="rounded-lg border border-border/70 bg-background/50 px-3 py-2">
              <div className="text-xs text-muted-foreground">{item.label}</div>
              <div className="mt-1 truncate text-sm font-semibold text-foreground">{item.value}</div>
            </div>
          ))}
        </div>
      </div>

      <details className="rounded-xl border border-border bg-secondary/20 p-4">
        <summary className="cursor-pointer text-sm font-semibold text-foreground">链上信息</summary>
        <div className="mt-3 space-y-0">
          <SnapshotLine label="结算代币合约" value={order.settlementToken ? String(order.settlementToken) : '--'} />
          <SnapshotLine label="结算交易哈希" value={result?.txHash ? String(result.txHash) : '待 indexer 归集'} />
        </div>
      </details>
    </div>
  );
}

function ExercisePerspectiveCard({
  initiator,
  perspectiveSide,
  viewerSide,
  agreedExerciseDelayLabel,
  conditionLabel,
  conditionMet,
  conditionOptions,
  selectedCondition,
  onConditionChange,
  requested,
  requestTimestamp,
  quoteDeadline,
  feedTask,
  settlementPending,
  busy,
  canRequest,
  canSubmitQuote,
  canTimeoutQuote,
  onRequest,
  onSubmitQuote,
  onTimeoutQuote,
  currentTime,
  className = '',
  unavailableReason,
}: {
  initiator: 'buyer' | 'seller';
  perspectiveSide: 'buyer' | 'seller';
  viewerSide: 'buyer' | 'seller';
  agreedExerciseDelayLabel: string | null;
  conditionLabel: string;
  conditionMet: boolean;
  conditionOptions: ExerciseReasonOption[];
  selectedCondition: ExerciseReasonOption;
  onConditionChange: (value: string) => void;
  requested: boolean;
  requestTimestamp: number;
  quoteDeadline: number;
  feedTask?: HoldingFeedRecord;
  settlementPending: boolean;
  busy: boolean;
  canRequest: boolean;
  canSubmitQuote: boolean;
  canTimeoutQuote: boolean;
  onRequest: () => void;
  onSubmitQuote: () => void;
  onTimeoutQuote: () => void;
  currentTime: number;
  className?: string;
  unavailableReason?: string;
}) {
  const initiatorLabel = initiator === 'buyer' ? '买方' : '卖方';
  const perspectiveLabel = perspectiveSide === 'buyer' ? '买方' : '卖方';
  const isInitiatorPerspective = perspectiveSide === initiator;
  const isActiveInitiator = viewerSide === initiator && perspectiveSide === initiator;
  const isActiveFeeder = viewerSide === 'seller' && perspectiveSide === 'seller';
  const isActiveTimeoutFeeder = viewerSide === 'buyer' && perspectiveSide === 'buyer';
  const waitingForQuote = requested && !settlementPending && !feedTask && quoteDeadline > currentTime;
  const expired = requested && !settlementPending && !feedTask && quoteDeadline > 0 && currentTime >= quoteDeadline;
  const tone = perspectiveSide === 'buyer'
    ? 'border-primary/30 bg-primary/5'
    : 'border-orange-400/35 bg-orange-400/5';
  const headingTone = perspectiveSide === 'buyer' ? 'text-primary' : 'text-orange-300';
  const actionTone = perspectiveSide === 'buyer'
    ? 'border-primary/60 bg-primary/15 text-primary hover:bg-primary/25'
    : 'border-orange-400/60 bg-orange-400/10 text-orange-200 hover:bg-orange-400/20';
  const deadlineText = quoteDeadline
    ? formatCountdownToTimestamp(quoteDeadline, currentTime, '已超时')
    : '--';
  const failedFeed = feedTask && (feedTask.failureReason || feedTask.finalized && Number(feedTask.finalPrice) <= 0);
  const feedExpired = feedTask && !feedTask.finalized && (feedTask.status === 4 || feedTask.deadline > 0 && currentTime >= feedTask.deadline);
  const requestStatusText = settlementPending ? '行权喂价阶段已结束，订单已进入待结算。'
    : feedTask ? failedFeed ? `行权喂价 #${feedTask.requestId} 未完成：${feedTask.failureReason || '未回传有效价格'}。`
      : feedTask.finalized ? `行权喂价 #${feedTask.requestId} 已回传，等待订单状态同步。`
      : feedExpired
        ? `行权喂价 #${feedTask.requestId} 已到期，等待链上处理；请勿重复发起。`
        : `行权喂价 #${feedTask.requestId} 已创建，等待第三方喂价。`
    : expired ? canTimeoutQuote ? '卖方发起行权喂价的期限已过，买方可接管。' : '卖方发起行权喂价的期限已过，等待链上超时处理。'
    : requested && !quoteDeadline ? '行权申请已记录，卖方喂价截止时间待核验。'
    : requested && initiator === 'buyer' && perspectiveSide === 'seller' ? '买方已申请行权，待你发起行权喂价。'
    : requested ? `${initiatorLabel}已申请行权，请卖方在倒计时内发起行权喂价。`
    : `${initiatorLabel}满足条件后可发起行权申请。`;
  const stageLabel = settlementPending ? '待结算' : feedTask ? (failedFeed ? '喂价未完成' : feedTask.finalized ? '已回传' : feedExpired ? '喂价任务已到期' : '等待第三方喂价')
    : expired ? '卖方喂价超时' : requested ? (perspectiveSide === 'seller' ? '待我方喂价' : '待卖方喂价') : '待申请';

  return (
    <section className={`rounded-xl border p-4 ${tone} ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={`text-lg font-bold ${perspectiveSide === 'buyer' ? 'text-primary' : 'text-orange-300'}`}>{perspectiveLabel}视角</div>
        <div className={`rounded-md border px-4 py-1 text-sm font-semibold ${requested ? actionTone : 'border-border bg-background/40 text-muted-foreground'}`}>
          {stageLabel}
        </div>
        <div className={`text-sm font-medium ${waitingForQuote ? headingTone : 'text-muted-foreground'}`}>
          {perspectiveSide === 'seller' ? '我方' : '卖方'}喂价倒计时&nbsp; {waitingForQuote || expired ? deadlineText : '--'}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
        <span>成交约定（买方提前行权）</span>
        <strong className="font-semibold text-foreground">{agreedExerciseDelayLabel ?? '待核验'}</strong>
      </div>

      {!requested ? <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="grid gap-2 sm:grid-cols-[auto_minmax(220px,1fr)] sm:items-center">
          <span className="text-sm text-muted-foreground">行权条件</span>
          <NstSelect
            value={selectedCondition.value}
            onChange={onConditionChange}
            options={conditionOptions.map((item) => ({ value: item.value, label: item.label }))}
          />
        </div>
        <div className="text-sm text-muted-foreground">
          条件状态 <span className={conditionMet ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-300'}>{conditionMet ? '● 满足' : '● 未满足'}</span>
        </div>
      </div> : null}

      <div className="mt-3 rounded-lg border border-primary/20 bg-primary/10 px-3 py-2 text-sm text-primary">
        当前状态：{unavailableReason || requestStatusText}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_180px]">
        <div className="rounded-lg border border-border/70 bg-background/35 p-3 text-sm">
          <div className="mb-2 font-semibold text-foreground">◷ 时间记录</div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-muted-foreground">
            {feedTask || settlementPending ? <>
              <span>行权喂价任务创建时间</span><span>{feedTask ? formatFullDateTime(feedTask.createdAt) : '--'}</span>
              <span>Feed 任务截止时间</span><span>{feedTask?.deadline ? formatFullDateTime(feedTask.deadline) : '--'}</span>
            </> : <>
              <span>{initiatorLabel}申请行权时间</span><span>{requested && requestTimestamp ? formatFullDateTime(requestTimestamp) : '--'}</span>
              <span>卖方发起行权喂价截止时间</span><span className={waitingForQuote ? 'text-amber-300' : ''}>{quoteDeadline ? formatFullDateTime(quoteDeadline) : '--'}</span>
            </>}
          </div>
        </div>
        <div className="rounded-lg border border-border/70 bg-background/35 p-3 text-sm leading-6 text-muted-foreground">
          <div className="mb-2 font-semibold text-foreground">说明</div>
          {feedTask || settlementPending ? '发起行权申请与 Feed 回传是两个步骤，以链上订单状态为准。' : waitingForQuote
            ? '卖方超时未喂价后，买方将获得超时补喂价权限。'
            : `${initiatorLabel}申请行权后，由卖方在倒计时内提交行权喂价。`}
        </div>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {!requested ? <ActionButton size="sm" variant="ghost" onClick={onRequest} disabled={busy || Boolean(unavailableReason) || !isActiveInitiator || !canRequest}>
          申请行权
        </ActionButton> : null}
        {isActiveFeeder && requested && !settlementPending && !feedTask ? <ActionButton
          size="sm"
          variant="primary"
          onClick={onSubmitQuote}
          disabled={busy || !waitingForQuote || !canSubmitQuote}
        >
          {busy ? '处理中…' : '发起行权喂价'}
        </ActionButton> : null}
        {isActiveTimeoutFeeder && !settlementPending && !feedTask ? <ActionButton size="sm" variant="ghost" onClick={onTimeoutQuote} disabled={busy || !canTimeoutQuote}>
          超时补喂价
        </ActionButton> : null}
      </div>
      {requested && isInitiatorPerspective ? <div className={`mt-3 text-sm font-medium ${headingTone}`}>! 行权申请已提交，不可撤回。</div> : null}
      {!conditionMet && !requested ? <div className="mt-2 text-xs text-muted-foreground">当前条件：{conditionLabel}</div> : null}
    </section>
  );
}

function ExerciseStatusPerspectives({
  order,
  snapshot,
  viewerSide,
  selectedBuyerReason,
  selectedSellerReason,
  busy,
  exerciseLockedByMargin,
  buyerExerciseReady,
  counterpartyDefaultExercise,
  onBuyerReasonChange,
  onSellerReasonChange,
  onExercise,
  onSellerExerciseRequest,
  onSellerExerciseFeed,
  onTimeoutFinalFeed,
  currentTime,
}: {
  order: any;
  snapshot: HoldingSnapshot;
  viewerSide: 'buyer' | 'seller';
  selectedBuyerReason: ExerciseReasonOption;
  selectedSellerReason: ExerciseReasonOption;
  busy: boolean;
  exerciseLockedByMargin: boolean;
  buyerExerciseReady: boolean;
  counterpartyDefaultExercise: boolean;
  onBuyerReasonChange: (value: string) => void;
  onSellerReasonChange: (value: string) => void;
  onExercise: (bypassExerciseDelay?: boolean) => void;
  onSellerExerciseRequest: () => void;
  onSellerExerciseFeed: () => void;
  onTimeoutFinalFeed: () => void;
  currentTime: number;
}) {
  const status = getStatusValue(order);
  const settlementPending = status === ORDER_STATUS.PENDING_SETTLEMENT;
  const requested = status === ORDER_STATUS.WAITING_FINAL_FEED || settlementPending;
  const initiator = requested ? (snapshot.exerciseInitiator ?? 'buyer') : viewerSide;
  const requestTimestamp = Number(order.finalFeedRequestedAt || 0);
  const quoteDeadline = Number(snapshot.finalFeedDeadline || 0);
  const feedTask = requested ? snapshot.currentFinalFeed : undefined;
  const optionBuyerIsExempt = Number(order.contractStructure) === 0;
  const sellerInitiatorReady = !optionBuyerIsExempt && Number(order.marginCallSide || 0) === 2 &&
    Number(order.marginCallDeadline || 0) > 0 &&
    currentTime > Number(order.marginCallDeadline || 0);
  const activeChainMarginCall = status === ORDER_STATUS.WAITING_FINAL_FEED && isMarginCallActive(order, currentTime);
  const exerciseUnavailableReason = activeChainMarginCall ? '链上仍记录有效的追保期限，暂不可发起行权喂价。'
    : !requested && exerciseLockedByMargin
    ? snapshot.mySide.riskStatus === 'unknown' || snapshot.counterSide.riskStatus === 'unknown'
      ? '风险状态待核验，系统正在自动同步；读取成功前暂停申请行权，时间条件需另行核验。'
      : snapshot.mySide.riskStatus === 'pending_feed_confirm' || snapshot.counterSide.riskStatus === 'pending_feed_confirm'
        ? '风险状态待动态喂价确认，当前暂停申请行权；请先完成动态喂价确认。'
        : '当前处于追保处理阶段，请先处理追保；行权时间已满足也不代表当前可提交。'
    : undefined;
  const canSubmitQuote = status === ORDER_STATUS.WAITING_FINAL_FEED && !activeChainMarginCall;
  const canTimeoutQuote = !settlementPending && !feedTask && !activeChainMarginCall
    && (snapshot.sellerFinalFeedGraceExpired || Number(order.feedRule || 0) === 0 && snapshot.finalFeedTimeoutExpired);
  const rawDelay: unknown = order.exerciseDelay;
  const delay = typeof rawDelay === 'number' || typeof rawDelay === 'bigint'
    || (typeof rawDelay === 'string' && /^\d+$/.test(rawDelay.trim())) ? Number(rawDelay) : NaN;
  const agreedExerciseDelayLabel = Number.isSafeInteger(delay) && delay >= 0 ? `T+${delay}` : null;
  const buyerConditionOptions = buyerExerciseReasons.map(option => option.value === 'buyer_tn_or_expiry'
    ? { ...option, label: agreedExerciseDelayLabel
        ? `满足 ${agreedExerciseDelayLabel} 提前 / 到期行权条件`
        : '提前行权期限待核验 / 到期行权条件' }
    : option);
  const buyerCondition = buyerConditionOptions.find(option => option.value === selectedBuyerReason.value) ?? selectedBuyerReason;
  const sellerConditionOptions: ExerciseReasonOption[] = [{
    value: 'buyer_margin_timeout',
    label: '对方追保超时',
    structure: '全部结构',
    reasonType: '正常',
  }];
  const sellerCondition = findExerciseReason(sellerConditionOptions, selectedSellerReason.value);
  const buyerScenario = initiator === 'buyer';
  const condition = buyerScenario ? buyerCondition : sellerCondition;
  const conditionMet = buyerScenario ? buyerExerciseReady : sellerInitiatorReady;

  return (
    <div className="space-y-4">
      <div className="text-sm font-semibold text-foreground">行权状态</div>
      {!requested && viewerSide === 'seller' && optionBuyerIsExempt ? (
        <div className="rounded-xl border border-border/70 bg-background/35 p-4 text-sm text-muted-foreground">
          成交约定（买方提前行权） <strong className="text-foreground">{agreedExerciseDelayLabel ?? '待核验'}</strong>
          <div className="mt-2">期权买方无需缴纳保证金。买方申请行权后，卖方可在本处发起行权喂价。</div>
        </div>
      ) : <div>
        <div className="mb-3 text-base font-semibold text-foreground">
          {settlementPending ? '行权喂价与结算' : feedTask ? '已发起行权喂价'
            : requested ? `${buyerScenario ? '买方' : '卖方'}已申请行权`
            : buyerScenario ? '场景 A：买方发起行权' : '场景 B：卖方发起行权'}
        </div>
        <ExercisePerspectiveCard
          initiator={initiator}
          perspectiveSide={viewerSide}
          viewerSide={viewerSide}
          agreedExerciseDelayLabel={agreedExerciseDelayLabel}
          conditionLabel={condition.label}
          conditionMet={conditionMet}
          conditionOptions={buyerScenario ? buyerConditionOptions : sellerConditionOptions}
          selectedCondition={condition}
          onConditionChange={buyerScenario ? onBuyerReasonChange : onSellerReasonChange}
          requested={requested}
          requestTimestamp={requestTimestamp}
          quoteDeadline={quoteDeadline}
          feedTask={feedTask}
          settlementPending={settlementPending}
          busy={busy}
          canRequest={conditionMet && !exerciseLockedByMargin && status === ORDER_STATUS.LIVE}
          canSubmitQuote={canSubmitQuote}
          canTimeoutQuote={canTimeoutQuote}
          onRequest={buyerScenario ? () => onExercise(counterpartyDefaultExercise) : onSellerExerciseRequest}
          onSubmitQuote={onSellerExerciseFeed}
          onTimeoutQuote={onTimeoutFinalFeed}
          currentTime={currentTime}
          unavailableReason={exerciseUnavailableReason}
        />
      </div>}
    </div>
  );
}

function HoldingFeeDetailsTable({ order, side, feedRecords, feeRecords }: {
  order: any; side: 'buyer' | 'seller'; feedRecords: HoldingFeedRecord[]; feeRecords: HoldingFeeRecord[];
}) {
  return <HoldingFundingDetails
    side={side}
    premiumName={getContractStructureLabel(order.contractStructure) === '期权结构' ? '期权费' : '持仓费'}
    wallet={String(side === 'buyer' ? order.buyer : order.seller)}
    funds={getDisplayedHoldingFees(order, side, feeRecords)}
    initialFeedCount={feedRecords.filter(record => record.feedType === FEED_TYPE.INITIAL).length}
  />;
}

function getHoldingFeedTaskStatus(record: HoldingFeedRecord, currentTime: number) {
  const volumeStatus = record.source === 'volume' ? Number(record.status) : -1;
  const completed = record.finalized || [1, 3, 5].includes(volumeStatus);
  if (record.failureReason || volumeStatus === 2) {
    return { label: volumeStatus === 2 ? '已拒绝' : '已失败', tone: 'text-rose-300', detail: getFeedStatusText(record, currentTime) };
  }
  if (completed && toNumber(record.finalPrice) > 0) {
    return { label: '已回传', tone: 'text-emerald-300', detail: '任务已回传有效价格；不以节点提交统计判断是否成功。' };
  }
  if (volumeStatus === 4 || (!completed && record.deadline > 0 && currentTime > record.deadline)) {
    return { label: '已超时', tone: 'text-amber-300', detail: '请求截止时间已过，尚无有效价格回传。' };
  }
  if (completed) return { label: '已失败', tone: 'text-rose-300', detail: '任务已结束，但未产生有效价格。' };
  return { label: '进行中', tone: 'text-blue-300', detail: '等待喂价结果回传。' };
}

function HoldingValuationTable({
  order,
  feedRecords,
  fundingLedger,
  settledSingleNodeFeeds,
  showAll,
  onToggle,
  currentTime,
}: {
  order: any;
  feedRecords: HoldingFeedRecord[];
  fundingLedger?: OrderFundingLedger;
  settledSingleNodeFeeds?: SettledSingleNodeFeeds;
  showAll: boolean;
  onToggle: () => void;
  currentTime: number;
}) {
  const sortedRecords = mergeTradeInitialFeed(order, feedRecords, fundingLedger).slice().sort((a, b) => (b.finalizedAt || b.createdAt) - (a.finalizedAt || a.createdAt));
  const tradeInitial = sortedRecords.find(record => record.isTradeInitial);
  const previewRecords = sortedRecords.filter((record, index) => index === 0 || record === tradeInitial);
  const hiddenCount = sortedRecords.length - previewRecords.length;
  const visibleRecords = showAll ? sortedRecords : previewRecords;

  return (
    <section className="overflow-hidden rounded-lg border border-border bg-secondary/20">
      <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
        <div className="text-base font-semibold text-foreground">喂价记录（最新及成交初始）</div>
        {hiddenCount > 0 ? (
          <button type="button" className="btn-ghost h-8 shrink-0 rounded-md px-3 text-xs" onClick={onToggle} aria-expanded={showAll}>
            {showAll ? '收起' : `查看更多（${hiddenCount} 条）`}
          </button>
        ) : sortedRecords.length > 0 ? (
          <span className="text-right text-xs text-muted-foreground">已显示全部 {sortedRecords.length} 条</span>
        ) : null}
      </div>
      {visibleRecords.length ? (
        <div className="overflow-x-auto">
          <div className="min-w-[960px]">
            <div className="grid grid-cols-[1.2fr_0.9fr_0.85fr_0.95fr_1.1fr_0.9fr_1fr_0.7fr_0.65fr] gap-2 border-b border-border/60 bg-background/25 px-4 py-2 text-xs text-muted-foreground">
              <span>时间（UTC+8）</span>
              <span>Feed 任务编号</span>
              <span>喂价类型</span>
              <span>任务状态</span>
              <span>用途</span>
              <span>发起方</span>
              <span className="text-right">标的喂价</span>
              <span className="text-right">共识率</span>
              <span className="text-right">节点数</span>
            </div>
            {visibleRecords.map((record) => {
              const taskStatus = getHoldingFeedTaskStatus(record, currentTime);
              const nodeStats = getFeedHistoryNodeStats(record, taskStatus.label === '已回传', Number(order.orderId), settledSingleNodeFeeds);
              return (
              <div key={`${record.source}-${record.requestId}`} className="grid grid-cols-[1.2fr_0.9fr_0.85fr_0.95fr_1.1fr_0.9fr_1fr_0.7fr_0.65fr] items-center gap-2 px-4 py-2.5 text-xs sm:text-sm">
                <span className="text-muted-foreground">{formatFullDateTime(record.finalizedAt || record.createdAt)}</span>
                <span className="font-mono text-foreground" title={record.source === 'core' ? '链上成交记录，无独立 Feed 任务编号' : '协议请求编号，可用于核对 Feed 任务'}>
                  {record.source === 'core' || record.requestId <= 0 ? '链上成交记录' : `${record.source === 'volume' ? 'VBF' : 'Feed'} #${record.requestId}`}
                </span>
                <span className="font-medium text-foreground">{getFeedTypeText(record)}</span>
                <span className={`font-semibold ${taskStatus.tone}`} title={taskStatus.detail}>{taskStatus.label}</span>
                <span className="text-muted-foreground">{record.isTradeInitial ? '成交初始价格' : getFeedPurposeText(record)}</span>
                <span className="text-foreground">{getFeedRequesterText(record)}</span>
                <span className="text-right font-medium text-foreground">
                  {taskStatus.label === '已回传' ? formatFeedPrice(record.finalPrice, order) : '--'}
                </span>
                <span className="text-right text-primary" title={nodeStats.detail}>{nodeStats.rate}</span>
                <span className="text-right text-foreground" title={nodeStats.detail}>{nodeStats.nodes}</span>
              </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="px-4 py-5 text-center text-sm text-muted-foreground">暂无喂价记录</div>
      )}
      {visibleRecords.length > 0 ? <p className="border-t border-border/60 px-4 py-2 text-xs leading-5 text-muted-foreground">单节点任务同时核对 FeedEngine 结算与链上回传后显示 1/1；其余沿用协议统计。0% 或 0/1 不代表任务失败，任务状态以实际结果为准。</p> : null}
    </section>
  );
}

function getHoldingState(order: any,read?:HoldingRiskRead) {
  return getHoldingRiskSummary(order,read);
}

function HoldingPortfolioSummary({
  orders,
  account,
  feeRecordsByOrder,
  riskSnapshotsByOrder={},
  feedRecordsByOrder,
  closingFeedDeadlineSeconds,
  currentTime,
  selectedOrderId,
  holdingFilter,
  compact,
  onSelectOrder,
  onFilterChange,
  onToggleCompact,
}: {
  orders: any[];
  account?: string | null;
  feeRecordsByOrder: Record<number, HoldingFeeRecord[]>;
  riskSnapshotsByOrder?:Record<number,HoldingRiskRead>;
  feedRecordsByOrder: Record<number, HoldingFeedRecord[]>;
  closingFeedDeadlineSeconds: number;
  currentTime: number;
  selectedOrderId: number | null;
  holdingFilter: HoldingFilter;
  compact: boolean;
  onSelectOrder: (orderId: number) => void;
  onFilterChange: (filter: HoldingFilter) => void;
  onToggleCompact: () => void;
}) {
  const filterOptions: { value: HoldingFilter; label: string }[] = [
    { value: 'all', label: '全部' },
    { value: 'exercise', label: '行权中' },
    { value: 'attention', label: '待处理' },
    { value: 'normal', label: '正常' },
  ];
  return (
    <SectionCard className="border-primary/25 bg-primary/5" noPadding>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
        <div className="text-base font-semibold text-foreground">我的持仓（{orders.length}）</div>
        <div className="flex items-center gap-2">
          <NstSelect
            value={holdingFilter}
            onChange={(value) => onFilterChange(value as HoldingFilter)}
            options={filterOptions}
            className="min-w-[104px]"
          />
          <ActionButton size="sm" variant="ghost" onClick={onToggleCompact}>
            {compact ? '详细' : '列表'}
          </ActionButton>
        </div>
      </div>
      <div className="max-h-[280px] space-y-2 overflow-y-auto p-2 lg:max-h-[calc(100vh-300px)]">
        {orders.map((order) => {
          const side = getOrderSide(order, account);
          const pnl = calculatePnL(order, side, feeRecordsByOrder[Number(order.orderId)] || []);
          const state = getHoldingState(order,riskSnapshotsByOrder[Number(order.orderId)]);
          const requestedAt = Number(order.finalFeedRequestedAt || 0);
          const pendingSellerFeed = currentTime > 0 && side === 'seller' && isSameAddress(account, order.seller)
            && getStatusValue(order) === ORDER_STATUS.WAITING_FINAL_FEED
            && requestedAt > 0 && currentTime < exerciseFeedDeadline(requestedAt, closingFeedDeadlineSeconds)
            && !currentExerciseFeed(feedRecordsByOrder[Number(order.orderId)] || [], requestedAt);
          return (
            <button
              type="button"
              key={Number(order.orderId)}
              onClick={() => onSelectOrder(Number(order.orderId))}
              aria-pressed={selectedOrderId === Number(order.orderId)}
              className={`grid w-full grid-cols-1 gap-2 rounded-xl border px-3 text-left transition-colors hover:bg-secondary/30 ${compact ? 'py-2' : 'py-4'} ${selectedOrderId === Number(order.orderId) ? 'border-primary/60 bg-primary/10 ring-1 ring-inset ring-primary/35' : 'border-border/70 bg-background/30'}`}
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-foreground">{order.underlyingName} <span className="font-normal text-muted-foreground">{order.underlyingCode}</span></div>
                <div className="mt-1 text-xs text-muted-foreground">#{Number(order.orderId)} · {side === 'buyer' ? '买方' : '卖方'} · {getDirectionLabel(order)}</div>
                {!compact && <div className="mt-1 text-xs text-muted-foreground">{getContractStructureLabel(order.contractStructure)}</div>}
              </div>
              {!compact && <div className="flex justify-between gap-2 text-xs"><span className="text-muted-foreground">浮动盈亏</span><span className={pnl.floating >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{pnl.floating >= 0 ? '+' : '-'}{Math.abs(pnl.floating).toFixed(2)} {getSettlementCurrencyLabel(order)}</span></div>}
              <div className="flex justify-between gap-2 text-xs"><span className="text-muted-foreground">净盈亏</span><span className={pnl.verified ? pnl.net >= 0 ? 'text-emerald-300' : 'text-rose-300' : 'text-amber-300'}>{pnl.verified ? `${pnl.net >= 0 ? '+' : '-'}${Math.abs(pnl.net).toFixed(2)} ${getSettlementCurrencyLabel(order)}` : '待资金流水核验'}</span></div>
              <HoldingRiskBadge state={state}/>
              {pendingSellerFeed && <span className="text-xs font-medium text-amber-300">待我方发起行权喂价</span>}
            </button>
          );
        })}
      </div>
      <Link to="/create-rfq" className="block border-t border-border/70 px-4 py-3 text-center text-sm font-medium text-primary hover:bg-primary/5">发布新询价</Link>
    </SectionCard>
  );
}

function HoldingContractSummary({ order, pnl }: { order: any; pnl: { floating: number; net: number; positive: boolean; verified: boolean } }) {
  const settlementCurrency = getSettlementCurrencyLabel(order);
  const items = [
    { label: '合约到期时间', value: formatFullDateTime(Number(order.expiryTimestamp || 0)) },
    { label: '结算货币', value: settlementCurrency },
  ];
  const prices = [
    { label: '标的成交价格', value: formatFeedPrice(order.strikePrice, order) },
    { label: '标的最新喂价', value: formatFeedPrice(order.lastFeedPrice, order) },
    { label: '浮动盈亏', value: `${pnl.floating >= 0 ? '+' : '-'}${Math.abs(pnl.floating).toFixed(2)} ${getSettlementCurrencyLabel(order)}`, tone: pnl.floating >= 0 ? 'text-emerald-300' : 'text-rose-300' },
    { label: '净盈亏', value: pnl.verified ? `${pnl.net >= 0 ? '+' : '-'}${Math.abs(pnl.net).toFixed(2)} ${getSettlementCurrencyLabel(order)}` : '待资金流水核验', tone: pnl.verified ? pnl.net >= 0 ? 'text-emerald-300' : 'text-rose-300' : 'text-amber-300' },
  ];
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-secondary/15">
      <div className="grid grid-cols-2">
        {items.map((item) => (
          <div key={item.label} className="min-w-0 border-b border-r border-border/60 px-3 py-3 last:border-r-0">
            <div className="text-xs text-muted-foreground">{item.label}</div>
            <div className="mt-1 break-words text-sm font-medium text-foreground">{item.value}</div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4">
        {prices.map((item) => (
          <div key={item.label} className="min-w-0 border-r border-border/60 px-3 py-3 last:border-r-0">
            <div className="text-xs text-muted-foreground">{item.label}</div>
            <div className={`mt-1 break-words text-base font-semibold ${item.tone || 'text-foreground'}`}>{item.value}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function HoldingOrderPanels({
  order,
  snapshot,
  feedRecords,
  settledSingleNodeFeeds,
  feeRecords,
  selectedBuyerReason,
  selectedSellerReason,
  currentTime,
  busy,
  riskRefreshing = false,
  dynamicFeedPending,
  onInitialFeed,
  onDynamicFeed,
  onOpenMargin,
  onRetryRisk,
  onBuyerReasonChange,
  onSellerReasonChange,
  onExercise,
  onSellerExerciseRequest,
  onSellerExerciseFeed,
  onTimeoutFinalFeed,
}: {
  order: any;
  snapshot: HoldingSnapshot;
  feedRecords: HoldingFeedRecord[];
  settledSingleNodeFeeds?: SettledSingleNodeFeeds;
  feeRecords: HoldingFeeRecord[];
  selectedBuyerReason: ExerciseReasonOption;
  selectedSellerReason: ExerciseReasonOption;
  currentTime: number;
  busy: boolean;
  riskRefreshing?: boolean;
  dynamicFeedPending: boolean;
  onInitialFeed: () => void;
  onDynamicFeed: () => void;
  onOpenMargin: (action: 'add' | 'withdraw', side: 'buyer' | 'seller') => void;
  onRetryRisk: () => void;
  onBuyerReasonChange: (value: string) => void;
  onSellerReasonChange: (value: string) => void;
  onExercise: (bypassExerciseDelay?: boolean) => void;
  onSellerExerciseRequest: () => void;
  onSellerExerciseFeed: () => void;
  onTimeoutFinalFeed: () => void;
}) {
  const [marginDetailOpen, setMarginDetailOpen] = useState(false);
  const [showAllFeedRecords, setShowAllFeedRecords] = useState(false);
  const viewerSide = snapshot.mySide.side;
  const exerciseLockedByMargin =
    snapshot.mySide.riskStatus === 'unknown' ||
    snapshot.counterSide.riskStatus === 'unknown' ||
    snapshot.mySide.riskStatus === 'margin_call' ||
    snapshot.mySide.riskStatus === 'pending_feed_confirm' ||
    snapshot.counterSide.riskStatus === 'margin_call' ||
    snapshot.counterSide.riskStatus === 'pending_feed_confirm';
  const counterpartyDefaultExercise =
    viewerSide === 'buyer' &&
    snapshot.counterSide.side === 'seller' &&
    (snapshot.counterSide.riskStatus === 'margin_call_timeout' || snapshot.counterSide.riskStatus === 'liquidation');
  const buyerExerciseReady = getExerciseReady(order, currentTime) || counterpartyDefaultExercise;
  const waitingButtonStatus = snapshot.buttonStatusSource === 'missing';
  const viewerHasMarginAccount = hasMarginAccount(Number(order.contractStructure || 0), viewerSide);
  const orderStatus = getStatusValue(order);
  const initialPriceReady = BigInt(order.strikePrice || 0) > 0n;
  const awaitingSellerConfirmation = orderStatus === ORDER_STATUS.MATCHED && initialPriceReady;
  const waitingInitialFeed = (orderStatus === ORDER_STATUS.WAITING_INITIAL_FEED || orderStatus === ORDER_STATUS.MATCHED) && !initialPriceReady;
  const needsInitialFeed = waitingInitialFeed;
  const initialFeedLifecycle = getInitialFeedLifecycle(feedRecords, currentTime);
  const initialFeedNeedsRetry = Number(order.initialFeedExpiresAt || 0) === 0 && !initialPriceReady && (
    initialFeedLifecycle.state === 'expired' ||
    initialFeedLifecycle.state === 'failed');
  const initialFeedRecord = initialFeedLifecycle.record;
  const initialFeedTitle =
    initialPriceReady ? '待卖方确认标的价格'
      : initialFeedLifecycle.state === 'expired'
      ? '本次初始喂价请求已超时'
      : initialFeedLifecycle.state === 'failed'
        ? '初始喂价失败'
        : waitingInitialFeed && initialFeedLifecycle.state === 'completed'
          ? 'Feed 已回传'
        : '初始喂价';
  const initialFeedDescription =
    initialPriceReady
      ? Number(order.sellerConfirmationExpiresAt || 0) > 0
        ? `初始价格已回传，卖方须在独立的十分钟内确认；剩余 ${formatCountdownToTimestamp(Number(order.sellerConfirmationExpiresAt), currentTime)}。超时取消并退回双方锁定资金，不扣超时罚金。`
        : '历史订单等待卖方确认；链上未记录新的确认截止时间。'
      : initialFeedLifecycle.state === 'expired'
      ? `本次请求已于 ${formatFullDateTime(initialFeedRecord?.deadline)} 超时，未收到有效价格。新规则订单将取消并退回锁定资金，请查看订单退款状态。`
      : initialFeedLifecycle.state === 'failed'
        ? `本次请求未产生有效价格${initialFeedRecord?.failureReason ? `：${initialFeedRecord.failureReason}` : ''}。请查看订单取消退款状态。`
        : waitingInitialFeed && initialFeedLifecycle.state === 'waiting'
          ? `初始喂价请求已发出，已回传 ${initialFeedRecord?.submittedCount || 0}/${initialFeedRecord?.totalFeeders || 0} 个节点；剩余 ${formatCountdownToTimestamp(initialFeedRecord?.deadline || 0, currentTime)}。`
          : waitingInitialFeed && initialFeedLifecycle.state === 'completed'
            ? 'Feed 共识价格已回传，系统正在同步标的价格；同步后进入卖方确认阶段。'
          : waitingInitialFeed
            ? '报价已接受，买卖双方正在等待 Feed 回传锚定标的价格。'
            : initialFeedNeedsRetry
              ? '上一笔初始喂价未完成，请重新发起喂价。'
              : awaitingSellerConfirmation
                ? 'Feed 已回传锚定标的价格，等待卖方确认或拒绝。'
                : '等待初始喂价请求。';
  const riskReadNotice = snapshot.riskReadError ? (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-400/30 bg-orange-400/10 px-3 py-3 text-sm text-orange-200">
      <div><div className="font-semibold">风险数据读取未完成</div><div className="mt-1 text-xs">{snapshot.riskReadError}</div></div>
      <ActionButton size="sm" variant="ghost" onClick={onRetryRisk} disabled={busy || riskRefreshing}>{riskRefreshing ? '正在重读风险...' : '重新读取风险'}</ActionButton>
    </div>
  ) : null;
  const activeMarginCallSide = [snapshot.mySide, snapshot.counterSide].find((side) => side.riskStatus === 'liquidation')
    || [snapshot.mySide, snapshot.counterSide].find((side) => ['margin_call', 'margin_call_timeout', 'pending_feed_confirm'].includes(side.riskStatus));
  const marginDanger = activeMarginCallSide?.riskStatus === 'liquidation';
  const marginBadgeText = activeMarginCallSide ? `${activeMarginCallSide.roleLabel}${marginDanger ? '已触发强平线' : '追保中'}` : '';
  const marginAlertText = activeMarginCallSide
    ? marginDanger
      ? `${activeMarginCallSide.roleLabel}已触发强平线，具体处置以链上状态及合约规则为准；下方显示原追保截止时间。`
      : activeMarginCallSide.riskStatus === 'pending_feed_confirm'
      ? `${activeMarginCallSide.identityLabel}保证金已达到追保线，等待动态喂价确认；原追保倒计时保持不变。`
      : `${activeMarginCallSide.identityLabel}追保中：距追保线差额 ${activeMarginCallSide.requiredToMarginCallLine}（非提交金额）。${activeMarginCallSide.sellerTopUp !== undefined
        ? `本次实际最低补足：${activeMarginCallSide.sellerTopUp ? `${formatUnits(activeMarginCallSide.sellerTopUp.required, 18)} USDT` : '待核验'}。` : ''}`
    : snapshot.statusHint;
  if (marginDetailOpen) {
    return (
      <div className="space-y-4 rounded-xl border border-border bg-card/60 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <ActionButton size="sm" variant="ghost" onClick={() => setMarginDetailOpen(false)}>返回</ActionButton>
            <div className="text-xl font-semibold text-foreground">保证金总览</div>
            <span className={`rounded-md border px-3 py-1 text-sm font-bold ${marginDanger ? 'border-rose-400/60 bg-rose-500/20 text-rose-200' : 'border-orange-400/30 bg-orange-400/15 text-orange-300'}`}>{snapshot.riskReadError ? '风险状态待核实' : marginBadgeText || snapshot.statusText}</span>
          </div>
          <div className="flex gap-2">
            <ActionButton size="sm" variant="ghost" onClick={() => setMarginDetailOpen(false)}>合约详情</ActionButton>
            <ActionButton size="sm" variant="ghost" onClick={() => document.getElementById(`holding-records-${Number(order.orderId)}`)?.scrollIntoView({ behavior: 'smooth' })}>履约记录</ActionButton>
          </div>
        </div>
        {(snapshot.mySide.riskStatus === 'margin_call' || snapshot.counterSide.riskStatus === 'margin_call') ? (
          <div className="rounded-lg border border-orange-400/30 bg-orange-400/10 px-3 py-2 text-sm text-orange-200">
            {marginAlertText}
          </div>
        ) : null}
        <MarginOverviewAlert snapshot={snapshot} currentTime={currentTime} contractStructure={Number(order.contractStructure || 0)} />
        <div className="grid grid-cols-2 gap-3">
          <HoldingMarginColumn snapshot={snapshot.mySide} contractStructure={Number(order.contractStructure || 0)} />
          <HoldingMarginColumn snapshot={snapshot.counterSide} contractStructure={Number(order.contractStructure || 0)} />
        </div>
        {riskReadNotice}
        <MarginCallProgress snapshot={snapshot} currentTime={currentTime} contractStructure={Number(order.contractStructure || 0)} />
      </div>
    );
  }
  return (
    <div id={`holding-order-${Number(order.orderId)}`} className="scroll-mt-28 space-y-4">
      {needsInitialFeed || awaitingSellerConfirmation ? (
        <div className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
          initialFeedNeedsRetry
            ? 'border-orange-400/35 bg-orange-400/10'
            : 'border-primary/30 bg-primary/10'
        }`}>
          <div>
            <div className={`text-sm font-semibold ${initialFeedNeedsRetry ? 'text-orange-200' : 'text-foreground'}`}>
              {initialFeedTitle}
            </div>
            <div className="mt-1 text-xs leading-5 text-muted-foreground">
              {initialFeedDescription}
            </div>
          </div>
          {needsInitialFeed && initialFeedNeedsRetry ? (
            <ActionButton onClick={onInitialFeed} disabled={busy} className="shrink-0">
              {busy
                ? '处理中...'
                : initialFeedLifecycle.state === 'expired'
                  ? '超时补喂价'
                  : initialFeedLifecycle.state === 'failed'
                    ? '重新发起喂价'
                    : '发起初始喂价'}
            </ActionButton>
          ) : (
            <span className="shrink-0 rounded-md border border-primary/25 bg-primary/10 px-3 py-2 text-xs font-medium text-primary">
              {initialPriceReady ? '待卖方确认'
                : initialFeedLifecycle.state === 'completed'
                ? '正在同步订单状态'
                : initialFeedRecord?.deadline
                ? `等待 Feed 回传 · ${formatCountdownToTimestamp(initialFeedRecord.deadline, currentTime)}`
                : '等待 Feed 回传'}
            </span>
          )}
        </div>
      ) : null}

      <div className="rounded-xl border border-border bg-secondary/20 p-4">
        {needsInitialFeed || awaitingSellerConfirmation ? (
          <div className="rounded-lg border border-border/70 bg-background/35 px-4 py-3 text-sm text-muted-foreground">
            {awaitingSellerConfirmation
              ? '卖方确认 Feed 返回的标的价格后，合约才会生效并进入持仓。'
              : '初始喂价回传后进入卖方确认阶段，当前不属于正式持仓。'}
          </div>
        ) : (
          <ExerciseStatusPerspectives
            order={order}
            snapshot={snapshot}
            viewerSide={viewerSide}
            selectedBuyerReason={selectedBuyerReason}
            selectedSellerReason={selectedSellerReason}
            busy={busy}
            exerciseLockedByMargin={exerciseLockedByMargin}
            buyerExerciseReady={buyerExerciseReady}
            counterpartyDefaultExercise={counterpartyDefaultExercise}
            onBuyerReasonChange={onBuyerReasonChange}
            onSellerReasonChange={onSellerReasonChange}
            onExercise={onExercise}
            onSellerExerciseRequest={onSellerExerciseRequest}
            onSellerExerciseFeed={onSellerExerciseFeed}
            onTimeoutFinalFeed={onTimeoutFinalFeed}
            currentTime={currentTime}
          />
        )}
      </div>

      <div className={`rounded-xl border p-4 ${marginDanger ? 'border-rose-400/60 bg-rose-500/5' : 'border-primary/20 bg-primary/5'}`}>
        {riskReadNotice}
        <div className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
              保证金总览
              {activeMarginCallSide ? <span className={`rounded-md border px-3 py-1 text-sm font-bold ${marginDanger ? 'border-rose-400/60 bg-rose-500/20 text-rose-200' : 'border-orange-400/30 bg-orange-400/15 text-orange-300'}`}>{marginBadgeText}</span> : null}
            </div>
            <div className={`mt-1 text-xs ${marginDanger ? 'text-rose-200' : activeMarginCallSide ? 'text-orange-200' : 'text-muted-foreground'}`}>{marginAlertText}</div>
          </div>
          <div className={`grid grid-cols-2 gap-2 ${viewerHasMarginAccount ? 'sm:grid-cols-4' : ''}`}>
            <ActionButton size="sm" variant="ghost" onClick={() => setMarginDetailOpen(true)}>保证金详情</ActionButton>
            <ActionButton
              size="sm"
              variant={snapshot.dynamicFeedHighlighted ? 'primary' : 'ghost'}
              onClick={onDynamicFeed}
              disabled={busy || (!dynamicFeedPending && !snapshot.canDynamicFeed)}
            >
              {dynamicFeedPending ? '查看原动态喂价' : '动态喂价'}
            </ActionButton>
            {viewerHasMarginAccount ? <><ActionButton
              size="sm"
              variant="ghost"
              onClick={() => onOpenMargin('withdraw', viewerSide)}
              disabled={busy || waitingButtonStatus || !snapshot.canWithdrawMargin}
            >
              提取保证金
            </ActionButton>
            <ActionButton
              size="sm"
              onClick={() => onOpenMargin('add', viewerSide)}
              disabled={busy || !snapshot.canAddMargin}
            >
              追加保证金
            </ActionButton></> : null}
          </div>
        </div>
        <MarginOverviewAlert snapshot={snapshot} currentTime={currentTime} contractStructure={Number(order.contractStructure || 0)} />
        <div className="grid grid-cols-2 gap-3">
          <HoldingMarginColumn snapshot={snapshot.mySide} contractStructure={Number(order.contractStructure || 0)} />
          <HoldingMarginColumn snapshot={snapshot.counterSide} contractStructure={Number(order.contractStructure || 0)} />
        </div>
        <div className="mt-3"><MarginCallProgress snapshot={snapshot} currentTime={currentTime} contractStructure={Number(order.contractStructure || 0)} /></div>
      </div>

      <div id={`holding-records-${Number(order.orderId)}`} className="space-y-3">
        <HoldingFeeDetailsTable order={order} side={viewerSide} feedRecords={feedRecords} feeRecords={feeRecords} />
        <HoldingValuationTable
          order={order}
          feedRecords={feedRecords}
          settledSingleNodeFeeds={settledSingleNodeFeeds}
          fundingLedger={(feeRecords as HoldingFeeRecord[] & { ledger?: OrderFundingLedger }).ledger}
          showAll={showAllFeedRecords}
          onToggle={() => setShowAllFeedRecords((current) => !current)}
          currentTime={currentTime}
        />
      </div>
      {getStatusValue(order) === ORDER_STATUS.WAITING_FINAL_FEED ? (
        <HoldingInfoPanel title="待结算订单预估" rows={snapshot.settlementRows} />
      ) : null}
    </div>
  );
}

function getOrderSide(order: any, account?: string | null): 'buyer' | 'seller' {
  const seller = String(order?.seller || ZERO_ADDRESS).toLowerCase();
  return account && seller === account.toLowerCase() ? 'seller' : 'buyer';
}

function isSellerSideOrder(order: any, account?: string | null) {
  return getOrderSide(order, account) === 'seller' || Boolean(order?.sellerQuotePending);
}

function isExpiredMarketWindowOrder(order: any, nowTimestamp: number) {
  return isExpiredUnmatchedMarketOrder(
    getStatusValue(order),
    isOpenOrderExpired(order, nowTimestamp),
    isSellerQuoteExpired(order, nowTimestamp),
  );
}

function filterOrders(
  orders: any[],
  filter: StatusFilter,
  nowTimestamp: number,
  account?: string | null
) {
  return orders.filter((order) => {
    const status = getStatusValue(order);
    const preTradeOrderTab = getPreTradeOrderTab(order, account);
    const expiredMarketWindowOrder = isExpiredMarketWindowOrder(order, nowTimestamp);
    const quoteStatus = Number(order?.quoteStatus ?? 0);
    const sellerQuoteRecord = Boolean(order.sellerQuotePending);
    const selectedTradeInProgress = quoteStatus === 1
      && status >= ORDER_STATUS.MATCHED && status <= ORDER_STATUS.ARBITRATION;
    const inactiveSellerQuote = sellerQuoteRecord && (
      (Boolean(order.archivedBySeller) && !selectedTradeInProgress)
      || quoteStatus === 2 || quoteStatus === 3 || quoteStatus === 4
      || (quoteStatus === 0 && isSellerQuoteExpired(order, nowTimestamp))
    );
    const historical = status === ORDER_STATUS.LIQUIDATED
      || status === ORDER_STATUS.CANCELLED
      || inactiveSellerQuote
      || (expiredMarketWindowOrder && !(sellerQuoteRecord && quoteStatus === 1));

    // Classify terminal quote records before role-based pre-trade routing.
    // A rejected/cancelled seller quote does not cancel the buyer's open RFQ.
    // Accepted quotes and live positions do not expire with an old quote window.
    if (filter === 'all') return true;
    if (filter === 'history') return historical;
    if (historical) return false;

    // Pre-trade tabs represent the connected wallet's role, not the order's
    // lifecycle sub-state. Seller quotes must not move the buyer's RFQ away
    // from the buyer-only inquiry tab.
    if (filter === 'inquiry') return preTradeOrderTab === 'inquiry';
    if (filter === 'quote') {
      return (sellerQuoteRecord && quoteStatus !== 1) || preTradeOrderTab === 'quote';
    }
    if (filter === 'live') {
      const buyer = String(order?.buyer || ZERO_ADDRESS).toLowerCase();
      const seller = String(order?.seller || ZERO_ADDRESS).toLowerCase();
      return (
        (status === ORDER_STATUS.LIVE || status === ORDER_STATUS.WAITING_FINAL_FEED)
        && buyer !== ZERO_ADDRESS.toLowerCase()
        && seller !== ZERO_ADDRESS.toLowerCase()
      );
    }
    if (filter === 'settlement') return status === ORDER_STATUS.PENDING_SETTLEMENT;
    if (filter === 'arbitration') return status === ORDER_STATUS.ARBITRATION;
    if (filter === 'settled') return status === ORDER_STATUS.SETTLED;
    return true;
  });
}

function Modal({
  open,
  title,
  children,
  onClose,
  alertDialog = false,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  alertDialog?: boolean;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
      role={alertDialog ? 'alertdialog' : undefined}
      aria-modal={alertDialog || undefined}
      aria-label={alertDialog ? title : undefined}
      onKeyDown={alertDialog ? event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
        if (event.key === 'Tab') {
          const buttons = event.currentTarget.querySelectorAll('button:not([disabled])');
          const first = buttons[0] as HTMLButtonElement | undefined;
          const last = buttons[buttons.length - 1] as HTMLButtonElement | undefined;
          if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        }
      } : undefined}>
      <div className={`w-full max-w-md rounded-3xl border border-border bg-card shadow-2xl ${alertDialog ? 'max-h-[calc(100dvh-2rem)] overflow-y-auto' : 'overflow-hidden'}`}>
        <div className="flex items-center justify-between border-b border-border px-4 py-4">
          <div className="text-base font-semibold text-foreground">{title}</div>
          <button type="button" onClick={onClose} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
            关闭
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function MyOrders() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isConnected, account, chainId, provider } = useWalletContext();
  const { showToast } = useToast();
  const targetChain = getTargetChainConfig();
  const readProvider = useMemo(
    () => new JsonRpcProvider(
      targetChain.rpcUrl,
      targetChain.chainId,
      { batchMaxCount: 1, staticNetwork: true }
    ),
    [targetChain.chainId, targetChain.rpcUrl]
  );
  const holdingRiskReader = useMemo(() => {
    const addresses = getContractAddresses(targetChain.chainId);
    return createRpcHoldingRiskReader(targetChain.chainId, [targetChain.rpcUrl, ...targetChain.rpcFallbackUrls], addresses.OptionsCore, addresses.MarginRiskReader);
  }, [targetChain.chainId, targetChain.rpcUrl]);
  const [cancellationFundsReader,setCancellationFundsReader]=useState<ReturnType<typeof createRpcCancellationReader>|null>(null);
  useEffect(()=>{const reader=createRpcCancellationReader(targetChain.chainId,[targetChain.rpcUrl,...targetChain.rpcFallbackUrls]);setCancellationFundsReader(reader);return()=>reader.destroy();},[targetChain.chainId,targetChain.rpcUrl]);

  const {
    getBuyerOrders,
    getSellerOrders,
    getSellerQuotedOrders,
    getQuotesForOrder,
    getOrder,
    createBuyerRFQ,
    createSellerOrder,
    acceptQuote,
    confirmTradeAfterInitialFeed,
    rejectTradeAfterInitialFeed,
    cancelOrderDueToFeedTimeout,
    rejectQuote,
    cancelQuote,
    archiveQuote,
    earlyExercise,
    exerciseAfterBuyerMarginTimeout,
    settleOrder,
    confirmSettlement,
    getSettlementConfirmation,
    getSeatSettlementTopUp,
    topUpSeatSettlement,
    settleSellerDefault,
    initiateArbitration,
    addMargin,
    withdrawExcessMargin,
    addBuyerMargin,
    withdrawBuyerExcessMargin,
    cancelBuyerRFQ,
    cancelSellerOrder,
  } = useOptions();

  const { requestFeed, authorizeInitialFeedFee, getOrderFeedRequests, getFeedRequest, isLoading: feedLoading } = useFeedProtocol();
  const { submitSuggestedPrice, getOrderVolumeRequests, getVolumeRequest, isLoading: vbfLoading } = useVolumeBasedFeed();

  const [buyerOrders, setBuyerOrders] = useState<any[]>([]);
  const [sellerOrders, setSellerOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [orderListIncomplete, setOrderListIncomplete] = useState(false);
  const [quoteReadStateByOrder, setQuoteReadStateByOrder] = useState<Record<number, BuyerQuoteReadPhase>>({});
  const [buyerQuoteManualPending, setBuyerQuoteManualPending] = useState<Record<number, boolean>>({});
  const buyerQuoteOrdersRef = useRef(buyerOrders);
  const buyerQuoteSchedulerRef = useRef<ReturnType<typeof createBuyerQuoteScheduler> | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [holdingFilter, setHoldingFilter] = useState<HoldingFilter>('all');
  const [selectedHoldingOrderId, setSelectedHoldingOrderId] = useState<number | null>(null);
  const [holdingListCompact, setHoldingListCompact] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pendingDynamicFeeds, setPendingDynamicFeeds] = useState<Record<number, PendingDynamicFeed>>({});

  useEffect(() => { setPendingDynamicFeeds({}); }, [account, chainId]);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [workingOrderId, setWorkingOrderId] = useState<number | null>(null);
  const [acceptProgress, setAcceptProgress] = useState('');
  const [acceptRetry, setAcceptRetry] = useState<{ order: any; quote: any } | null>(null);
  const acceptInFlight = useRef(false);
  const [detailTarget, setDetailTarget] = useState<{ orderId: number; origin: 'buyer' | 'seller' } | null>(null);
  const [expandedBuyerInquiryIds, setExpandedBuyerInquiryIds] = useState<Record<number, boolean>>({});
  const [expandedPublicSellerQuoteIds, setExpandedPublicSellerQuoteIds] = useState<Record<number, boolean>>({});
  const [expandedQuoteChangeIds, setExpandedQuoteChangeIds] = useState<Record<string, boolean>>({});
  const [expandedSellerQuoteIds, setExpandedSellerQuoteIds] = useState<Record<number, boolean>>({});
  const [collapsedQuoteCardIds, setCollapsedQuoteCardIds] = useState<Record<string, boolean>>({});
  const [sellerQuoteDetailOpenIds, setSellerQuoteDetailOpenIds] = useState<Record<number, boolean>>({});
  const [expiredSellerQuoteRefreshKeys, setExpiredSellerQuoteRefreshKeys] = useState<Set<string>>(() => new Set());
  const [buyerExerciseReasonByOrder, setBuyerExerciseReasonByOrder] = useState<Record<number, string>>({});
  const [sellerExerciseReasonByOrder, setSellerExerciseReasonByOrder] = useState<Record<number, string>>({});
  const [chainFeedRecordsByOrder, setFeedRecordsByOrder] = useState<Record<number, HoldingFeedRecord[]>>({});
  const [confirmedExerciseFeeds, setConfirmedExerciseFeeds] = useState<Record<number, HoldingFeedRecord>>({});
  useEffect(() => { setConfirmedExerciseFeeds({}); }, [account, chainId, provider]);
  const feedRecordsByOrder = useMemo(() => {
    const result = { ...chainFeedRecordsByOrder };
    for (const [id, confirmed] of Object.entries(confirmedExerciseFeeds)) {
      const records = result[Number(id)] || [];
      if (!records.some(record => record.source === confirmed.source && record.requestId === confirmed.requestId)) {
        result[Number(id)] = [...records, confirmed];
      }
    }
    return result;
  }, [chainFeedRecordsByOrder, confirmedExerciseFeeds]);
  const [feedEngineProfilesByOrder, setFeedEngineProfilesByOrder] = useState<Record<number, FeedEngineOrderProfile>>({});
  const [settledSingleNodeFeeds, setSettledSingleNodeFeeds] = useState<SettledSingleNodeFeeds>({});
  const [closingFeedDeadlineSeconds, setClosingFeedDeadlineSeconds] = useState(DEFAULT_CLOSING_FEED_DEADLINE_SECONDS);
  const [initialFeedRules, setInitialFeedRules] = useState<InitialFeedFinancialRules | null>(null);
  const [marginRecordsByOrder, setMarginRecordsByOrder] = useState<Record<number, HoldingMarginRecord[]>>({});
  const [feeRecordsByOrder, setFeeRecordsByOrder] = useState<Record<number, HoldingFeeRecord[]>>({});
  const [settlementResultsByOrder, setSettlementResultsByOrder] = useState<Record<number, SettlementResultRecord>>({});
  const [arbitrationCasesByOrder, setArbitrationCasesByOrder] = useState<Record<number, ArbitrationCaseRecord>>({});

  useEffect(() => {
    if (location.state?.resetStatusFilter !== 'all') return;
    setStatusFilter('all');
    setHoldingFilter('all');
    setSelectedHoldingOrderId(null);
  }, [location.key, location.state]);
  const [feedEngineArbitrationCasesByOrder, setFeedEngineArbitrationCasesByOrder] = useState<Record<number, NstArbitrationCaseStatus | null>>({});
  const [riskSnapshotsByOrder, setRiskSnapshotsByOrder] = useState<Record<number, HoldingRiskRead>>({});
  const [riskRefreshingByOrder, setRiskRefreshingByOrder] = useState<Record<number, boolean>>({});
  const riskRetryVersions = useRef<Record<number, number>>({});
  const riskRetryInFlight = useRef(new Set<string>());
  const [settlementConfirmationsByOrder, setSettlementConfirmationsByOrder] = useState<Record<number, SettlementConfirmationView>>({});
  const [seatTopUpsByOrder, setSeatTopUpsByOrder] = useState<Record<number, any>>({});
  const [cancelTarget, setCancelTarget] = useState<{ order: any; isSellerOrder: boolean } | null>(null);
  const [cancelResult, setCancelResult] = useState<CancellationOutcome | null>(null);
  const [cancelTermsOpen, setCancelTermsOpen] = useState(false);
  const cancelSubmitInFlight = useRef(false);
  const cancellationReadVersion = useRef(0);
  const cancellationSession = useRef('');
  cancellationSession.current = `${chainId}:${account?.toLowerCase()}`;
  useEffect(() => {
    cancellationReadVersion.current += 1;
    setCancelResult(null); setCancelTermsOpen(false); setCancelTarget(null);
    return () => { cancellationReadVersion.current += 1; };
  }, [account, chainId, provider]);
  const [confirmSettlementTarget, setConfirmSettlementTarget] = useState<any | null>(null);
  const [initialRejectionReview, setInitialRejectionReview] = useState<InitialRejectionReview | null>(null);
  const initialRejectionChoice = useRef<((confirmed: boolean) => void) | null>(null);
  const initialRejectionInFlight = useRef(false);
  const initialRejectionVersion = useRef(0);
  useEffect(() => {
    setInitialRejectionReview(null);
    return () => {
      ++initialRejectionVersion.current;
      const resolve = initialRejectionChoice.current;
      initialRejectionChoice.current = null;
      resolve?.(false);
    };
  }, [account, chainId, provider]);

  const [marginModalOpen, setMarginModalOpen] = useState(false);
  const [marginAction, setMarginAction] = useState<'add' | 'withdraw'>('add');
  const [marginSide, setMarginSide] = useState<'buyer' | 'seller'>('seller');
  const [marginOrderId, setMarginOrderId] = useState<number | null>(null);
  const [marginAmount, setMarginAmount] = useState('');
  const [marginTarget, setMarginTarget] = useState<ReturnType<typeof getSellerMarginTarget> | null>(null);
  const [marginTargetLoading, setMarginTargetLoading] = useState(false);
  const [marginTargetError, setMarginTargetError] = useState('');
  const marginTargetVersion = useRef(0);
  useEffect(() => { marginTargetVersion.current++; setMarginTarget(null); setMarginTargetError(''); setMarginTargetLoading(false); setMarginModalOpen(false); }, [account, chainId]);
  const marginSubmitInFlight = useRef(false);
  const riskReadVersion = useRef(0);
  const confirmedMarginBlock = useRef(0);
  useEffect(() => { confirmedMarginBlock.current = 0; riskReadVersion.current += 1; riskRetryVersions.current = {}; setRiskRefreshingByOrder({}); setRiskSnapshotsByOrder({}); }, [account, chainId]);
  const [readOrderVersions, setReadOrderVersions] = useState<Record<string, string>>({});
  const activeOrdersAccountRef = useRef('');
  const baseOrdersReadyAccountRef = useRef('');
  const acceptedBuyerBlocks = useRef(new Map<string, number>());
  const getBuyerOrderForDisplay = useCallback(async (orderId: number, session: string) => {
    const minimum = acceptedBuyerBlocks.current.get(`${session}:${orderId}`);
    if (!minimum) return getOrder(orderId, undefined, true, 'display');
    const block = await withFeedReadTimeout(readProvider.getBlock('latest'), 8_000);
    if (!block || block.number < minimum) throw Error('BUYER_ACCEPTANCE_BLOCK_NOT_READY');
    return { ...toPlainOrder(await getOrder(orderId, block.number, true, 'display')), __buyerOrderReadBlock: block.number };
  }, [getOrder, readProvider]);
  const ordersLoadGenerationRef = useRef(0);
  const lastOrdersWalletRef = useRef('');
  const orderListAutoRetryRef = useRef('');

  const [arbitrationOrderId, setArbitrationOrderId] = useState<number | null>(null);
  const [arbitrationType, setArbitrationType] = useState('final_price_dispute');
  const [arbitrationReason, setArbitrationReason] = useState('');
  const [arbitrationEvidence, setArbitrationEvidence] = useState('');

  const [vbfModalOpen, setVbfModalOpen] = useState(false);
  const [vbfOrderId, setVbfOrderId] = useState<number | null>(null);
  const [vbfFeedType, setVbfFeedType] = useState<number>(FEED_TYPE.INITIAL);
  const [vbfSuggestedPrice, setVbfSuggestedPrice] = useState('');
  const [vbfEvidence, setVbfEvidence] = useState('');
  const [vbfExerciseTarget, setVbfExerciseTarget] = useState<ExerciseFeedTarget | null>(null);
  const exerciseFeedInFlight = useRef(false);
  useEffect(() => { setVbfModalOpen(false); setVbfExerciseTarget(null); }, [account, chainId, provider]);
  const [dynamicPaymentOpen, setDynamicPaymentOpen] = useState(false);
  const [dynamicPaymentQuote, setDynamicPaymentQuote] = useState<DynamicFeedQuote | null>(null);
  const [dynamicPaymentChoices, setDynamicPaymentChoices] = useState<DynamicFeedChoice[]>([]);
  const [dynamicPaymentConfirmation, setDynamicPaymentConfirmation] = useState<{ quote: DynamicFeedQuote; price: string; evidence: string } | null>(null);
  const [dynamicPaymentProgress, setDynamicPaymentProgress] = useState<FeedPaymentProgress>({ stage: 'ready' });
  const [dynamicPaymentInput, setDynamicPaymentInput] = useState<any>(null);
  const [dynamicPaymentHistory, setDynamicPaymentHistory] = useState<FeedPaymentResult[]>([]);
  const dynamicPaymentBusy = useRef(false);
  const dynamicPaymentGeneration = useRef(0);
  const dynamicFeedGateReader = useRef<ReturnType<typeof createRpcDynamicFeedGateReader> | null>(null);
  useEffect(() => {
    const reader = createRpcDynamicFeedGateReader(targetChain.chainId, [targetChain.rpcUrl, ...targetChain.rpcFallbackUrls]);
    dynamicFeedGateReader.current = reader;
    return () => { dynamicFeedGateReader.current = null; reader.destroy(); };
  }, [targetChain.chainId, targetChain.rpcUrl, targetChain.rpcFallbackUrls]);
  const dynamicWalletSession = useRef({ account, chainId, provider });
  dynamicWalletSession.current = { account, chainId, provider };
  const dynamicHistoryKey = `nst-dynamic-feed-payments:${chainId}:${account?.toLowerCase()}`;
  useEffect(() => {
    dynamicPaymentGeneration.current += 1;
    setDynamicPaymentOpen(false); setDynamicPaymentQuote(null); setDynamicPaymentConfirmation(null); setDynamicPaymentChoices([]);
    setDynamicPaymentInput(null); setDynamicPaymentProgress({ stage: 'checking' });
    try {
      const saved = JSON.parse(localStorage.getItem(dynamicHistoryKey) || '[]');
      setDynamicPaymentHistory(Array.isArray(saved) ? saved.filter((r: FeedPaymentResult) => r.chainId === chainId && r.payer?.toLowerCase() === account?.toLowerCase()).slice(0, 20) : []);
    } catch { setDynamicPaymentHistory([]); }
    try {
      const pending = JSON.parse(localStorage.getItem(`${dynamicHistoryKey}:pending`) || 'null');
      if (pending?.quote?.chainId === chainId && pending.quote.payer?.toLowerCase() === account?.toLowerCase()
        && /^0x[0-9a-f]{64}$/i.test(pending.progress?.txHash || '') && ['pending', 'approval_pending'].includes(pending.progress.stage)) {
        const quote = { ...pending.quote, amount: BigInt(pending.quote.amount) };
        setDynamicPaymentQuote(quote); setDynamicPaymentInput(quote); setDynamicPaymentProgress(pending.progress); setDynamicPaymentOpen(true);
      }
    } catch { /* damaged local pending metadata is not a receipt */ }
  }, [account, chainId, provider, dynamicHistoryKey]);
  const [currentTime, setCurrentTime] = useState(() => Math.floor(Date.now() / 1000));
  const [chainTimeOffset, setChainTimeOffset] = useState(0);
  const orderReadStorageKey = useMemo(
    () => account ? `nst-order-read-versions:${chainId || 'unknown'}:${account.toLowerCase()}` : '',
    [account, chainId]
  );

  useEffect(() => {
    if (!orderReadStorageKey) {
      setReadOrderVersions({});
      return;
    }
    try {
      const saved = window.localStorage.getItem(orderReadStorageKey);
      setReadOrderVersions(saved ? JSON.parse(saved) : {});
    } catch {
      setReadOrderVersions({});
    }
  }, [orderReadStorageKey]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCurrentTime(Math.floor(Date.now() / 1000) + chainTimeOffset);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [chainTimeOffset]);

  useEffect(() => {
    let cancelled = false;
    const syncChainTime = async () => {
      try {
        const block = await readProvider.getBlock('latest');
        if (cancelled || !block) return;
        const offset = Number(block.timestamp || 0) - Math.floor(Date.now() / 1000);
        setChainTimeOffset(offset);
        setCurrentTime(Math.floor(Date.now() / 1000) + offset);
      } catch (err) {
        console.warn('Failed to sync chain time:', err);
      }
    };
    syncChainTime();
    return () => {
      cancelled = true;
    };
  }, [chainId, readProvider, refreshKey]);

  useEffect(() => {
    let cancelled = false;

    const loadClosingFeedDeadline = async () => {
      setInitialFeedRules(null);
      if (!chainId) {
        setClosingFeedDeadlineSeconds(DEFAULT_CLOSING_FEED_DEADLINE_SECONDS);
        return;
      }

      try {
        const addresses = getContractAddresses(chainId);
        if (!addresses.Config) {
          setClosingFeedDeadlineSeconds(DEFAULT_CLOSING_FEED_DEADLINE_SECONDS);
          return;
        }
        const config = new Contract(addresses.Config, ConfigABI, readProvider);
        const deadline = Number(await config.closingFeedDeadline());
        if (!cancelled) setClosingFeedDeadlineSeconds(deadline > 0 ? deadline : DEFAULT_CLOSING_FEED_DEADLINE_SECONDS);
        const rules = await readInitialFeedFinancialRules(addresses, readProvider);
        if (!cancelled) setInitialFeedRules(rules);
      } catch (err) {
        console.error('Failed to load closing feed deadline:', err);
        if (!cancelled) setClosingFeedDeadlineSeconds(DEFAULT_CLOSING_FEED_DEADLINE_SECONDS);
      }
    };

    loadClosingFeedDeadline();
    return () => {
      cancelled = true;
    };
  }, [chainId, readProvider, refreshKey]);

  useEffect(() => {
    const generation = ++ordersLoadGenerationRef.current;
    const accountKey = isConnected && account && chainId === targetChain.chainId
      ? `${chainId}:${account.toLowerCase()}`
      : '';
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    let incomplete = false;
    const isCurrentRequest = () => (
      ordersLoadGenerationRef.current === generation
      && activeOrdersAccountRef.current === accountKey
    );

    const load = async () => {
      if (!accountKey || !account) {
        activeOrdersAccountRef.current = '';
        baseOrdersReadyAccountRef.current = '';
        setBuyerOrders([]);
        setSellerOrders([]);
        setQuoteReadStateByOrder({});
        setManualRefreshing(false);
        setOrderListIncomplete(false);
        setLoading(false);
        return;
      }

      const accountChanged = activeOrdersAccountRef.current !== accountKey;
      activeOrdersAccountRef.current = accountKey;
      if (accountChanged) {
        if (lastOrdersWalletRef.current && lastOrdersWalletRef.current !== accountKey) setStatusFilter('all');
        lastOrdersWalletRef.current = accountKey;
        baseOrdersReadyAccountRef.current = '';
        setBuyerOrders([]);
        setSellerOrders([]);
        setQuoteReadStateByOrder({});
      }
      setLoading(true);
      deadlineTimer = setTimeout(() => {
        if (!isCurrentRequest()) return;
        // Do not let a timed-out generation fill the next wallet or restart scans.
        ++ordersLoadGenerationRef.current;
        setOrderListIncomplete(true);
        setManualRefreshing(false);
        setLoading(false);
      }, 45_000);

      const readOrdersSafely = async (
        ids: number[],
        side: 'buyer' | 'seller',
        onBatch?: (batch: any[]) => void,
      ) => {
        const failedIds: number[] = [];
        const orders: any[] = [];
        for (let start = 0; start < ids.length && isCurrentRequest(); start += SELLER_ORDER_READ_BATCH_SIZE) {
          const batchIds = ids.slice(start, start + SELLER_ORDER_READ_BATCH_SIZE);
          const results = await Promise.allSettled(batchIds.map(async (id) => {
            if (side === 'seller') return getOrder(Number(id), undefined, true, 'base');
            const order = await getBuyerOrderForDisplay(Number(id), accountKey);
            if (isCurrentRequest()) onBatch?.([order]);
            return order;
          }));
          if (!isCurrentRequest()) break;
          const batch: any[] = [];
          results.forEach((result, index) => {
            if (result.status === 'fulfilled') batch.push(result.value);
            else failedIds.push(Number(batchIds[index]));
          });
          orders.push(...batch);
          if (batch.length === 0) break;
          if (side === 'seller') onBatch?.(batch);
        }
        if (failedIds.length > 0) {
          incomplete = true;
          console.warn(`Skipped unreadable ${side} orders:`, failedIds);
        }
        return orders;
      };

      const loadBuyerBase = async () => {
        const buyerIds = [...new Set(await getBuyerOrders(true))].sort((a, b) => b - a);
        const rawBuyerById = new Map<number, any>();
        const publish = (batch: any[]) => {
          if (!isCurrentRequest()) return;
          const visibleBatch = batch.map(toPlainOrder).filter(order => {
            const buyer = String(readOrderField(order, 'buyer', 1) || ZERO_ADDRESS);
            return getOrderId(order) && isSameAddress(buyer, account) && toNumber(order.notionalUSDT) > 0 && !isLegacyActiveInquiryOrQuote(order);
          });
          visibleBatch.forEach(order => rawBuyerById.set(getOrderId(order), order));
          setBuyerOrders(previous => {
            const next = new Map(previous.map(order => [Number(order.orderId), order]));
            for (const order of visibleBatch) {
              const id = getOrderId(order), existing = next.get(id);
              const enriched = existing?.quotes ? { ...order, quotes: existing.quotes } : order;
              next.set(id, existing ? mergeBuyerOrderRead(existing, enriched) : enriched);
            }
            return [...next.values()];
          });
        };
        const rawBuyerData = await readOrdersSafely(buyerIds, 'buyer', publish);
        if (!isCurrentRequest()) return;
        if (rawBuyerData.length === buyerIds.length) {
          setBuyerOrders(previous => previous.filter(order => rawBuyerById.has(Number(order.orderId))));
        }
      };

      const loadSellerBase = async () => {
        let sellerIndexError: unknown;
        const newestSellerIds = getSellerOrders(true).then((ids) => [...new Set(ids)].sort((a, b) => b - a)).catch((err: unknown) => {
          sellerIndexError = err;
          return [];
        });
        if (!isCurrentRequest()) return;

        const directById = new Map<number, any>();
        const quotedById = new Map<number, any>();
        const publish = (batch: unknown[], byId: Map<number, any>) => {
          if (!isCurrentRequest()) return;
          const changedIds = batch.map(toPlainOrder)
            .filter((order) => !isLegacyActiveInquiryOrQuote(order))
            .map((order) => {
              const orderId = getOrderId(order);
              if (orderId) byId.set(orderId, order);
              return orderId;
            }).filter(Boolean);
          // Preserve the existing merge priority even when the reads finish in
          // the opposite order. Reconcile only records touched by this batch.
          const direct = changedIds.flatMap((id) => directById.has(id) ? [directById.get(id)] : []);
          const quoted = changedIds.flatMap((id) => quotedById.has(id) ? [quotedById.get(id)] : []);
          if (direct.length === 0 && quoted.length === 0) return;
          const fresh = mergeSellerOrderSnapshots(direct, quoted);
          setSellerOrders((previous) => mergeSellerOrderSnapshots(previous, fresh));
        };

        const results = await Promise.allSettled([
          getSellerQuotedOrders(newestSellerIds, (batch) => publish(batch, quotedById), isCurrentRequest),
          newestSellerIds.then((ids) => readOrdersSafely(ids, 'seller', (batch) => publish(batch, directById))),
        ]);
        if (results[0].status === 'rejected') throw results[0].reason;
        if (results[1].status === 'rejected') throw results[1].reason;
        if (results[0].value !== true) incomplete = true;
        if (sellerIndexError) throw sellerIndexError;
      };

      const baseResults = await Promise.allSettled([loadBuyerBase(), loadSellerBase()]);
      clearTimeout(deadlineTimer);
      baseResults.forEach((result) => {
        if (result.status === 'rejected') console.error('Failed to load base orders:', result.reason);
      });
      if (isCurrentRequest()) {
        const failed = incomplete || baseResults.some(result => result.status === 'rejected');
        baseOrdersReadyAccountRef.current = failed ? '' : accountKey;
        setOrderListIncomplete(failed);
        setManualRefreshing(false);
        setLoading(false);
      }
    };

    void load();
    return () => {
      clearTimeout(deadlineTimer);
      if (ordersLoadGenerationRef.current === generation) ++ordersLoadGenerationRef.current;
    };
  }, [account, chainId, getBuyerOrders, getBuyerOrderForDisplay, getOrder, getSellerOrders, getSellerQuotedOrders, isConnected, refreshKey, targetChain.chainId]);

  const buyerQuoteSession = isConnected && account && chainId === targetChain.chainId
    ? `${chainId}:${account.toLowerCase()}` : '';
  useEffect(() => {
    setBuyerQuoteManualPending({});
    if (!buyerQuoteSession || !account) return;
    const scheduler = createBuyerQuoteScheduler({
      isVisible: () => document.visibilityState !== 'hidden',
      read: async (orderId) => {
        const previousQuotes = buyerQuoteOrdersRef.current.find(order => getOrderId(order) === orderId)?.quotes;
        return { quotes: await getQuotesForOrder(orderId, true), previousQuotes };
      },
      onRead: (orderId, { quotes, previousQuotes }) => {
        if (activeOrdersAccountRef.current !== buyerQuoteSession) return;
        setBuyerOrders(previous => previous.map(order => (
          getOrderId(order) === orderId && isSameAddress(order.buyer, account)
          // A direct transaction preflight or confirmed receipt may have newer quote data.
          && order.quotes === previousQuotes ? { ...order, quotes } : order
        )));
        setQuoteReadStateByOrder(previous => previous[orderId] === 'ready' ? previous : { ...previous, [orderId]: 'ready' });
      },
      onError: (orderId, error) => {
        if (activeOrdersAccountRef.current !== buyerQuoteSession) return;
        console.warn(`Failed to load quotes for buyer order #${orderId}:`, error);
        setQuoteReadStateByOrder(previous => previous[orderId] === 'error' ? previous : { ...previous, [orderId]: 'error' });
      },
      onManualPending: (orderId, pending) => {
        if (activeOrdersAccountRef.current !== buyerQuoteSession) return;
        setBuyerQuoteManualPending(previous => {
          const next = { ...previous };
          if (pending) next[orderId] = true;
          else delete next[orderId];
          return next;
        });
      },
    });
    buyerQuoteSchedulerRef.current = scheduler;
    const timer = window.setInterval(scheduler.pump, 4_000);
    document.addEventListener('visibilitychange', scheduler.pump);
    return () => {
      scheduler.stop();
      buyerQuoteSchedulerRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', scheduler.pump);
    };
  }, [account, buyerQuoteSession, getQuotesForOrder]);

  useEffect(() => {
    buyerQuoteOrdersRef.current = buyerOrders;
    const candidates: BuyerQuoteCandidate[] = [];
    if (buyerQuoteSession && account) {
      for (const order of buyerOrders) {
        if (!isSameAddress(order.buyer, account)) continue;
        const orderId = getOrderId(order);
        const status = getStatusValue(order);
        if (isOpenBuyerQuotePhase(status)) {
          const deadline = getRfqDeadline(order);
          candidates.push({ orderId, cycle: 'inquiry', expiresAt: deadline ? (deadline - chainTimeOffset) * 1000 : 0 });
        } else if (status === ORDER_STATUS.WAITING_INITIAL_FEED || status === ORDER_STATUS.MATCHED) {
          candidates.push({ orderId, cycle: `accepted:${Number(order.matchedAt || 0)}`, expiresAt: 0 });
        }
      }
    }
    buyerQuoteSchedulerRef.current?.update(candidates);
    // A manual refresh wakes eligible reads without invalidating their independent snapshots.
  }, [account, buyerOrders, buyerQuoteSession, chainTimeOffset, getQuotesForOrder, refreshKey]);

  useEffect(() => {
    if (!isConnected || !account || chainId !== targetChain.chainId || loading) return;
    const key = `${chainId}:${account.toLowerCase()}`;
    if (!orderListIncomplete) { orderListAutoRetryRef.current = ''; return; }
    if (orderListAutoRetryRef.current === key) return;
    const timer = window.setTimeout(() => {
      if (activeOrdersAccountRef.current !== key) return;
      orderListAutoRetryRef.current = key;
      setRefreshKey(current => current + 1);
    }, 16_000); // Beyond the order-list RPC pool cooldown; one retry per failure episode.
    return () => window.clearTimeout(timer);
  }, [account, chainId, isConnected, loading, orderListIncomplete, targetChain.chainId]);

  const sourceOrders = useMemo(() => {
    if (!isConnected || !account || chainId !== targetChain.chainId || activeOrdersAccountRef.current !== `${chainId}:${account.toLowerCase()}`) return [];
    const byId = new Map<number, any>();
    [...buyerOrders, ...sellerOrders].forEach((order) => {
      const orderId = Number(order.orderId || 0);
      if (!orderId) return;
      const previousOrder = byId.get(orderId);
      byId.set(orderId, previousOrder ? mergeOrderSnapshot(previousOrder, order) : order);
    });
    return Array.from(byId.values());
  }, [account, buyerOrders, chainId, isConnected, sellerOrders, targetChain.chainId]);
  const sourceOrdersRef = useRef(sourceOrders);

  useEffect(() => {
    sourceOrdersRef.current = sourceOrders;
  }, [sourceOrders]);

  const sourceOrderIdsKey = useMemo(() => sourceOrders
    .map((order) => Number(order.orderId || 0))
    .filter(Boolean)
    .sort((a, b) => a - b)
    .join(','), [sourceOrders]);
  const returnedSingleNodeKey = useMemo(() => chainId !== 97 ? '' : Object.entries(feedRecordsByOrder)
    .flatMap(([orderId, records]) => records.filter(record => record.source === 'normal' && record.finalized
      && record.totalFeeders === 1 && record.submittedCount === 0 && !record.failureReason && toNumber(record.finalPrice) > 0)
      .map(record => `${orderId}:${record.requestId}`))
    .sort().join(','), [chainId, feedRecordsByOrder]);

  useEffect(() => {
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    if (!isConnected || !sourceOrderIdsKey) {
      setFeedEngineProfilesByOrder({});
      setSettledSingleNodeFeeds({});
      return;
    }

    const loadFeedEngineProfiles = async (force = false) => {
      try {
        const profiles = await getFeedEngineOrderProfiles(force);
        if (!cancelled) {
          const settled: SettledSingleNodeFeeds = chainId === 97 ? selectSettledSingleNodeFeeds(profiles) : {};
          setFeedEngineProfilesByOrder(selectInitialFeedProfilesByOrder(profiles));
          setSettledSingleNodeFeeds(settled);
          // Chain finalization can arrive before the FeedEngine settlement row.
          if (!force && returnedSingleNodeKey && returnedSingleNodeKey.split(',').some(key => !settled[key])) {
            retry = setTimeout(() => { void loadFeedEngineProfiles(true); }, 12_000);
          }
        }
      } catch (err) {
        console.warn('Failed to load FeedEngine quote currencies:', err);
      }
    };

    void loadFeedEngineProfiles();
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [chainId, isConnected, refreshKey, returnedSingleNodeKey, sourceOrderIdsKey]);

  const sellerFinalFeedGraceByOrder = useMemo(() => {
    const entries = Object.entries(feedRecordsByOrder).flatMap(([orderId, records]) => {
      const latestFailure = records
        .filter((record) => record.feedType === FEED_TYPE.FINAL && record.failureReason === 'seller_margin_insufficient')
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt)[0];
      return latestFailure?.createdAt
        ? [[Number(orderId), latestFailure.createdAt + 60 * 60] as const]
        : [];
    });
    return Object.fromEntries(entries);
  }, [feedRecordsByOrder]);

  useEffect(() => {
    const expiredQuote = sourceOrders.find((order) => {
      if (!order.sellerQuotePending || Number(order.quoteStatus ?? 0) !== 0) return false;
      const key = getSellerQuoteArchiveKey(order);
      return !expiredSellerQuoteRefreshKeys.has(key) && isSellerQuoteExpired(order, currentTime);
    });
    if (!expiredQuote) return;
    const key = getSellerQuoteArchiveKey(expiredQuote);
    setExpiredSellerQuoteRefreshKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setRefreshKey((prev) => prev + 1);
  }, [currentTime, expiredSellerQuoteRefreshKeys, sourceOrders]);

  const activeHoldingOrderIdsKey = useMemo(() => {
    return Array.from(
      new Set(
        sourceOrders
          .filter((order) => needsActiveHoldingReads(getStatusValue(order)))
          .map((order) => Number(order.orderId || 0))
          .filter(Boolean)
      )
    )
      .sort((a, b) => a - b)
      .join(',');
  }, [sourceOrders]);
  const exerciseFeedRoundsKey = useMemo(() => sourceOrders
    .filter(order => getStatusValue(order) === ORDER_STATUS.WAITING_FINAL_FEED)
    .map(order => `${Number(order.orderId)}:${Number(order.finalFeedRequestedAt || 0)}`).sort().join(','), [sourceOrders]);
  const holdingRiskDataKey = useMemo(() => sourceOrders
    .filter(order => needsActiveHoldingReads(getStatusValue(order)))
    .map(order => getHoldingRiskReadKey(order)).sort().join('~'), [sourceOrders]);

  const fundingOrderIdsKey = useMemo(() => {
    const ids = [...new Set(filterOrders(sourceOrders, statusFilter, currentTime, account)
      .filter(order => needsActiveHoldingReads(getStatusValue(order)) ||
        ([2, 8, 9, 10].includes(getStatusValue(order)) && toNumber(order.strikePrice) > 0))
      .map(order => Number(order.orderId || 0)).filter(Boolean))].sort((a, b) => b - a);
    if (selectedHoldingOrderId && ids.includes(selectedHoldingOrderId))
      return [selectedHoldingOrderId, ...ids.filter(id => id !== selectedHoldingOrderId)].slice(0, 12).join(',');
    return ids.slice(0, 12).join(',');
  }, [sourceOrders, statusFilter, account, selectedHoldingOrderId]);

  const waitingFeedOrderIdsKey = useMemo(() => {
    return Array.from(
      new Set(
        sourceOrders
          .filter((order) => {
            const status = getStatusValue(order);
            return (
              status === ORDER_STATUS.MATCHED ||
              status === ORDER_STATUS.WAITING_INITIAL_FEED ||
              status === ORDER_STATUS.WAITING_FINAL_FEED
            );
          })
          .map((order) => Number(order.orderId || 0))
          .filter(Boolean)
      )
    )
      .sort((a, b) => a - b)
      .join(',');
  }, [sourceOrders]);

  // A buyer card can still be on the open RFQ snapshot after acceptance (e.g.
  // another tab or a stale node response). Keep probing its order, not quotes.
  const buyerOpenOrderIdsKey = useMemo(() => sourceOrders
    .filter(order => !order.sellerQuotePending && isSameAddress(order.buyer, account) && isOpenBuyerQuotePhase(getStatusValue(order)))
    .map(order => Number(order.orderId || 0))
    .filter(Boolean)
    .sort((a, b) => a - b)
    .join(','), [account, sourceOrders]);

  useEffect(() => {
    if (!isConnected || !account || chainId !== targetChain.chainId || (!waitingFeedOrderIdsKey && !buyerOpenOrderIdsKey)) return;
    const accountKey = `${chainId}:${account.toLowerCase()}`;
    const waitingIds = waitingFeedOrderIdsKey.split(',').map(Number).filter(Boolean).reverse();
    const openIds = buyerOpenOrderIdsKey.split(',').map(Number).filter(Boolean).reverse();
    let cancelled = false, inFlight = false, waitingCursor = 0, openCursor = 0;

    const refreshWaitingOrders = async () => {
      if (
        cancelled
        || inFlight
        || document.visibilityState !== 'visible'
        || activeOrdersAccountRef.current !== accountKey
      ) return;

      inFlight = true;
      try {
        // Share the existing six-read budget; reserve space for both groups.
        const waiting = waitingIds.slice(waitingCursor, waitingCursor + (openIds.length ? 4 : 6));
        const open = openIds.slice(openCursor, openCursor + 6 - waiting.length);
        waitingCursor = waitingCursor + waiting.length >= waitingIds.length ? 0 : waitingCursor + waiting.length;
        openCursor = openCursor + open.length >= openIds.length ? 0 : openCursor + open.length;
        await Promise.allSettled([...waiting, ...open].map(async (orderId) => {
          const result = acceptedBuyerBlocks.current.has(`${accountKey}:${orderId}`)
            ? await getBuyerOrderForDisplay(orderId, accountKey) : await getOrder(orderId, undefined, true, 'display');
          if (cancelled || activeOrdersAccountRef.current !== accountKey) return;
          const fresh = toPlainOrder(result);
          if (Number(fresh?.orderId) !== orderId) return;

          // Publish independently of a slow sibling read and only to the
          // wallet's existing rows. Quote reads can finish or fail separately.
          if (isSameAddress(fresh.buyer, account)) {
            const existing = new Map([[orderId, fresh]]);
            setBuyerOrders(current => mergeSilentlyRefreshedOrders(current, existing));
          }
          setSellerOrders(current => current.some(row => Number(row.orderId) === orderId)
            ? mergeSellerOrderSnapshots(current, [fresh]) : current);
        }));
      } catch (err) {
        console.warn('Waiting Feed order refresh skipped:', err);
      } finally {
        inFlight = false;
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void refreshWaitingOrders();
    };
    const handleFocus = () => void refreshWaitingOrders();
    void refreshWaitingOrders();
    const timer = window.setInterval(() => void refreshWaitingOrders(), 5_000);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [account, buyerOpenOrderIdsKey, chainId, getBuyerOrderForDisplay, getOrder, isConnected, targetChain.chainId, waitingFeedOrderIdsKey]);

  const pendingSettlementOrderIdsKey = useMemo(() => {
    return Array.from(
      new Set(
        sourceOrders
          .filter((order) => getStatusValue(order) === ORDER_STATUS.PENDING_SETTLEMENT)
          .map((order) => Number(order.orderId || 0))
          .filter(Boolean)
      )
    )
      .sort((a, b) => a - b)
      .join(',');
  }, [sourceOrders]);

  const arbitrationOrderIdsKey = useMemo(() => {
    return Array.from(
      new Set(
        sourceOrders
          .filter((order) => getStatusValue(order) === ORDER_STATUS.ARBITRATION)
          .map((order) => Number(order.orderId || 0))
          .filter(Boolean)
      )
    )
      .sort((a, b) => a - b)
      .join(',');
  }, [sourceOrders]);

  useEffect(() => {
    let cancelled = false;

    const loadSettlementConfirmations = async () => {
      if (!isConnected || !pendingSettlementOrderIdsKey) {
        setSettlementConfirmationsByOrder({});
        return;
      }

      const orderIds = pendingSettlementOrderIdsKey.split(',').map(Number).filter(Boolean);
      if (orderIds.length === 0) {
        setSettlementConfirmationsByOrder({});
        return;
      }

      try {
        const entries = await Promise.all(
          Array.from(new Set(orderIds)).map(async (orderId) => {
            const confirmation = await getSettlementConfirmation(orderId);
            return [orderId, confirmation] as const;
          })
        );
        if (!cancelled) setSettlementConfirmationsByOrder(Object.fromEntries(entries));
      } catch (err) {
        console.error('Failed to load settlement confirmations:', err);
        if (!cancelled) setSettlementConfirmationsByOrder({});
      }
    };

    loadSettlementConfirmations();
    return () => {
      cancelled = true;
    };
  }, [getSettlementConfirmation, isConnected, pendingSettlementOrderIdsKey, refreshKey]);

  useEffect(() => {
    let cancelled = false;

    const loadSeatTopUps = async () => {
      if (!isConnected) {
        setSeatTopUpsByOrder({});
        return;
      }

      const orderIds = Array.from(
        new Set(
          sourceOrders
            .filter((order) => {
              const status = getStatusValue(order);
              return Number(order.sellerType || 0) === 1 && (status === ORDER_STATUS.PENDING_SETTLEMENT || status === ORDER_STATUS.ARBITRATION);
            })
            .map((order) => Number(order.orderId || 0))
            .filter(Boolean)
        )
      );

      if (orderIds.length === 0) {
        setSeatTopUpsByOrder({});
        return;
      }

      try {
        const entries = await Promise.all(orderIds.map(async (orderId) => [orderId, await getSeatSettlementTopUp(orderId)] as const));
        if (!cancelled) setSeatTopUpsByOrder(Object.fromEntries(entries));
      } catch (err) {
        console.error('Failed to load seat settlement top-ups:', err);
        if (!cancelled) setSeatTopUpsByOrder({});
      }
    };

    loadSeatTopUps();
    return () => {
      cancelled = true;
    };
  }, [getSeatSettlementTopUp, isConnected, refreshKey, sourceOrders]);

  useEffect(() => {
    let cancelled = false;

    const loadFeedEngineArbitrationCases = async () => {
      if (!isConnected || !arbitrationOrderIdsKey) {
        setFeedEngineArbitrationCasesByOrder({});
        return;
      }

      const orderIds = arbitrationOrderIdsKey.split(',').map(Number).filter(Boolean);
      if (orderIds.length === 0) {
        setFeedEngineArbitrationCasesByOrder({});
        return;
      }

      try {
        const entries = await Promise.all(
          orderIds.map(async (orderId) => {
            try {
              const status = await getNstArbitrationCaseStatus(orderId);
              return [orderId, status] as const;
            } catch (err) {
              console.warn(`Failed to load FeedEngine arbitration case for order ${orderId}:`, err);
              return [orderId, null] as const;
            }
          })
        );
        if (!cancelled) setFeedEngineArbitrationCasesByOrder(Object.fromEntries(entries));
      } catch (err) {
        console.error('Failed to load FeedEngine arbitration cases:', err);
        if (!cancelled) setFeedEngineArbitrationCasesByOrder({});
      }
    };

    loadFeedEngineArbitrationCases();
    return () => {
      cancelled = true;
    };
  }, [arbitrationOrderIdsKey, isConnected, refreshKey]);

  useEffect(() => {
    let cancelled = false;

    const loadFeedRecords = async () => {
      if (!isConnected || !chainId || !activeHoldingOrderIdsKey) {
        setFeedRecordsByOrder({});
        return;
      }

      const feedOrderIds = activeHoldingOrderIdsKey.split(',').map(Number).filter(Boolean);

      if (feedOrderIds.length === 0) {
        setFeedRecordsByOrder({});
        return;
      }

      try {
        const addresses = getContractAddresses(chainId);
        const feedAddress = addresses.FeedProtocol;
        const feedProtocol = feedAddress ? new Contract(feedAddress, FeedProtocolABI, readProvider) : null;
        const entries = await Promise.all(
          Array.from(new Set(feedOrderIds)).map(async (orderId) => {
            const order = sourceOrdersRef.current.find((item) => Number(item.orderId || 0) === orderId);
            const volumeBased = Number(order?.feedRule || 0) === 1;
            const requestIds = volumeBased ? [] : await getOrderFeedRequests(orderId);
            const volumeRequestIds = volumeBased ? await getOrderVolumeRequests(orderId) : [];
            const [requests, volumeRequests] = await Promise.all([
              Promise.all(requestIds.map((requestId) => getFeedRequest(requestId))),
              Promise.all(volumeRequestIds.map((requestId) => getVolumeRequest(requestId))),
            ]);
            const feeByTier = new Map<number, any>();
            if (feedProtocol) {
              await Promise.all(
                Array.from(new Set(requests.filter(Boolean).map((request: any) => Number(request?.tier || 0)))).map(async (tier) => {
                  try {
                    feeByTier.set(tier, await feedProtocol.getFeedFee(tier));
                  } catch {
                    feeByTier.set(tier, undefined);
                  }
                })
              );
            }
            const normalRecords: HoldingFeedRecord[] = requests
              .filter(Boolean)
              .map((request) => {
                const record = normalizeFeedRecord(request);
                return {
                  ...record,
                  feeAmount: feeByTier.get(record.tier),
                };
              })
              .filter((request) => request.requestId > 0);
            const volumeRecords: HoldingFeedRecord[] = volumeRequests
              .filter(Boolean)
              .map((request) => {
                return normalizeVolumeFeedRecord(request);
              })
              .filter((request) => request.requestId > 0);
            return [
              orderId,
              markTimeoutFinalFeedRecords([...normalRecords, ...volumeRecords]),
            ] as const;
          })
        );
        if (!cancelled) {
          setFeedRecordsByOrder(Object.fromEntries(entries) as Record<number, HoldingFeedRecord[]>);
        }
      } catch (err) {
        console.error('Failed to load holding feed records:', err);
        if (!cancelled) setFeedRecordsByOrder({});
      }
    };

    loadFeedRecords();
    return () => {
      cancelled = true;
    };
  }, [activeHoldingOrderIdsKey, chainId, exerciseFeedRoundsKey, getFeedRequest, getOrderFeedRequests, getOrderVolumeRequests, getVolumeRequest, isConnected, readProvider, refreshKey]);

  const retryOrderRisk = useCallback(async (orderId: number, options: { automatic?: boolean; expectedPrice?: bigint; minimumBlock?: number } = {}) => {
    const session = activeOrdersAccountRef.current, key = `${session}:${orderId}`;
    if (!isConnected || !chainId || riskRetryInFlight.current.has(key)) return false;
    riskRetryInFlight.current.add(key);
    const version = (riskRetryVersions.current[orderId] || 0) + 1;
    riskRetryVersions.current[orderId] = version;
    setRiskRefreshingByOrder(previous => ({ ...previous, [orderId]: true }));
    try {
      const { freshOrder, read } = await holdingRiskReader.read(orderId, Math.max(confirmedMarginBlock.current, options.minimumBlock || 0), true);
      if (activeOrdersAccountRef.current !== session || riskRetryVersions.current[orderId] !== version) return false;
      if (options.expectedPrice !== undefined && BigInt(freshOrder.lastFeedPrice || 0) !== options.expectedPrice) {
        throw Object.assign(new Error('喂价已回传，正在等待 NST 最新价格与风险快照同步。'), { code: 'DYNAMIC_FEED_NOT_SYNCED' });
      }
      const update = (previous: any[]) => previous.map(order => Number(order.orderId) === orderId ? mergeAuthoritativeOrderSnapshot(order, freshOrder) : order);
      setBuyerOrders(update); setSellerOrders(update);
      setRiskSnapshotsByOrder(previous => ({ ...previous, [orderId]: read }));
      if (!options.automatic) showToast('success', `订单 #${orderId} 风险状态已重读`);
      return true;
    } catch (error: any) {
      if (activeOrdersAccountRef.current !== session || riskRetryVersions.current[orderId] !== version) return false;
      setRiskSnapshotsByOrder(previous => ({ ...previous, [orderId]: { error: options.automatic
        ? `风险自动同步暂未完成（${error?.code || 'READ_FAILED'}），系统将继续重试；不影响卖方按链上持仓状态核验追加。`
        : `风险重读失败（${error?.code || 'READ_FAILED'}），请重试；不影响卖方按链上持仓状态核验追加。` } }));
      if (!options.automatic) showToast('error', '风险重读未成功，请稍后重试；资金流水状态不作为保证金风险依据。');
      return false;
    } finally {
      riskRetryInFlight.current.delete(key);
      if (activeOrdersAccountRef.current === session && riskRetryVersions.current[orderId] === version) setRiskRefreshingByOrder(previous => ({ ...previous, [orderId]: false }));
    }
  }, [chainId, holdingRiskReader, isConnected, showToast]);

  useEffect(() => {
    let cancelled = false;

    const loadRiskSnapshots = async () => {
      const readVersion = ++riskReadVersion.current;
      const retryVersions = { ...riskRetryVersions.current };
      if (!isConnected || !chainId || !activeHoldingOrderIdsKey) {
        setRiskSnapshotsByOrder({});
        return;
      }

      const orderIds = activeHoldingOrderIdsKey.split(',').map(Number).filter(Boolean);
      if (orderIds.length === 0) {
        setRiskSnapshotsByOrder({});
        return;
      }

      try {
        const results = await Promise.all(
          Array.from(new Set(orderIds)).map(async (orderId) => {
            try {
            const result = await holdingRiskReader.read(orderId, confirmedMarginBlock.current);
            return { orderId, ...result };
            } catch (error: any) {
              console.warn('Risk snapshot read failed for order', orderId, error?.code || error?.shortMessage || error?.message);
              return { orderId, freshOrder: null, read: { error: `链上风险读取失败（${error?.code || 'READ_FAILED'}），请重新读取；不据此推断已补款或正常。` } as HoldingRiskRead };
            }
          })
        );
        if (!cancelled && readVersion === riskReadVersion.current) {
          const currentResults = results.filter(result => (retryVersions[result.orderId] || 0) === (riskRetryVersions.current[result.orderId] || 0));
          const fresh = new Map(currentResults.filter(result => result.freshOrder).map(result => [result.orderId, result.freshOrder]));
          const update = (previous: any[]) => previous.map(order => fresh.has(Number(order.orderId))
            ? mergeAuthoritativeOrderSnapshot(order, fresh.get(Number(order.orderId))) : order);
          setBuyerOrders(update);
          setSellerOrders(update);
          setRiskSnapshotsByOrder(previous => ({ ...previous, ...Object.fromEntries(currentResults.map(result => [result.orderId, result.read])) }));
        }
      } catch (err) {
        console.error('Failed to load holding risk snapshots:', err);
        if (!cancelled && readVersion === riskReadVersion.current) {
          setRiskSnapshotsByOrder(Object.fromEntries(orderIds.map(id => [id, { error: '链上风险读取失败，请重新读取；旧数据不作为当前风险状态。' }])));
        }
      }
    };

    loadRiskSnapshots();
    return () => {
      cancelled = true;
    };
  }, [activeHoldingOrderIdsKey, holdingRiskDataKey, chainId, holdingRiskReader, isConnected, refreshKey]);

  useEffect(() => {
    const pending = Object.entries(pendingDynamicFeeds);
    if (!isConnected || !chainId || pending.length === 0) return;
    let cancelled = false;
    let inFlight = false;

    const pollDynamicFeeds = async () => {
      if (cancelled || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      const finished: number[] = [];
      try {
        const block = await withFeedReadTimeout(readProvider.getBlock('latest'), 8_000);
        if (cancelled || !block?.timestamp) return;
        for (const [key, pendingFeed] of pending) {
          const orderId = Number(key);
          try {
            const requestIds = pendingFeed.requestId ? [pendingFeed.requestId]
              : (pendingFeed.volumeBased ? await getOrderVolumeRequests(orderId) : await getOrderFeedRequests(orderId)).slice(-3).reverse();
            for (const requestId of requestIds) {
              const request = pendingFeed.volumeBased ? await getVolumeRequest(requestId) : await getFeedRequest(requestId);
              if (!matchesPendingDynamicFeed(orderId, pendingFeed, request)) continue;
              const completion = dynamicFeedCompletion(orderId, pendingFeed, request, block.timestamp * 1000);
              if (!completion) break;
              if (cancelled) return;
              const record = pendingFeed.volumeBased ? normalizeVolumeFeedRecord(request) : normalizeFeedRecord(request);
              setFeedRecordsByOrder(current => {
                const previous = current[orderId] || [];
                const old = previous.find(item => item.requestId === record.requestId && item.source === record.source);
                return { ...current, [orderId]: markTimeoutFinalFeedRecords([
                  ...previous.filter(item => item.requestId !== record.requestId || item.source !== record.source),
                  { ...record, feeAmount: old?.feeAmount ?? record.feeAmount },
                ]) };
              });
              // A finalized Feed request is not proof that NST has applied its callback.
              // Keep polling until the authoritative order and both risks share the new price.
              const synced = await retryOrderRisk(orderId, {
                automatic: true, minimumBlock: pendingFeed.minimumBlock,
                expectedPrice: completion.success ? completion.price : undefined,
              });
              if (!completion.success || synced) finished.push(orderId);
              break;
            }
          } catch (error) {
            console.warn('Dynamic feed risk sync deferred for order', orderId, error);
          }
        }
        if (!cancelled && finished.length > 0) {
          setPendingDynamicFeeds((current) => {
            const next = { ...current };
            for (const orderId of finished) if (next[orderId] === pendingDynamicFeeds[orderId]) delete next[orderId];
            return next;
          });
        }
      } catch (error) {
        console.warn('Dynamic feed status poll deferred:', error);
      } finally {
        inFlight = false;
      }
    };

    void pollDynamicFeeds();
    const sync = () => void pollDynamicFeeds();
    const timer = window.setInterval(sync, 4_000);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      cancelled = true; window.clearInterval(timer);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [account, chainId, getFeedRequest, getOrderFeedRequests, getOrderVolumeRequests, getVolumeRequest, isConnected, pendingDynamicFeeds, readProvider, retryOrderRisk]);

  useEffect(() => {
    let cancelled = false;

    const loadMarginRecords = async () => {
      if (!isConnected || !chainId) {
        setMarginRecordsByOrder({});
        setFeeRecordsByOrder({});
        setSettlementResultsByOrder({});
        setArbitrationCasesByOrder({});
        return;
      }

      const marginOrderIds = fundingOrderIdsKey.split(',').map(Number).filter(Boolean);

      if (marginOrderIds.length === 0) {
        return;
      }

      const addresses = getContractAddresses(chainId);
      if (!addresses.OptionsSettlement) {
        setMarginRecordsByOrder({});
        setFeeRecordsByOrder({});
        setSettlementResultsByOrder({});
        setArbitrationCasesByOrder({});
        return;
      }

      try {
        const settlement = new Contract(addresses.OptionsSettlement, OptionsSettlementABI, readProvider);
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 8_000);
        const ledgers: OrderFundingLedger[] = [];
        let rateLimited = false;
        try {
          for (let offset = 0; offset < marginOrderIds.length; offset += 3) {
            const batch = await Promise.all(marginOrderIds.slice(offset, offset + 3).map(async id => {
              try { return await getOrderFunding(id, chainId, controller.signal, 30_000); }
              catch (error: any) {
                if (error?.code === 'FUNDING_RATE_LIMIT') { if (!rateLimited) console.warn('资金流水限流，已暂停本轮请求；风险重读及追加核验独立进行。'); rateLimited = true; }
                else if (!controller.signal.aborted) console.warn(`资金流水 #${id} 暂未更新`, error);
                return undefined;
              }
            }));
            ledgers.push(...batch.filter((ledger): ledger is OrderFundingLedger => Boolean(ledger)));
            if (rateLimited || controller.signal.aborted) break;
          }
        } finally { window.clearTimeout(timeout); }
        if (cancelled || ledgers.length === 0) return;
        const indexedEvents = ledgers.flatMap(ledger => ledger.events.map(event => ({ ...event,
          args: Object.fromEntries(Object.entries(event.args).map(([key, value]) =>
            [key, /^\d+$/.test(String(value)) ? BigInt(value) : value])),
        })));
        const allMarginEvents = indexedEvents.filter(event => event.name === 'MarginChanged');
        const allSettledEvents = indexedEvents.filter(event => event.name === 'OrderSettled');
        const allArbitrationEvents = indexedEvents.filter(event => event.name === 'ArbitrationResolved');
        const allStatusEvents = indexedEvents.filter(event => event.name === 'OrderStatusChanged');
        const entries: (readonly [number, HoldingMarginRecord[], HoldingFeeRecord[], SettlementResultRecord | undefined, ArbitrationCaseRecord | undefined])[] = [];
        for (const ledger of ledgers) {
            const orderId = ledger.orderId;
            const order = sourceOrdersRef.current.find((item) => Number(item.orderId || 0) === orderId);
            const events = allMarginEvents.filter((event: any) => Number(event.args?.orderId || 0) === orderId);
            const settledEvents = allSettledEvents.filter((event: any) => Number(event.args?.orderId || 0) === orderId);
            const arbitrationEvents = allArbitrationEvents.filter((event: any) => Number(event.args?.orderId || 0) === orderId);
            const statusEvents = allStatusEvents.filter((event: any) => Number(event.args?.orderId || 0) === orderId);
            const records = events.reduce<HoldingMarginRecord[]>((acc, event: any) => {
                const args = event.args;
                if (!args) return acc;
                const changeType = String(args.changeType || '');
                const newAmount = args.newAmount || 0;
                acc.push({
                  orderId: Number(args.orderId || orderId),
                  actor: String(args.seller || ZERO_ADDRESS),
                  oldAmount: args.oldAmount || 0,
                  newAmount,
                  changeType,
                  buyerSide: isBuyerMarginChange(changeType),
                  currentMarginRateBp: calcMarginRecordRateBp(newAmount, order?.notionalUSDT),
                  timestamp: Number(args.timestamp || 0),
                  txHash: event.transactionHash,
                });
                return acc;
              }, []);
            const feeRecords = Object.assign(ledger.records.map(record => ({ ...record,
              amount: BigInt(record.amount),
            })), { ledger });
            const latestSettled = settledEvents.slice().sort((a: any, b: any) => b.blockNumber - a.blockNumber || b.index - a.index)[0] as any;
            const latestArbitration = arbitrationEvents.slice().sort((a: any, b: any) => b.blockNumber - a.blockNumber || b.index - a.index)[0] as any;
            const latestArbitrationStart = statusEvents
              .filter((event: any) => Number(event.args?.newStatus ?? -1) === ORDER_STATUS.ARBITRATION)
              .slice()
              .sort((a: any, b: any) => b.blockNumber - a.blockNumber || b.index - a.index)[0] as any;
            const shouldReadInitiator = Boolean(latestArbitrationStart?.args)
              || getStatusValue(order) === ORDER_STATUS.ARBITRATION;
            const initiator = shouldReadInitiator
              ? await settlement.arbitrationInitiator(orderId).catch(() => ZERO_ADDRESS)
              : ZERO_ADDRESS;
            const settlementResult = latestSettled?.args ? {
              orderId,
              buyerPayout: latestSettled.args.buyerPayout || 0,
              sellerPayout: latestSettled.args.sellerPayout || 0,
              settledAt: Number(latestSettled.args.timestamp || 0),
              txHash: latestSettled.transactionHash,
              arbitration: latestArbitration?.args ? {
                arbitrationId: String(latestArbitration.args.arbitrationId || ''),
                initiator: String(latestArbitration.args.initiator || ZERO_ADDRESS),
                originalPrice: latestArbitration.args.originalPrice || 0,
                arbitrationPrice: latestArbitration.args.arbitrationPrice || 0,
                resultChanged: Boolean(latestArbitration.args.resultChanged),
                initiatorReward: latestArbitration.args.initiatorReward || 0,
                timestamp: Number(latestArbitration.args.timestamp || 0),
                txHash: latestArbitration.transactionHash,
              } : undefined,
            } : undefined;
            const hasArbitrationCase = Boolean(latestArbitrationStart?.args) || !isSameAddress(String(initiator || ZERO_ADDRESS), ZERO_ADDRESS);
            const arbitrationCase = hasArbitrationCase ? {
              orderId,
              initiator: String(initiator || ZERO_ADDRESS),
              initiatedAt: Number(latestArbitrationStart?.args?.timestamp || order?.settledAt || 0),
              txHash: latestArbitrationStart?.transactionHash,
              reason: String(latestArbitrationStart?.args?.reason || ''),
            } : undefined;
            entries.push([orderId, records, feeRecords, settlementResult, arbitrationCase] as const);
        }
        if (!cancelled) {
          setMarginRecordsByOrder(prev => ({ ...prev, ...Object.fromEntries(entries.map(([orderId, records]) => [orderId, records])) }));
          setFeeRecordsByOrder(prev => ({ ...prev, ...Object.fromEntries(entries.map(([orderId, , feeRecords]) => [orderId, feeRecords])) }));
          setSettlementResultsByOrder(prev => ({ ...prev, ...Object.fromEntries(entries.filter((entry) => Boolean(entry[3])).map(([orderId, , , settlementResult]) => [orderId, settlementResult as SettlementResultRecord])) }));
          setArbitrationCasesByOrder(prev => ({ ...prev, ...Object.fromEntries(entries.filter((entry) => Boolean(entry[4])).map(([orderId, , , , arbitrationCase]) => [orderId, arbitrationCase as ArbitrationCaseRecord])) }));
        }
      } catch (err) {
        console.error('Failed to load indexed holding records:', err);
        // Preserve the last confirmed ledger during RPC/API failures.
      }
    };

    let loading = false;
    const load = async () => { if (loading) return; loading = true; try { await loadMarginRecords(); } finally { loading = false; } };
    void load();
    const timer = window.setInterval(() => void load(), 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [fundingOrderIdsKey, chainId, isConnected, readProvider, refreshKey]);

  const orders = useMemo(
    () => filterOrders(sourceOrders, statusFilter, currentTime, account)
      .slice()
      .sort((a, b) => Number(b.orderId) - Number(a.orderId)),
    [account, currentTime, sourceOrders, statusFilter]
  );

  const visibleHoldingOrders = useMemo(
    () => statusFilter === 'live'
      ? orders.filter((order) => holdingFilter === 'all' || getHoldingState(order,riskSnapshotsByOrder[Number(order.orderId)]).category === holdingFilter)
      : orders,
    [holdingFilter, orders, statusFilter,riskSnapshotsByOrder]
  );

  const effectiveSelectedHoldingOrderId = statusFilter === 'live'
    ? visibleHoldingOrders.some((order) => Number(order.orderId) === selectedHoldingOrderId)
      ? selectedHoldingOrderId
      : visibleHoldingOrders[0]
        ? Number(visibleHoldingOrders[0].orderId)
        : null
    : selectedHoldingOrderId;

  const displayedOrders = useMemo(
    () => statusFilter === 'live'
      ? visibleHoldingOrders.filter((order) => Number(order.orderId) === effectiveSelectedHoldingOrderId)
      : orders,
    [effectiveSelectedHoldingOrderId, orders, statusFilter, visibleHoldingOrders]
  );

  const automaticRiskOrderIdsKey = displayedOrders
    .filter(order => needsActiveHoldingReads(getStatusValue(order)))
    .map(order => Number(order.orderId)).filter(Boolean).join(',');
  useEffect(() => {
    if (!isConnected || !chainId || !automaticRiskOrderIdsKey) return;
    const ids = [...new Set(automaticRiskOrderIdsKey.split(',').map(Number))];
    let cancelled = false, inFlight = false, cursor = 0;
    const syncVisibleRisk = async () => {
      if (cancelled || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      try {
        // Catch other-party feeds and delayed keeper writes without refreshing funding/history.
        const batch = Array.from({ length: Math.min(2, ids.length) }, () => ids[cursor++ % ids.length]);
        await Promise.all(batch.map(id => retryOrderRisk(id, { automatic: true })));
      } finally { inFlight = false; }
    };
    const sync = () => void syncVisibleRisk();
    sync();
    const timer = window.setInterval(sync, 8_000);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      cancelled = true; window.clearInterval(timer);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [account, chainId, isConnected, automaticRiskOrderIdsKey, retryOrderRisk]);

  const sidebarHoldings = (statusFilter === 'live' ? visibleHoldingOrders
    : filterOrders(sourceOrders, 'live', currentTime, account)
      .filter(order => holdingFilter === 'all' || getHoldingState(order,riskSnapshotsByOrder[Number(order.orderId)]).category === holdingFilter))
    .slice()
    .sort((a, b) => Number(b.orderId) - Number(a.orderId));
  const showHoldingSidebar = statusFilter === 'live' || statusFilter === 'all';

  const isOrderUnread = useCallback(
    (order: any) => readOrderVersions[String(Number(order?.orderId || 0))] !== getOrderReadVersion(order),
    [readOrderVersions]
  );

  const markOrderRead = useCallback((order: any) => {
    const orderId = Number(order?.orderId || 0);
    if (!orderId) return;
    const version = getOrderReadVersion(order);
    setReadOrderVersions((current) => {
      if (current[String(orderId)] === version) return current;
      const next = { ...current, [String(orderId)]: version };
      if (orderReadStorageKey) {
        try {
          window.localStorage.setItem(orderReadStorageKey, JSON.stringify(next));
        } catch {
          // Local storage is optional; the current-page unread state still updates.
        }
      }
      return next;
    });
  }, [orderReadStorageKey]);

  const openOrderDetails = useCallback((order: any, origin: 'buyer' | 'seller') => {
    markOrderRead(order);
    setDetailTarget({ orderId: Number(order.orderId), origin });
  }, [markOrderRead]);

  const statusFilterOptionsWithCounts = useMemo(
    () => statusFilterOptions.map((option) => {
      if (option.value === 'all') return option;
      const count = filterOrders(sourceOrders, option.value, currentTime, account)
        .filter(isOrderUnread)
        .length;
      return { ...option, count };
    }),
    [account, currentTime, isOrderUnread, sourceOrders]
  );

  const detailOrder = useMemo(() => {
    if (detailTarget === null) return null;
    const source = detailTarget.origin === 'seller' ? sellerOrders : buyerOrders;
    const rawOrder = source.find((order) => Number(order.orderId) === detailTarget.orderId);
    return rawOrder ? normalizeOrderForDetail(rawOrder) : null;
  }, [buyerOrders, detailTarget, sellerOrders]);

  const activeStatusLabel = statusFilterOptions.find((item) => item.value === statusFilter)?.label || '全部';

  const refreshOrders = () => {
    setManualRefreshing(true);
    setCurrentTime(Math.floor(Date.now() / 1000) + chainTimeOffset);
    setRefreshKey((prev) => prev + 1);
  };

  const archiveSellerQuote = async (order: any) => {
    if (!canArchiveSellerQuote(order, currentTime)) {
      showToast('warning', '当前报价仍在待买方处理，暂不能归档。');
      return;
    }
    const quoteId = Number(order.quoteId || 0);
    if (!quoteId) {
      showToast('error', '缺少报价编号，无法归档。');
      return;
    }
    try {
      setWorkingOrderId(Number(order.orderId || 0));
      await archiveQuote(quoteId);
      showToast('success', '报价已归档到历史。');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.shortMessage || err?.message || '归档报价失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleStandardFeed = async (orderId: number, feedType: number, successText: string, guard?: {
    payer: string; beforeSubmit: () => Promise<void>; onReceipt: (receipt: TransactionReceipt | null) => void;
  }) => {
    try {
      setWorkingOrderId(orderId);
      const receipt = await requestFeed(orderId, feedType, FEED_TIER.TIER_5_3, guard);
      if (feedType === FEED_TYPE.DYNAMIC) {
        setPendingDynamicFeeds((current) => ({ ...current, [orderId]: { startedAt: Date.now(), volumeBased: false } }));
      }
      if (guard) guard.onReceipt(receipt);
      else showToast('success', successText);
      refreshOrders();
    } catch (err: any) {
      showToast(err instanceof SellerExerciseFeedError ? 'warning' : 'error', err?.reason || err?.message || '喂价请求失败');
      if (err instanceof SellerExerciseFeedError) refreshOrders();
    } finally {
      setWorkingOrderId(null);
    }
  };

  const openVbfModal = (orderId: number, feedType: number, exerciseTarget: ExerciseFeedTarget | null = null) => {
    setVbfExerciseTarget(exerciseTarget);
    setVbfOrderId(orderId);
    setVbfFeedType(feedType);
    setVbfSuggestedPrice('');
    setVbfEvidence('');
    setVbfModalOpen(true);
  };

  const handleInitialFeed = async (order: any) => {
    const orderId = Number(order.orderId);
    if (Number(order.feedRule || 0) === 1) {
      openVbfModal(orderId, FEED_TYPE.INITIAL);
      return;
    }
    await handleStandardFeed(orderId, FEED_TYPE.INITIAL, '已发起初始喂价');
  };

  const handleDynamicFeed = async (order: any) => {
    if (dynamicPaymentBusy.current || !provider || !account || !chainId) return;
    if (dynamicPaymentProgress.txHash && ['pending', 'approval_pending'].includes(dynamicPaymentProgress.stage)) {
      setDynamicPaymentOpen(true);
      return;
    }
    const addresses = getContractAddresses(chainId);
    const volume = Number(order.feedRule || 0) === 1;
    const input = { orderId: Number(order.orderId), chainId, payer: account, role: String(order.seller).toLowerCase() === account.toLowerCase() ? '卖方' : '买方',
      token: addresses.USDT, core: addresses.OptionsCore, spender: volume ? addresses.VolumeBasedFeed : addresses.FeedProtocol, volume, tier: FEED_TIER.TIER_5_3 };
    setDynamicPaymentInput(input); setDynamicPaymentOpen(true); setDynamicPaymentQuote(null); setDynamicPaymentConfirmation(null); setDynamicPaymentChoices([]);
    setVbfSuggestedPrice(''); setVbfEvidence('');
    await loadDynamicPaymentQuote(input);
  };

  const requireDynamicFeedAvailable = async (input: Pick<DynamicFeedQuote, 'orderId' | 'chainId' | 'volume' | 'spender'>, assertCurrent: () => void) => {
    const reader = dynamicFeedGateReader.current;
    if (!reader) throw Object.assign(Error('正在建立链上状态连接，请稍后查询原任务。'), { code: 'DYNAMIC_FEED_UNVERIFIED' });
    const { gate, provider: termsProvider } = await reader.read(input, pendingDynamicFeeds[input.orderId]?.minimumBlock ?? 0);
    assertCurrent();
    if (gate.state === 'ready') return termsProvider;
    const block = (message: string): never => { throw Object.assign(new Error(message), { code: 'DYNAMIC_FEED_BLOCKED' }); };
    if (gate.state === 'expiry-mark-required') return block(`原跟量喂价 #${gate.requestId} 已到截止时间，尚待链上标记失效；暂不开放新任务。`);
    if (gate.state === 'expired-unsealed') return block(`原动态喂价 #${gate.requestId} 已到截止时间，但链上迟到回传拦截尚未启用。为保留最新有效价格，暂不新建任务或扣费。`);
    const watch = () => setPendingDynamicFeeds(current => current[input.orderId]?.requestId === gate.requestId ? current : {
      ...current, [input.orderId]: { requestId: gate.requestId, startedAt: Date.now(), volumeBased: input.volume, minimumBlock: gate.blockNumber },
    });
    if (gate.state === 'sync') {
      const synced = await retryOrderRisk(input.orderId, { automatic: true, expectedPrice: gate.price, minimumBlock: gate.blockNumber });
      assertCurrent();
      if (!synced) {
        watch();
        return block(`原动态喂价 #${gate.requestId} 已回传，正在核对 NST 价格与风险。同步后再开放下一次。`);
      }
      return termsProvider;
    }
    watch();
    return block(pendingDynamicFeedMessage(gate, `${formatFullDateTime(gate.deadline)}（北京时间）`));
  };

  const loadDynamicPaymentQuote = async (input = dynamicPaymentInput) => {
    if (!input || !provider || dynamicPaymentBusy.current) return;
    const generation = ++dynamicPaymentGeneration.current;
    setDynamicPaymentProgress({ stage: 'checking' }); setDynamicPaymentQuote(null); setDynamicPaymentConfirmation(null); setDynamicPaymentChoices([]);
    const assertCurrent = () => {
      const session = dynamicWalletSession.current;
      if (generation !== dynamicPaymentGeneration.current || session.provider !== provider || session.chainId !== input.chainId || session.account?.toLowerCase() !== input.payer.toLowerCase()) throw Error('动态喂价会话已变更');
    };
    try {
      assertCurrent();
      const termsProvider = await requireDynamicFeedAvailable(input, assertCurrent);
      assertCurrent(); setDynamicPaymentProgress({ stage: 'reading' });
      const [quote, choices] = await withFeedReadTimeout(Promise.all([readDynamicFeedQuote(termsProvider, input), input.volume ? Promise.resolve([]) : readDynamicFeedChoices(termsProvider, input.chainId, input.spender)]));
      assertCurrent();
      setDynamicPaymentChoices(choices); setDynamicPaymentQuote(quote); setDynamicPaymentProgress({ stage: 'ready' });
    } catch (err: any) {
      try { assertCurrent(); } catch { return; }
      setDynamicPaymentProgress(err?.code === 'DYNAMIC_FEED_BLOCKED' ? { stage: 'blocked', error: err.message }
        : err?.code === 'DYNAMIC_FEED_UNVERIFIED' ? { stage: 'unverified', error: err.message }
        : { stage: 'error', error: '本次喂价费用读取失败，请稍后重新核验。尚未请求钱包。' });
    }
  };

  const completeDynamicPayment = (quote: DynamicFeedQuote, result: FeedPaymentResult) => {
    try { localStorage.removeItem(`nst-dynamic-feed-payments:${quote.chainId}:${quote.payer.toLowerCase()}:pending`); } catch { /* no storage */ }
    setDynamicPaymentProgress({ stage: 'success', txHash: result.txHash, result });
    setPendingDynamicFeeds((current) => ({ ...current, [quote.orderId]: {
      startedAt: Date.now(), volumeBased: quote.volume, requestId: Number(result.requestId), minimumBlock: result.blockNumber,
    } }));
    setDynamicPaymentHistory(current => {
      const updated = [result, ...current.filter(r => r.txHash !== result.txHash)].slice(0, 20);
      try { localStorage.setItem(`nst-dynamic-feed-payments:${quote.chainId}:${quote.payer.toLowerCase()}`, JSON.stringify(updated)); } catch { /* receipt remains visible */ }
      return updated;
    });
    refreshOrders();
  };

  const confirmDynamicPayment = async () => {
    if (!provider || !dynamicPaymentQuote || !dynamicPaymentConfirmation || dynamicPaymentBusy.current || dynamicPaymentProgress.txHash || dynamicPaymentProgress.stage !== 'ready') return;
    const confirmation = dynamicPaymentConfirmation, quote = confirmation.quote, generation = dynamicPaymentGeneration.current;
    try { assertSameQuote(quote, dynamicPaymentQuote); } catch (err: any) { setDynamicPaymentConfirmation(null); setDynamicPaymentProgress({ stage: 'error', error: err.message }); return; }
    setDynamicPaymentConfirmation(null);
    let latest: FeedPaymentProgress = { stage: 'preparing' };
    const assertSession = () => {
      const session = dynamicWalletSession.current;
      if (generation !== dynamicPaymentGeneration.current || session.account?.toLowerCase() !== quote.payer.toLowerCase() || session.chainId !== quote.chainId || session.provider !== provider) throw Error('钱包已切换，本次操作已停止。');
    };
    dynamicPaymentBusy.current = true; setWorkingOrderId(quote.orderId);
    try {
      const suggested = quote.volume ? { price: parseUnits(confirmation.price, 18), evidence: confirmation.evidence.trim() } : undefined;
      const result = await submitDynamicFeedPayment(provider, quote, suggested, state => {
        latest = state;
        try {
          const key = `nst-dynamic-feed-payments:${quote.chainId}:${quote.payer.toLowerCase()}:pending`;
          if (state.txHash) localStorage.setItem(key, JSON.stringify({ quote: { ...quote, amount: quote.amount.toString() }, progress: state }));
          else if (state.stage === 'error' || state.stage === 'preparing') localStorage.removeItem(key);
        } catch { /* keep the broadcast hash visible even without storage */ }
        if (generation === dynamicPaymentGeneration.current) setDynamicPaymentProgress(state);
      }, assertSession, async () => { await requireDynamicFeedAvailable(quote, assertSession); });
      assertSession(); completeDynamicPayment(quote, result);
    } catch (err: any) {
      if (generation === dynamicPaymentGeneration.current) {
        // A broadcast hash is retained: never offer blind resubmission after a timeout.
        if (!latest.txHash && err?.code === 'DYNAMIC_FEED_UNVERIFIED') {
          setDynamicPaymentQuote(null);
          setDynamicPaymentProgress({ stage: 'unverified', error: err.message });
        } else if (!latest.txHash && (err?.code === 'DYNAMIC_FEED_BLOCKED' || isDuplicateDynamicFeedError(err))) {
          setDynamicPaymentQuote(null);
          setDynamicPaymentProgress({ stage: 'blocked', error: err?.code === 'DYNAMIC_FEED_BLOCKED'
            ? err.message : '该订单已有动态喂价等待价格回传，买卖双方暂不能发起新任务。请查询原任务状态（不收费）。' });
        } else {
          setDynamicPaymentProgress({ ...latest, stage: latest.txHash ? latest.stage : 'error', error: err?.code === 'ACTION_REJECTED' ? '已取消钱包确认；服务费未扣除。' : '交易结果暂未核实，请查看交易状态；请勿重复提交。' });
        }
      }
    } finally { dynamicPaymentBusy.current = false; setWorkingOrderId(null); }
  };

  const checkDynamicPaymentReceipt = async () => {
    if (!provider || !dynamicPaymentQuote || !dynamicPaymentProgress.txHash || dynamicPaymentBusy.current) return;
    const quote = dynamicPaymentQuote, state = dynamicPaymentProgress, generation = dynamicPaymentGeneration.current;
    dynamicPaymentBusy.current = true;
    try {
      const receipt = await withFeedReadTimeout(provider.getTransactionReceipt(state.txHash!));
      if (generation !== dynamicPaymentGeneration.current) return;
      if (!receipt) { setDynamicPaymentProgress({ ...state, error: '链上尚未返回交易结果，请稍后查询，勿重复提交。' }); return; }
      if (Number(receipt.status) !== 1) {
        try { localStorage.removeItem(`${dynamicHistoryKey}:pending`); } catch { /* no storage */ }
        setDynamicPaymentProgress({ stage: 'error', error: `交易执行失败，服务费未扣除；Gas 以回执为准。交易 ${receipt.hash}` }); return;
      }
      if (state.stage === 'approval_pending') {
        try { localStorage.removeItem(`${dynamicHistoryKey}:pending`); } catch { /* no storage */ }
        setDynamicPaymentProgress({ stage: 'ready' }); return;
      }
      completeDynamicPayment(quote, parseDynamicFeedPayment(receipt, quote));
    } catch (err: any) {
      if (generation === dynamicPaymentGeneration.current) setDynamicPaymentProgress({ ...state, error: '交易结果暂未核实，请稍后重新查询；请勿重复提交。' });
    } finally { dynamicPaymentBusy.current = false; }
  };

  const handleExercise = async (order: any, bypassExerciseDelay = false) => {
    const orderId = Number(order.orderId);
    const reason = findExerciseReason(buyerExerciseReasons, buyerExerciseReasonByOrder[orderId] || defaultBuyerExerciseReason);
    if (reason.reasonType === '卖方违约') {
      try {
        setWorkingOrderId(orderId);
        await settleSellerDefault(orderId, false);
        showToast('success', `已按卖方违约规则结算：${reason.label}`);
        refreshOrders();
      } catch (err: any) {
        showToast('error', err?.reason || err?.message || '卖方违约结算失败');
      } finally {
        setWorkingOrderId(null);
      }
      return;
    }
    if (!bypassExerciseDelay && !getExerciseReady(order, currentTime)) {
      showToast('warning', getExerciseText(order, currentTime));
      return;
    }
    if (isMarginCallActive(order, currentTime)) {
      showToast('warning', '当前订单处于追保倒计时中，请先处理追保，再申请行权。');
      return;
    }
    try {
      setWorkingOrderId(orderId);
      await earlyExercise(orderId);
      showToast('success', `已提交提前行权请求：${reason.label}`);
      showToast('success', '等待卖方提交行权喂价');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '提前行权失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleAuthorizeInitialFeedFee = async (order: any) => {
    const orderId = Number(order.orderId);
    try {
      setWorkingOrderId(orderId);
      const result = await authorizeInitialFeedFee(Number(order.feedRule || 0));
      showToast('success', result.approvalSent ? '初始喂价费 1.5 USDT 已授权；发起喂价时才会扣款。' : '初始喂价费 1.5 USDT 已有授权；发起喂价时才会扣款。');
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '初始喂价费授权失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const verifyExerciseFeed = async (target: ExerciseFeedTarget) => {
    const verifyWallet = async () => {
      if (!provider || chainId !== targetChain.chainId || !isSameAddress(account, target.payer)) {
        throw new SellerExerciseFeedError(`请在目标网络使用该订单的${target.side === 'seller' ? '卖方' : '买方'}钱包。`);
      }
      const [walletChain, accounts] = await Promise.all([provider.send('eth_chainId', []), provider.send('eth_accounts', [])]);
      if (BigInt(walletChain) !== BigInt(targetChain.chainId) || !isSameAddress(accounts?.[0], target.payer)) {
        throw new SellerExerciseFeedError('钱包或网络已切换，请重新打开订单。');
      }
    };
    try {
      await withFeedReadTimeout((async () => {
        await verifyWallet();
        await readExerciseFeedOpportunity(readProvider, getContractAddresses(targetChain.chainId), target);
        await verifyWallet();
      })(), 10_000);
    } catch (err) {
      throw err instanceof SellerExerciseFeedError ? err : new SellerExerciseFeedError('暂未核实行权喂价状态，请稍后重试；未提交新的喂价请求。');
    }
  };

  const applyExerciseFeedReceipt = (target: ExerciseFeedTarget, transaction: TransactionReceipt | null) => {
    const addresses = getContractAddresses(targetChain.chainId);
    const task = exerciseFeedFromReceipt(transaction, target, target.volume ? addresses.VolumeBasedFeed : addresses.FeedProtocol);
    const session = dynamicWalletSession.current;
    if (session.chainId !== targetChain.chainId || session.provider !== provider || !isSameAddress(session.account, target.payer)) return;
    setConfirmedExerciseFeeds(previous => ({ ...previous, [target.orderId]: {
      ...task, source: target.volume ? 'volume' : 'normal', feedType: FEED_TYPE.FINAL,
      tier: FEED_TIER.TIER_5_3, deadline: 0, totalFeeders: 0, submittedCount: 0,
      finalized: Boolean(task.failureReason), finalPrice: 0, requester: target.payer,
    } }));
    if (task.failureReason) showToast('warning', `行权喂价 #${task.requestId} 未进入第三方喂价，请查看订单状态。`);
    else showToast('success', `行权喂价 #${task.requestId} 已创建，等待第三方喂价。`);
  };

  const startExerciseFeed = async (order: any, side: ExerciseFeedTarget['side']) => {
    if (exerciseFeedInFlight.current) return;
    const target = { orderId: Number(order.orderId), side, payer: String(order[side] || ''),
      requestedAt: Number(order.finalFeedRequestedAt || 0), volume: Number(order.feedRule || 0) === 1 };
    exerciseFeedInFlight.current = true;
    try {
      setWorkingOrderId(target.orderId);
      const beforeSubmit = () => verifyExerciseFeed(target);
      await beforeSubmit();
      if (target.volume) openVbfModal(target.orderId, FEED_TYPE.FINAL, target);
      else await handleStandardFeed(target.orderId, FEED_TYPE.FINAL, '', {
        payer: target.payer, beforeSubmit, onReceipt: receipt => applyExerciseFeedReceipt(target, receipt),
      });
    } catch (err) {
      showToast('warning', err instanceof SellerExerciseFeedError ? err.message : '暂未核实行权喂价状态，请稍后重试。');
      refreshOrders();
    } finally {
      exerciseFeedInFlight.current = false;
      setWorkingOrderId(null);
    }
  };

  const handleSellerExerciseFeed = async (order: any) => {
    const orderId = Number(order.orderId);
    if (getStatusValue(order) === ORDER_STATUS.WAITING_FINAL_FEED) {
      await startExerciseFeed(order, 'seller');
      return;
    }
    const reasons = getSellerExerciseReasons(order);
    const reason = findExerciseReason(reasons, sellerExerciseReasonByOrder[orderId] || reasons[0]?.value || '');
    if (!reason) {
      showToast('warning', '请选择行权喂价原因');
      return;
    }
    if (reason.reasonType === '卖方完全违约') {
      try {
        setWorkingOrderId(orderId);
        await settleSellerDefault(orderId, true);
        showToast('success', `已按卖方完全违约规则结算：${reason.label}`);
        refreshOrders();
      } catch (err: any) {
        showToast('error', err?.reason || err?.message || '卖方完全违约结算失败');
      } finally {
        setWorkingOrderId(null);
      }
      return;
    }
    if (isMarginCallActive(order, currentTime)) {
      showToast('warning', '当前订单处于追保倒计时中，请先处理追保，再发起行权喂价。');
      return;
    }
    if (Number(order.feedRule || 0) === 1) {
      openVbfModal(orderId, FEED_TYPE.FINAL);
      showToast('success', `已选择行权喂价原因：${reason.label}`);
      return;
    }
    await handleStandardFeed(orderId, FEED_TYPE.FINAL, `已发起行权喂价：${reason.label}`);
  };

  const handleSellerExerciseRequest = async (order: any) => {
    if (Number(order.contractStructure) === 0) {
      showToast('info', '期权买方无需缴纳保证金；请等待买方申请行权。');
      return;
    }
    const orderId = Number(order.orderId);
    try {
      setWorkingOrderId(orderId);
      await exerciseAfterBuyerMarginTimeout(orderId);
      showToast('success', '卖方行权申请已提交，请继续提交行权喂价');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.shortMessage || err?.message || '卖方行权申请失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleTimeoutFinalFeed = async (order: any) => {
    if (getStatusValue(order) === ORDER_STATUS.WAITING_FINAL_FEED) {
      await startExerciseFeed(order, 'buyer');
      return;
    }
    const orderId = Number(order.orderId);
    if (Number(order.feedRule || 0) === 1) {
      openVbfModal(orderId, FEED_TYPE.FINAL);
      showToast('success', '已进入超时喂价提交');
      return;
    }
    await handleStandardFeed(orderId, FEED_TYPE.FINAL, '已发起超时喂价');
  };

  const handleConfirmSettlement = async (order: any) => {
    const orderId = Number(order.orderId);
    try {
      setWorkingOrderId(orderId);
      await confirmSettlement(orderId);
      const latestConfirmation = await getSettlementConfirmation(orderId);
      setSettlementConfirmationsByOrder((prev) => ({ ...prev, [orderId]: latestConfirmation }));
      if (latestConfirmation.bothConfirmed) {
        await settleOrder(orderId);
        showToast('success', '双方已确认，订单已完成结算');
      } else {
        showToast('success', '结算确认已提交，等待对方确认');
      }
      setConfirmSettlementTarget(null);
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '确认结算失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleSeatTopUp = async (order: any) => {
    const orderId = Number(order.orderId);
    const topUp = seatTopUpsByOrder[orderId];
    const suggested = topUp?.remainingAmount ? formatUnits(topUp.remainingAmount, 18) : '';
    const amount = window.prompt('请输入本订单结算补足金额（USDT）', suggested);
    if (!amount || Number(amount) <= 0) return;

    try {
      setWorkingOrderId(orderId);
      await topUpSeatSettlement(orderId, amount);
      const latestTopUp = await getSeatSettlementTopUp(orderId);
      setSeatTopUpsByOrder((prev) => ({ ...prev, [orderId]: latestTopUp }));
      showToast('success', '订单结算补足已提交');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '订单结算补足失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const requestCancelOrder = (order: any, isSellerOrder: boolean) => {
    setCancelTarget({ order, isSellerOrder });
  };

  const openRequote = (order: any) => {
    const orderId = Number(order?.orderId || 0);
    const quoteExpired = isSellerQuoteExpired(order, currentTime);
    const orderExpired = isOpenOrderExpired(order, currentTime);
    if (!orderId || !canRequoteSellerQuote(order, { quoteExpired, orderExpired })) {
      showToast('warning', orderExpired ? '原买方询价已过期，不能重新报价。' : '该询价当前状态不允许重新报价，请刷新订单后重试。');
      return;
    }

    navigate(`/quote/${orderId}`, {
      state: {
        requote: {
          premiumRate: quoteRateInputFromBp(order.premiumRate),
          marginRate: quoteRateInputFromBp(order.marginRate),
          overnightRateBp: quoteRateInputFromBp(order.overnightRateBp, true),
          profitShareRate: quoteRateInputFromBp(order.profitShareRate, true),
          sellerAdditionalMarginRate: quoteRateInputFromBp(order.sellerAdditionalMarginRate, true),
          sellerMarginCallHours: order.sellerMarginCallDeadline
            ? String(Math.max(1, Math.round(Number(order.sellerMarginCallDeadline) / 3600)))
            : '12',
          sellerMaintenanceMarginRate: quoteRateInputFromBp(order.sellerMaintenanceMarginRate, true),
          sellerLiquidationMarginRate: quoteRateInputFromBp(order.sellerLiquidationMarginRate, true),
        },
      },
    });
  };

  const openArbitrationModal = (orderId: number) => {
    setArbitrationOrderId(orderId);
    setArbitrationType('final_price_dispute');
    setArbitrationReason('');
    setArbitrationEvidence('');
  };

  const verifyCancellationResult = async (result: CancellationOutcome) => {
    const version = ++cancellationReadVersion.current;
    const session = `${result.context.chainId}:${result.context.wallet.toLowerCase()}`;
    const current = () => version === cancellationReadVersion.current && cancellationSession.current === session;
    if (!current()) return;
    setCancelResult({ ...result, loading: true, feeError: undefined });
    const update = (patch: Partial<CancellationOutcome>) => {
      if (current()) setCancelResult(previous => previous?.receipt.hash === result.receipt.hash ? { ...previous, ...patch } : previous);
    };
    // Independent evidence reads: a missing fee index must not hide the refund.
    const decimals = result.decimals !== undefined ? Promise.resolve() : withFeedReadTimeout((async () => {
      if (Number((await readProvider.getNetwork()).chainId) !== result.context.chainId) throw Error('网络已变化，请重新核验');
      return Number(await new Contract(result.context.token, ['function decimals() view returns(uint8)'], readProvider).decimals());
    })(), 8_000).then(value => {
      if (!Number.isInteger(value) || value < 0 || value > 36) throw Error('USDT 精度读取异常');
      update({ decimals: value, ...(result.refund ? { refundError: undefined } : {}) });
    }).catch(() => update({ refundError: true }));
    const fees = result.serviceFee ? Promise.resolve() : (async () => {
      const indexed = await getOrderFunding(result.context.orderId, result.context.chainId, AbortSignal.timeout(3_000), 30_000).catch(() => undefined);
      if (!current()) return;
      const serviceFee = await readCancellationServiceFeeWithFallback(result.context, indexed, [targetChain.rpcUrl, ...targetChain.rpcFallbackUrls]);
      update({ serviceFee });
    })().catch(() => update({ feeError: true }));
    await Promise.all([decimals, fees]);
    update({ loading: false });
  };

  const showCancellationResult = (receipt: any, terms: any, kind: CancellationContext['kind'], latest: any, wallet: string, cancelledChain: number) => {
    if (!receipt || receipt.status !== 1) throw Error('取消交易尚未确认成功，请先查看钱包交易状态');
    if (cancellationSession.current !== `${cancelledChain}:${wallet.toLowerCase()}`) return;
    const addresses = getContractAddresses(cancelledChain);
    const context: CancellationContext = {
      orderId: Number(terms.orderId), quoteId: kind === 'quote' ? Number(terms.quoteId) : undefined,
      kind, chainId: cancelledChain, wallet, core: addresses.OptionsCore, vault: addresses.VaultManager, token: addresses.USDT,
      expectedMargin: BigInt((kind === 'quote' ? latest.marginAmount : kind === 'seller-order' ? latest.currentMargin : latest.buyerCurrentMargin) ?? -1),
      premiumReserve: kind === 'buyer-rfq' ? BigInt(latest.buyerPremiumReserve ?? -1) : 0n,
      createdAt: Number(latest.createdAt || 0),
    };
    const result: CancellationOutcome = { context, terms: { ...terms }, receipt, loading: true };
    try { result.refund = parseCancellationResult(receipt, context); }
    catch { result.refundError = true; }
    setCancelResult(result); setCancelTermsOpen(false);
    void verifyCancellationResult(result);
  };

  const handleCancelOrder = async () => {
    if (!cancelTarget || cancelSubmitInFlight.current || !account || !chainId) return;
    const { order, isSellerOrder } = cancelTarget;
    const orderId = Number(order.orderId);
    const wallet = account, cancelledChain = chainId;
    cancelSubmitInFlight.current = true;

    try {
      setWorkingOrderId(orderId);
      if (order.sellerQuotePending) {
        const quoteId = Number(order.quoteId || 0);
        if (!quoteId) {
          showToast('error', '缺少报价编号，无法取消报价。');
          setCancelTarget(null);
          return;
        }
        const latestQuotes = await getQuotesForOrder(orderId);
        const latestQuote = latestQuotes.find((quote: any) => Number(quote.quoteId || 0) === quoteId);
        if (!latestQuote || Number(latestQuote.status || 0) !== 0 || isSellerQuoteExpired({ ...order, quoteExpiresAt: latestQuote.expiresAt }, currentTime)) {
          showToast('error', '报价已处理或已过期，当前无法取消。页面已刷新最新状态。');
          setCancelTarget(null);
          refreshOrders();
          return;
        }
        const receipt = await cancelQuote(quoteId);
        showCancellationResult(receipt, { ...order, ...latestQuote, createdAt: order.createdAt, quoteCreatedAt: latestQuote.createdAt, sellerQuotePending: true }, 'quote', latestQuote, wallet, cancelledChain);
        showToast('success', '报价已取消');
        setCancelTarget(null);
        refreshOrders();
        return;
      }

      const latestOrder = await getOrder(orderId);
      if (!isCancelStillAvailable(latestOrder, isSellerOrder)) {
        showToast('error', '订单已成交或状态已变化，当前无法取消。页面已刷新最新状态。');
        setCancelTarget(null);
        refreshOrders();
        return;
      }

      const receipt = isSellerOrder ? await cancelSellerOrder(orderId) : await cancelBuyerRFQ(orderId);
      showCancellationResult(receipt, { ...order, ...latestOrder }, isSellerOrder ? 'seller-order' : 'buyer-rfq', latestOrder, wallet, cancelledChain);
      showToast('success', '订单已取消');
      setCancelTarget(null);
      refreshOrders();
    } catch (err: any) {
      const declined = err instanceof WalletSignatureCancelledError;
      showToast(declined ? 'info' : 'error', getCancelErrorMessage(err));
      setCancelTarget(null);
      if (!declined) refreshOrders();
    } finally {
      cancelSubmitInFlight.current = false;
      setWorkingOrderId(null);
    }
  };

  const handleAcceptQuote = async (order: any, quote: any) => {
    const orderId = Number(order.orderId);
    if (acceptInFlight.current || !account || chainId !== targetChain.chainId || !isOpenBuyerQuotePhase(getStatusValue(order))) return;
    if (isOpenOrderExpired(order, currentTime)) {
      showToast('error', '该询价单已过期，报价不可成交。');
      return;
    }
    const session = `${chainId}:${account.toLowerCase()}`;
    const isCurrentSession = () => activeOrdersAccountRef.current === session;
    const operationId = `accept:${session}`;
    if (!lockQuoteOperation(operationId)) {
      setAcceptProgress('已有接受报价请求尚待核实，请先检查 MetaMask 待处理请求和链上交易记录，勿重复提交。');
      return;
    }
    acceptInFlight.current = true;
    setAcceptRetry(null);
    let retainLock = false;
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    const progress = (message: string) => {
      if (slowTimer) clearTimeout(slowTimer);
      if (!isCurrentSession()) return;
      setAcceptProgress(`#${orderId} · ${message}`);
      if (message.startsWith('等待钱包') || message.startsWith('链上处理中')) {
        slowTimer = setTimeout(() => { if (isCurrentSession()) setAcceptProgress(`#${orderId} · ${message}。等待较久，请检查 MetaMask 或交易记录；当前请求仍有效，暂不重复发送。`); }, 30000);
      }
    };
    try {
      setWorkingOrderId(orderId);
      progress('正在准备交易：核对最新订单及报价');
      const [latestOrder, latestQuotes] = await prepareQuoteStep(Promise.all([
        getOrder(orderId),
        getQuotesForOrder(orderId),
      ]), '核对最新订单及报价');
      if (!isCurrentSession()) return;
      setBuyerOrders((previous) => previous.map((item) => (
        Number(item.orderId) === orderId ? { ...item, quotes: latestQuotes } : item
      )));
      const latestStatus = getStatusValue(latestOrder);
      if (latestStatus !== ORDER_STATUS.RFQ_CREATED && latestStatus !== ORDER_STATUS.QUOTING) {
        throw new Error('询价订单状态已变化，当前不能再接受报价。');
      }
      const latestQuote = latestQuotes.find((item: any) => Number(item.quoteId) === Number(quote.quoteId));
      if (!latestQuote || !isActiveQuote(latestQuote, Math.floor(Date.now() / 1000))) {
        throw new Error('该报价已被卖方取消、拒绝或已过期，不能接受；报价记录已刷新。');
      }
      const receipt = await acceptQuote(Number(latestQuote.quoteId), latestQuote.premiumAmount, latestOrder.notionalUSDT, latestOrder.buyerPremiumReserve, progress, orderId);
      if (!isCurrentSession()) return;
      if (receipt?.status !== 1) throw Object.assign(Error('接受报价回执尚未确认'), { outcomeUnknown: !receipt });
      const proof = readBuyerQuoteAcceptance(receipt, { core: getContractAddresses(chainId).OptionsCore, orderId, buyer: account, seller: latestQuote.seller });
      if (Number.isSafeInteger(receipt.blockNumber) && receipt.blockNumber > 0) {
        const key = `${session}:${orderId}`;
        acceptedBuyerBlocks.current.set(key, Math.max(receipt.blockNumber, acceptedBuyerBlocks.current.get(key) || 0));
      }
      if (proof) {
        setBuyerOrders(previous => previous.map(item => Number(item.orderId) === orderId && isSameAddress(item.buyer, account)
          ? applyBuyerQuoteAcceptance(item, latestQuote, proof) : item));
        progress('报价接受成功，待初始喂价；尚未正式成交');
        showToast('success', '已接受报价，等待初始喂价');
      } else {
        progress('接受报价交易已上链，正在核对订单状态');
      }
      refreshOrders();
    } catch (err: any) {
      retainLock = Boolean(err?.outcomeUnknown);
      if (!isCurrentSession()) return;
      progress(retainLock
        ? `交易结果待核实：${err?.message || '连接中断'}。请检查 MetaMask 待处理请求及交易记录，暂不重复发送。`
        : `操作未完成：${err?.message || '准备交易失败'}。可以重试，将重新校验报价状态。`);
      if (!retainLock) setAcceptRetry({ order, quote });
      showToast('error', err?.reason || err?.shortMessage || err?.message || '选择报价失败，请刷新订单后重试');
    } finally {
      if (slowTimer) clearTimeout(slowTimer);
      if (!retainLock) {
        unlockQuoteOperation(operationId);
        acceptInFlight.current = false;
        setWorkingOrderId(null);
      }
    }
  };

  const handleConfirmTradeAfterInitialFeed = async (order: any) => {
    const orderId = Number(order.orderId);
    try {
      assertInitialTradeDecision(order,currentTime);
      setWorkingOrderId(orderId);
      const receipt = await confirmTradeAfterInitialFeed(orderId);
      const transaction = parseOrderTradeTransaction(receipt);
      if (transaction) saveOrderTradeTransaction(chainId || 97, transaction);
      const confirmedHolding = promoteConfirmedOrderToHolding(order);
      const promoteExistingOrder = (current: any[]) => current.some((item) => Number(item.orderId) === orderId)
        ? current.map((item) => Number(item.orderId) === orderId ? mergeOrderSnapshot(item, confirmedHolding) : item)
        : current;
      setBuyerOrders(promoteExistingOrder);
      setSellerOrders(promoteExistingOrder);
      setSelectedHoldingOrderId(orderId);
      setStatusFilter('live');
      showToast('success', '卖方已确认锚定价格，订单正式成交并进入持仓');
    } catch (err: any) {
      showToast('error', err?.reason || err?.shortMessage || err?.message || '确认成交失败，请刷新订单后重试');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const answerInitialRejectionReview = (confirmed: boolean) => {
    const resolve = initialRejectionChoice.current;
    if (!resolve) return;
    initialRejectionChoice.current = null;
    setInitialRejectionReview(null);
    resolve(confirmed);
  };

  const handleRejectTradeAfterInitialFeed = async (order: any) => {
    if (!account || chainId !== targetChain.chainId || initialRejectionInFlight.current) return;
    const orderId = Number(order.orderId);
    const session = `${chainId}:${account.toLowerCase()}`;
    const version = initialRejectionVersion.current;
    const isCurrent = () => activeOrdersAccountRef.current === session && initialRejectionVersion.current === version;
    const readReview = async (): Promise<InitialRejectionReview> => {
      const [fresh, rules] = await prepareQuoteStep(Promise.all([
        getOrder(orderId), readInitialFeedFinancialRules(getContractAddresses(chainId), readProvider),
      ]), '读取拒绝成交的链上费用');
      if (Number(fresh.orderId) !== orderId || !isSameAddress(fresh.seller, account)) {
        throw new Error('请使用当前订单的卖方钱包，并刷新订单后重试。');
      }
      assertInitialTradeDecision(fresh, Math.floor(Date.now() / 1000) + chainTimeOffset);
      return {
        orderId,
        underlyingName: String(fresh.underlyingName || order.underlyingName || ''),
        underlyingCode: String(fresh.underlyingCode || order.underlyingCode || ''),
        decisionRound: [fresh.buyer, fresh.seller, fresh.matchedAt, fresh.sellerConfirmationExpiresAt, fresh.strikePrice, fresh.lastFeedPrice].map(String).join(':'),
        rateBp: rules.rejectionPenaltyRateBp,
        funds: calculateInitialPriceRejection(BigInt(fresh.currentMargin), BigInt(rules.rejectionPenaltyRateBp)),
      };
    };
    initialRejectionInFlight.current = true;
    try {
      assertInitialTradeDecision(order,currentTime);
      setWorkingOrderId(orderId);
      const review = await readReview();
      if (!isCurrent()) return;
      const confirmed = await new Promise<boolean>(resolve => {
        initialRejectionChoice.current = resolve;
        setInitialRejectionReview(review);
      });
      if (!confirmed || !isCurrent()) return;
      // The in-page review may have stayed open while the order or rules changed.
      const latest = await readReview();
      if (!isCurrent()) return;
      if (latest.decisionRound !== review.decisionRound || latest.funds.margin !== review.funds.margin || latest.rateBp !== review.rateBp) {
        showToast('warning', '订单状态或资金数据已更新，请重新打开确认窗口核对。');
        refreshOrders();
        return;
      }
      const receipt = await rejectTradeAfterInitialFeed(orderId);
      if (!isCurrent()) return;
      if (receipt?.status !== 1) throw new Error('拒绝成交结果待核实，请先查看钱包交易记录。');
      showToast('success', '已拒绝本次成交，资金和询价状态已按合约更新');
      refreshOrders();
    } catch (err: any) {
      if (isCurrent()) showToast('error', err?.reason || err?.shortMessage || err?.message || '拒绝成交失败，请刷新订单后重试');
    } finally {
      initialRejectionInFlight.current = false;
      setWorkingOrderId(current => current === orderId ? null : current);
    }
  };

  const handleCancelInitialFeedTimeout = async (order: any) => {
    const orderId = Number(order.orderId);
    const confirmed = window.confirm(
      '确认取消这笔初始喂价或卖方确认超时的交易？买方锁定期权费和双方保证金退回，不扣超时罚金。原喂价服务费独立结算，本次不会重新收取 Feed 服务费；另需网络 Gas。'
    );
    if (!confirmed) return;

    try {
      setWorkingOrderId(orderId);
      const addresses = getContractAddresses(chainId || TARGET_CHAIN_ID);
      const [fresh, block, rules] = await Promise.all([getOrder(orderId), readProvider.getBlock('latest'), readInitialFeedFinancialRules(addresses, readProvider)]);
      if (!block || !isInitialFeedTimeoutEligible(fresh, block.timestamp, rules.deadlineSeconds)) {
        throw new Error('订单已变更状态或尚未到达当前阶段的链上截止时间，请刷新订单');
      }
      await cancelOrderDueToFeedTimeout(orderId);
      showToast('success', '超时订单已取消，退款已按合约规则执行');
      refreshOrders();
    } catch (err: any) {
      showToast(err instanceof WalletSignatureCancelledError ? 'info' : 'error',
        err?.reason || err?.shortMessage || err?.message || '取消退款失败，请刷新后重试');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleRejectQuote = async (order: any, quote: any) => {
    const orderId = Number(order.orderId);
    if (isOpenOrderExpired(order, currentTime)) {
      showToast('error', '该询价单已过期，报价已失效。');
      return;
    }
    try {
      setWorkingOrderId(orderId);
      const receipt = await rejectQuote(Number(quote.quoteId));
      if (receipt?.status === 1 && activeOrdersAccountRef.current === buyerQuoteSession) {
        buyerQuoteSchedulerRef.current?.invalidate(orderId);
      }
      showToast('success', '已拒绝该卖方报价；询价继续有效，该卖方履约保证金已退回');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.shortMessage || err?.message || '拒绝报价失败，请刷新订单后重试');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const openMarginModal = async (orderId: number, action: 'add' | 'withdraw', side: 'buyer' | 'seller') => {
    const order = [...buyerOrders, ...sellerOrders].find((item) => Number(item.orderId) === orderId);
    if (!order || !hasMarginAccount(Number(order.contractStructure || 0), side)) return;
    if (getOrderSide(order, account) !== side || getStatusValue(order) !== ORDER_STATUS.LIVE) return;
    setMarginOrderId(orderId);
    setMarginAction(action);
    setMarginSide(side);
    setMarginAmount('');
    setMarginTarget(null); setMarginTargetError('');
    const version = ++marginTargetVersion.current;
    const session = activeOrdersAccountRef.current;
    setMarginModalOpen(true);
    if (action !== 'add' || side !== 'seller') { setMarginTargetLoading(false); return; }
    setMarginTargetLoading(true);
    try {
      const { freshOrder, read } = await holdingRiskReader.read(orderId, confirmedMarginBlock.current, true);
      if (version !== marginTargetVersion.current || session !== activeOrdersAccountRef.current) return;
      if (getStatusValue(freshOrder) !== ORDER_STATUS.LIVE || getOrderSide(freshOrder, account) !== 'seller') throw new Error('订单状态或卖方钱包已变化，请重新核对。');
      const target = getSellerMarginTarget(freshOrder);
      setMarginTarget(target); setMarginAmount(formatUnits(target.required, 18));
      const update = (previous: any[]) => previous.map(item => Number(item.orderId) === orderId ? mergeAuthoritativeOrderSnapshot(item, freshOrder) : item);
      setBuyerOrders(update); setSellerOrders(update);
      setRiskSnapshotsByOrder(previous => ({ ...previous, [orderId]: read }));
    } catch (error: any) {
      if (version === marginTargetVersion.current && session === activeOrdersAccountRef.current) setMarginTargetError(error?.message || '补足金额读取失败，请重新计算。');
    } finally {
      if (version === marginTargetVersion.current && session === activeOrdersAccountRef.current) setMarginTargetLoading(false);
    }
  };

  const marginOrder = [...buyerOrders, ...sellerOrders].find((item) => Number(item.orderId) === marginOrderId);
  const sellerTopUp = marginAction === 'add' && marginSide === 'seller';
  // An entered zero is an amount below the target, not an empty or incomplete input.
  let marginAmountWei: bigint | null = null;
  try { if (marginAmount && (sellerTopUp || /^\d+(\.\d*)?$/.test(marginAmount))) marginAmountWei = parseUnits(marginAmount, 18); } catch { /* Invalid format or precision is not submittable. */ }
  const marginAmountValid = marginAmountWei !== null && marginAmountWei > 0n && (!sellerTopUp || Boolean(marginTarget && !marginTargetLoading && !marginTargetError && marginAmountWei >= marginTarget.required));

  const handleMarginSubmit = async () => {
    if (!marginOrderId || !marginAmountValid || marginSubmitInFlight.current || !marginOrder
      || !hasMarginAccount(Number(marginOrder.contractStructure || 0), marginSide)
      || getOrderSide(marginOrder, account) !== marginSide || getStatusValue(marginOrder) !== ORDER_STATUS.LIVE) return;
    marginSubmitInFlight.current = true;
    const accountKey = `${chainId || targetChain.chainId}:${account?.toLowerCase()}`;
    try {
      setWorkingOrderId(marginOrderId);
      let receipt;
      if (marginAction === 'add') {
        if (marginSide === 'buyer') {
          receipt = await addBuyerMargin(marginOrderId, marginAmount);
        } else {
          receipt = await addMargin(marginOrderId, marginAmount);
        }
        showToast('success', '保证金已追加');
      } else {
        if (marginSide === 'buyer') {
          receipt = await withdrawBuyerExcessMargin(marginOrderId, marginAmount);
        } else {
          receipt = await withdrawExcessMargin(marginOrderId, marginAmount);
        }
        showToast('success', '超额保证金已提取');
      }
      setMarginModalOpen(false);
      invalidateOrderFunding(marginOrderId, chainId || targetChain.chainId);
      if (receipt?.blockNumber && activeOrdersAccountRef.current === accountKey) {
        confirmedMarginBlock.current = Math.max(confirmedMarginBlock.current, receipt.blockNumber);
        riskReadVersion.current += 1;
        try {
          const freshOrder = await getOrder(marginOrderId, receipt.blockNumber);
          if (activeOrdersAccountRef.current !== accountKey) return;
          const update = (previous: any[]) => previous.map((item) => Number(item.orderId) === marginOrderId
            ? mergeAuthoritativeOrderSnapshot(item, freshOrder) : item);
          setBuyerOrders(update);
          setSellerOrders(update);
          const readerAddress = getContractAddresses(chainId || targetChain.chainId).MarginRiskReader;
          if (readerAddress) {
            const reader = new Contract(readerAddress, MarginRiskReaderABI, readProvider);
            const [buyer, seller] = await Promise.all([
              reader.getMarginRiskSnapshot(marginOrderId, true, { blockTag: receipt.blockNumber }),
              reader.getMarginRiskSnapshot(marginOrderId, false, { blockTag: receipt.blockNumber }),
            ]);
            if (activeOrdersAccountRef.current === accountKey) {
              setRiskSnapshotsByOrder((previous) => ({ ...previous, [marginOrderId]: { buyer: normalizeRiskSnapshot(buyer, true), seller: normalizeRiskSnapshot(seller, false), orderKey: getHoldingRiskReadKey(freshOrder), blockNumber: receipt.blockNumber } }));
            }
          }
        } catch (syncError) {
          if (activeOrdersAccountRef.current === accountKey) {
            setRiskSnapshotsByOrder((previous) => ({ ...previous, [marginOrderId]: { error: '保证金操作已上链，风险读取失败；请重新读取，无需重复补款。' } }));
          }
          console.warn('Margin transaction confirmed; state synchronization will retry:', syncError);
          showToast('warning', '保证金操作已上链，最新状态同步中；无需重复提交。');
        }
      }
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '保证金操作失败');
    } finally {
      marginSubmitInFlight.current = false;
      setWorkingOrderId(null);
    }
  };

  const handleArbitration = async () => {
    if (!arbitrationOrderId) return;
    const order = [...buyerOrders, ...sellerOrders].find((item) => Number(item.orderId) === arbitrationOrderId);
    try {
      setWorkingOrderId(arbitrationOrderId);
      if (order && getStatusValue(order) === ORDER_STATUS.ARBITRATION) {
        await registerNstArbitrationCase({
          order,
          arbitrationType,
          arbitrationReason,
          supplementalEvidence: arbitrationEvidence,
        });
        const feedEngineCase = await getNstArbitrationCaseStatus(arbitrationOrderId).catch(() => null);
        setFeedEngineArbitrationCasesByOrder((prev) => ({ ...prev, [arbitrationOrderId]: feedEngineCase }));
        showToast('success', 'FeedEngine 仲裁案件已登记');
        setArbitrationOrderId(null);
        refreshOrders();
        return;
      }
      const receipt = await initiateArbitration(arbitrationOrderId);
      try {
        await registerNstArbitrationCase({
          order: order || { orderId: arbitrationOrderId },
          txHash: receipt?.hash || '',
          arbitrationType,
          arbitrationReason,
          supplementalEvidence: arbitrationEvidence,
        });
        const feedEngineCase = await getNstArbitrationCaseStatus(arbitrationOrderId).catch(() => null);
        setFeedEngineArbitrationCasesByOrder((prev) => ({ ...prev, [arbitrationOrderId]: feedEngineCase }));
        showToast('success', '仲裁申请已提交，FeedEngine 仲裁案件已登记');
      } catch (registerError: any) {
        showToast('warning', registerError?.message ? `链上仲裁已成功，订单已进入仲裁中；但 FeedEngine 登记失败：${registerError.message}` : '链上仲裁已成功，订单已进入仲裁中；但 FeedEngine 登记失败');
      }
      setArbitrationOrderId(null);
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '仲裁申请失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleVbfSubmit = async () => {
    if (!vbfOrderId || !vbfSuggestedPrice || !vbfEvidence.trim() || exerciseFeedInFlight.current) return;
    const target = vbfExerciseTarget;
    if (target) exerciseFeedInFlight.current = true;
    try {
      setWorkingOrderId(vbfOrderId);
      if (target) await verifyExerciseFeed(target);
      const receipt = await submitSuggestedPrice(vbfOrderId, vbfSuggestedPrice, vbfEvidence, vbfFeedType, vbfFeedType === FEED_TYPE.INITIAL, target?.payer);
      if (vbfFeedType === FEED_TYPE.DYNAMIC) {
        setPendingDynamicFeeds((current) => ({ ...current, [vbfOrderId]: { startedAt: Date.now(), volumeBased: true } }));
      }
      if (target) applyExerciseFeedReceipt(target, receipt);
      else showToast('success', '建议价格已提交至跟量成交喂价流程');
      setVbfModalOpen(false);
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '提交建议价格失败');
      if (err instanceof SellerExerciseFeedError) refreshOrders();
    } finally {
      if (target) exerciseFeedInFlight.current = false;
      setWorkingOrderId(null);
    }
  };

  const serializeOrderForRepublish = (order: any) => ({
    ...order,
    notionalUSDT: toNumber(order.notionalUSDT),
    premiumAmount: toNumber(order.premiumAmount),
    marginAmount: toNumber(order.marginAmount ?? order.initialMargin ?? order.currentMargin),
    initialMargin: toNumber(order.initialMargin),
    currentMargin: toNumber(order.currentMargin),
    buyerInitialMargin: toNumber(order.buyerInitialMargin),
    buyerCurrentMargin: toNumber(order.buyerCurrentMargin),
  });

  const getReissuedExpiry = (order: any) => {
    const originalDuration = Math.max(Number(order.expiryTimestamp || 0) - Number(order.createdAt || 0), 24 * 60 * 60);
    return Math.floor(Date.now() / 1000) + originalDuration;
  };

  const republishBuyerRFQ = async (order: any) => {
    const orderId = Number(order.orderId);
    if (isCancelStillAvailable(order, false) && !isOpenOrderExpired(order, currentTime)) {
      const confirmed = window.confirm('当前订单仍在有效期内。继续重新发布会先撤销原询价单，并使未成交卖方报价失效，然后进入编辑页。');
      if (!confirmed) return;
      try {
        setWorkingOrderId(orderId);
        await cancelBuyerRFQ(orderId);
        showToast('success', '原询价单已撤销，请确认新订单内容后发布。');
      } catch (err: any) {
        const declined = err instanceof WalletSignatureCancelledError;
        showToast(declined ? 'info' : 'error', getCancelErrorMessage(err));
        if (!declined) refreshOrders();
        return;
      } finally {
        setWorkingOrderId(null);
      }
    }
    navigate('/create-rfq', {
      state: {
        mode: 'republish-buyer-rfq',
        sourceOrder: serializeOrderForRepublish(order),
      },
    });
  };

  const republishSellerOrder = async (order: any) => {
    const orderId = Number(order.orderId);
    if (isCancelStillAvailable(order, true) && !isOpenOrderExpired(order, currentTime)) {
      const confirmed = window.confirm('当前主动报价订单仍在有效期内。继续重新发布会先撤销原公开报价，并从卖方大厅下架，然后进入编辑页。');
      if (!confirmed) return;
      try {
        setWorkingOrderId(orderId);
        await cancelSellerOrder(orderId);
        showToast('success', '原公开报价已撤销，请确认新报价内容后发布。');
      } catch (err: any) {
        const declined = err instanceof WalletSignatureCancelledError;
        showToast(declined ? 'info' : 'error', getCancelErrorMessage(err));
        if (!declined) refreshOrders();
        return;
      } finally {
        setWorkingOrderId(null);
      }
    }
    navigate('/create-seller-order', {
      state: {
        mode: 'republish-seller-order',
        sourceOrder: serializeOrderForRepublish(order),
      },
    });
  };

  const quickRepublishBuyerRFQ = async (order: any) => {
    if (Number(order.sellerType || 0) === 2) {
      await republishBuyerRFQ(order);
      return;
    }
    const orderId = Number(order.orderId);
    try {
      setWorkingOrderId(orderId);
      const assetCategory = resolveOrderAssetCategory(order, '');
      if (!assetCategory) {
        throw new Error('该历史订单未保存资产类别，请使用“重新发布”进入编辑页补充后再提交。');
      }
      await createBuyerRFQ({
        underlyingName: String(order.underlyingName || ''),
        underlyingCode: String(order.underlyingCode || ''),
        assetCategory,
        market: String(order.market || ''),
        country: String(order.country || ''),
        refPrice: String(order.refPrice || ''),
        direction: Number(order.direction || 0),
        notionalUSDT: parseUnits(String(toNumber(order.notionalUSDT)), 18),
        expiryTimestamp: getReissuedExpiry(order),
        maxPremiumRate: Number(order.maxPremiumRate || 0),
        buyerMarginRate: Number(order.buyerMarginRate || 0),
        buyerMaintenanceMarginRate: Number(order.buyerMaintenanceMarginRate || 0),
        buyerLiquidationMarginRate: Number(order.buyerLiquidationMarginRate || 0),
        buyerAdditionalMarginRate: Number(order.buyerAdditionalMarginRate || 0),
        buyerMarginCallDeadline: Number(order.buyerMarginCallDeadline || 0),
        buyerWithdrawableMarginRate: Number(order.buyerWithdrawableMarginRate || 0),
        buyerMaxOvernightRateBp: Number(order.buyerMaxOvernightRateBp || 0),
        minMarginRate: Number(order.minMarginRate || 0),
        sellerAdditionalMarginRate: Number(order.sellerAdditionalMarginRate || 0),
        sellerMarginCallDeadline: Number(order.sellerMarginCallDeadline || order.marginCallDeadline || 7200),
        sellerMaintenanceMarginRate: Number(order.sellerMaintenanceMarginRate || 0),
        sellerLiquidationMarginRate: Number(order.sellerLiquidationMarginRate || 0),
        sellerWithdrawableMarginRate: Number(order.sellerWithdrawableMarginRate || 0),
        settlementToken: String(order.settlementToken || ''),
        contractStructure: Number(order.contractStructure || 0),
        sellerType: Number(order.sellerType || 0),
        designatedSeller: String(order.designatedSeller || ZERO_ADDRESS),
        arbitrationWindow: Number(order.arbitrationWindow || 86400),
        marginCallDeadline: Number(order.marginCallDeadline || 7200),
        dividendAdjustment: Boolean(order.dividendAdjustment),
        exerciseDelay: Number(order.exerciseDelay ?? 1),
        liquidationRule: Number(order.liquidationRule || 0),
        consecutiveDays: Number(order.consecutiveDays || 0),
        dailyLimitPercent: Number(order.dailyLimitPercent || 0),
        feedRule: Number(order.feedRule || 0),
      });
      showToast('success', '已快捷发布新的询价订单');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.shortMessage || err?.message || '快捷发布询价失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const quickRepublishSellerOrder = async (order: any) => {
    const orderId = Number(order.orderId);
    try {
      setWorkingOrderId(orderId);
      await createSellerOrder({
        underlyingName: String(order.underlyingName || ''),
        underlyingCode: String(order.underlyingCode || ''),
        market: String(order.market || ''),
        country: String(order.country || ''),
        refPrice: String(order.refPrice || ''),
        direction: Number(order.direction || 0),
        notionalUSDT: parseUnits(String(toNumber(order.notionalUSDT)), 18),
        expiryTimestamp: getReissuedExpiry(order),
        premiumRate: Number(order.premiumRate || 0),
        marginAmount: parseUnits(String(toNumber(order.marginAmount ?? order.initialMargin ?? order.currentMargin)), 18),
        sellerAdditionalMarginRate: Number(order.sellerAdditionalMarginRate || 0),
        sellerMaintenanceMarginRate: Number(order.sellerMaintenanceMarginRate || 0),
        sellerLiquidationMarginRate: Number(order.sellerLiquidationMarginRate || 0),
        sellerWithdrawableMarginRate: Number(order.sellerWithdrawableMarginRate || 0),
        buyerMarginRate: Number(order.buyerMarginRate || 0),
        buyerMaintenanceMarginRate: Number(order.buyerMaintenanceMarginRate || 0),
        buyerLiquidationMarginRate: Number(order.buyerLiquidationMarginRate || 0),
        overnightRateBp: Number(order.overnightRateBp || 0),
        profitShareRate: Number(order.profitShareRate || 0),
        settlementToken: String(order.settlementToken || ''),
        contractStructure: Number(order.contractStructure || 0),
        liquidationRule: Number(order.liquidationRule || 0),
        consecutiveDays: Number(order.consecutiveDays || 0),
        dailyLimitPercent: Number(order.dailyLimitPercent || 0),
        arbitrationWindow: Number(order.arbitrationWindow || 86400),
        marginCallDeadline: Number(order.sellerMarginCallDeadline || order.marginCallDeadline || 7200),
        dividendAdjustment: Boolean(order.dividendAdjustment),
        exerciseDelay: Number(order.exerciseDelay ?? 1),
        feedRule: Number(order.feedRule || 0),
      });
      showToast('success', '已快捷发布新的公开报价');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.shortMessage || err?.message || '快捷发布报价失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const alertLink = useMemo(() => {
    const search = new URLSearchParams(location.search), id = Number(search.get('orderId')), linkChain = Number(search.get('chainId'));
    return Number.isSafeInteger(id) && id > 0 && [56,97].includes(linkChain) ? { orderId:id, chainId:linkChain, task:search.get('task')||'' } : null;
  }, [location.search]);
  const alertFocused = useRef('');
  useEffect(() => {
    if (!alertLink || alertLink.chainId !== chainId || !account) return;
    const key = `${account.toLowerCase()}:${alertLink.chainId}:${alertLink.orderId}`;
    if (alertFocused.current === key) return;
    const own = sourceOrders.find(order => Number(order.orderId) === alertLink.orderId);
    if (!own) return;
    setStatusFilter(Number(own.status) === ORDER_STATUS.LIVE ? 'live' : 'all');
    setSelectedHoldingOrderId(alertLink.orderId);
    const frame = requestAnimationFrame(() => {
      const node = document.querySelector(`.alert-order-${alertLink.orderId}`) || document.getElementById(`holding-order-${alertLink.orderId}`);
      if (node) { node.scrollIntoView({block:'start',behavior:'smooth'}); alertFocused.current = key; }
    });
    return () => cancelAnimationFrame(frame);
  }, [alertLink, account, chainId, sourceOrders, statusFilter]);

  if (!isConnected) {
    return (
      <div className="mx-auto max-w-4xl">
        <SectionCard>
          <div className="space-y-2 text-center">
            <div className="text-lg font-semibold text-foreground">请先连接钱包</div>
            <div className="text-sm text-muted-foreground">连接钱包后即可查看订单状态、发起喂价、追加保证金以及执行结算操作。</div>
          </div>
        </SectionCard>
      </div>
    );
  }

  if (chainId !== targetChain.chainId) {
    return <SectionCard><p role="status">请切换到 {targetChain.name} 后查看此网络的订单。</p></SectionCard>;
  }

  const arbitrationOrder = arbitrationOrderId === null
    ? null
    : [...buyerOrders, ...sellerOrders].find((item) => Number(item.orderId) === arbitrationOrderId) || null;
  const arbitrationOrderInChain = arbitrationOrder ? getStatusValue(arbitrationOrder) === ORDER_STATUS.ARBITRATION : false;
  const arbitrationFeed = arbitrationOrderId === null
    ? undefined
    : (feedRecordsByOrder[arbitrationOrderId] || [])
      .filter((record) => record.feedType === FEED_TYPE.FINAL)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
  const arbitrationSide = arbitrationOrder ? getOrderSide(arbitrationOrder, account) : 'buyer';
  const confirmSettlementLedger = confirmSettlementTarget ? calculatePendingSettlementLedger(confirmSettlementTarget, feeRecordsByOrder[Number(confirmSettlementTarget.orderId)] || []) : null;
  const confirmSettlementSide = confirmSettlementTarget ? getOrderSide(confirmSettlementTarget, account) : 'buyer';

  return (
    <div className={`mx-auto max-w-6xl space-y-6 ${statusFilter === 'inquiry' || statusFilter === 'quote' ? 'my-orders-template' : ''}`}>
      {acceptProgress && (workingOrderId !== null || acceptRetry) && <div role="status" aria-live="polite" className=" rounded-xl border border-primary/30 bg-card p-4 text-sm break-all shadow-lg">
        <p>{acceptProgress}</p>
        {acceptRetry && <ActionButton size="sm" onClick={() => handleAcceptQuote(acceptRetry.order, acceptRetry.quote)}>重新校验并重试</ActionButton>}
      </div>}
      <OrderDetailModal
        open={detailTarget !== null && detailOrder !== null}
        order={detailOrder}
        title={detailTarget?.origin === 'seller' ? '卖方报价订单详情' : '买方询价订单详情'}
        origin={detailTarget?.origin}
        onClose={() => setDetailTarget(null)}
      />

      <div className="sticky top-0 z-40 -mx-1 -mt-4 rounded-2xl border border-border/80 bg-background/95 px-3 py-3 shadow-[0_14px_32px_rgba(0,0,0,0.28)] backdrop-blur sm:px-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight text-foreground sm:text-3xl">我的订单 → {activeStatusLabel}</h1>
          </div>
        </div>
      </div>

      {alertLink && <div role="status" className="rounded-xl border border-primary/30 p-3 text-sm">{alertLink.chainId !== chainId ? `此提醒属于链 ${alertLink.chainId}，请先切换对应网络。` : !sourceOrders.some(order => Number(order.orderId) === alertLink.orderId) ? `正在定位订单 #${alertLink.orderId}；若当前钱包无此订单，请切换至交易相关钱包后刷新。` : `已定位订单 #${alertLink.orderId}。请核对最新链上状态，再手动确认需要的操作；不会自动签名或转账。`}</div>}
      {(alertLink?.chainId === chainId || statusFilter === 'live') && (alertLink?.orderId || effectiveSelectedHoldingOrderId) ? <OrderAlertsPanel orderId={alertLink?.orderId || effectiveSelectedHoldingOrderId!} chainId={chainId || TARGET_CHAIN_ID} /> : null}
      <SectionCard className="my-orders-filter-card">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="my-orders-scroll-hint" aria-hidden="true">← 左右滑动 · 查看更多状态 →</div>
          <PillTab
            options={statusFilterOptionsWithCounts}
            activeValue={statusFilter}
            onChange={(value) => setStatusFilter(value as StatusFilter)}
            className="my-orders-status-tabs w-full overflow-x-auto lg:w-auto"
          />
          <ActionButton variant="ghost" onClick={refreshOrders} disabled={manualRefreshing}>
            {manualRefreshing ? '刷新中...' : '刷新订单'}
          </ActionButton>
        </div>
      </SectionCard>

      {cancelResult && cancelResult.context.chainId === chainId && cancelResult.context.wallet.toLowerCase() === account?.toLowerCase() && <>
        <CancellationResultCard result={cancelResult} onRetry={() => { void verifyCancellationResult(cancelResult); }} onShowTerms={() => setCancelTermsOpen(true)} />
        <OrderDetailModal open={cancelTermsOpen} order={cancelResult.terms} origin={cancelResult.context.kind === 'buyer-rfq' ? 'buyer' : 'seller'} originalTermsOnly title="取消前原始条款（只读）" onClose={() => setCancelTermsOpen(false)} />
      </>}

      {(orderListIncomplete || loading && sourceOrders.length > 0) && (
        <div role="status" className="rounded-xl border border-amber-400/25 px-4 py-3 text-sm text-amber-200">
          {loading ? '正在同步链上订单，已读取的记录会先显示。' : sourceOrders.length > 0
            ? '部分订单暂未读取成功，已保留当前钱包已读取的记录。可点击「刷新订单」重试。'
            : '链上订单暂未读取成功，这不代表当前钱包没有订单。可点击「刷新订单」重试。'}
        </div>
      )}
      {(loading || manualRefreshing || Boolean(account && chainId === targetChain.chainId && activeOrdersAccountRef.current !== `${chainId}:${account.toLowerCase()}`)) && orders.length === 0 ? (
        <SectionCard>
          <div className="py-10 text-center text-sm text-muted-foreground">正在同步链上订单...</div>
        </SectionCard>
      ) : orders.length === 0 && orderListIncomplete ? null : orders.length === 0 ? (
        <EmptyState
          title="当前筛选下暂无订单"
          message={`当前钱包 ${formatShortAddress(account || undefined)} 在 ${targetChain.name} 下没有可展示订单。若订单是用其他钱包创建的，请切换到对应钱包后刷新。`}
          action={
            <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
              <Link to="/buyer-hall">
                <ActionButton className="w-full">进入买方大厅</ActionButton>
              </Link>
              <Link to="/seller-hall">
                <ActionButton className="w-full" variant="ghost">
                  进入卖方大厅
                </ActionButton>
              </Link>
            </div>
          }
        />
      ) : (
        <div className={showHoldingSidebar ? 'grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]' : 'space-y-4'}>
          {showHoldingSidebar ? (
            <aside className="min-w-0 lg:sticky lg:top-24" aria-label="持仓订单选择">
            <HoldingPortfolioSummary
              orders={sidebarHoldings}
              account={account}
              feeRecordsByOrder={feeRecordsByOrder}
              riskSnapshotsByOrder={riskSnapshotsByOrder}
              feedRecordsByOrder={feedRecordsByOrder}
              closingFeedDeadlineSeconds={closingFeedDeadlineSeconds}
              currentTime={currentTime}
              selectedOrderId={effectiveSelectedHoldingOrderId}
              holdingFilter={holdingFilter}
              compact={holdingListCompact}
              onSelectOrder={(orderId) => { setSelectedHoldingOrderId(orderId); setStatusFilter('live'); }}
              onFilterChange={setHoldingFilter}
              onToggleCompact={() => setHoldingListCompact((current) => !current)}
            />
            </aside>
          ) : null}
          <div className="min-w-0 space-y-4 my-orders-card-list">
          {statusFilter === 'live' && displayedOrders.length === 0 && <SectionCard>当前持仓筛选下暂无订单，请切换左侧筛选条件。</SectionCard>}
          {displayedOrders.map((sourceOrder) => {
            const order = { ...sourceOrder, quoteCurrency: getUnderlyingCurrency(sourceOrder, feedEngineProfilesByOrder[Number(sourceOrder.orderId)]?.quoteCurrency) };
            const orderId = Number(order.orderId);
            const status = getStatusValue(order);
            const orderUnread = isOrderUnread(order);
            const orderSide = getOrderSide(order, account);
            const pnl = calculatePnL(order, orderSide, feeRecordsByOrder[orderId] || []);
            const isSellerOrder = isSellerSideOrder(order, account);
            const canCancelOrder = isSellerOrder
              ? status === ORDER_STATUS.RFQ_CREATED
              : status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING;
            const busy = acceptInFlight.current || workingOrderId === orderId || feedLoading || vbfLoading;
            const rfqDeadline = getRfqDeadline(order);
            const openOrderExpired = isOpenOrderExpired(order, currentTime);
            const hasTerminalStatus =
              status === ORDER_STATUS.CANCELLED ||
              status === ORDER_STATUS.SETTLED ||
              status === ORDER_STATUS.LIQUIDATED;
            const statusBadgeValue = hasTerminalStatus
              ? getStatusLabel(status)
              : openOrderExpired
                ? 'EXPIRED'
                : getStatusLabel(status);
            const statusBadgeLabel =
              isSellerOrder && !order.sellerQuotePending
                ? getPublicSellerOrderStatus(order, currentTime)
                : hasTerminalStatus
                  ? getChineseOrderStatusLabel(status)
                  : openOrderExpired
                    ? '已过期'
                    : getChineseOrderStatusLabel(status);
            const activeQuotes = !isSellerOrder ? getActiveQuotes(order) : [];
            const displayQuotes = !isSellerOrder ? getDisplayQuotes(order) : [];
            const buyerQuoteRecords = splitBuyerQuoteRecords(displayQuotes, currentTime);
            const isBuyerInquiryOrder = !isSellerOrder && getPreTradeOrderTab(order, account) === 'inquiry';
            const buyerInquiryOpen = isOpenBuyerQuotePhase(status);
            // The inquiry stays open independently of any individual seller's quote status.
            const inquiryCountdownText = !buyerInquiryOpen ? null
              : !rfqDeadline ? '询价期限待核实'
              : openOrderExpired ? '询价已截止'
              : `询价倒计时 ${formatCountdownToTimestamp(rfqDeadline, currentTime).replace('分', ':').replace('秒', '')}`;
            const buyerInquiryExpanded = isBuyerInquiryOrder ? expandedBuyerInquiryIds[orderId] !== false : false;
            const isPublicSellerQuoteCard = isSellerOrder && !order.sellerQuotePending && statusFilter === 'quote';
            const publicSellerQuoteExpanded = isPublicSellerQuoteCard && expandedPublicSellerQuoteIds[orderId] !== false;
            const quoteCardKey = `${chainId || TARGET_CHAIN_ID}:${(account || '').toLowerCase()}:${orderId}`;
            const quoteCardExpanded = !collapsedQuoteCardIds[quoteCardKey];
            const quotingCard = Boolean(order.sellerQuotePending || isPublicSellerQuoteCard);
            const shortDirectionLabel = getDirectionLabel(order).replace(' Call', '').replace(' Put', '');
            const directionTone = shortDirectionLabel === '看涨' ? 'call' : 'put';
            const quoteSummaryItems = [
              { label: '方向', value: `卖出${getDirectionLabel(order)}` },
              { label: '名义本金', value: formatMoney(order.notionalUSDT) },
              { label: '报价时间', value: formatFullDateTime(order.quoteCreatedAt || order.quoteSubmittedAt || order.createdAt).slice(0, 16) },
              { label: '到期时间', value: formatFullDateTime(order.expiryTimestamp).slice(0, 16) },
            ];
            const initialFeedReady = hasInitialFeed(status);
            const awaitingInitialFeed = status === ORDER_STATUS.WAITING_INITIAL_FEED;
            const awaitingSellerConfirmation = status === ORDER_STATUS.MATCHED;
            const initialAnchorPrice = toNumber(order.lastFeedPrice || order.strikePrice);
            const initialAnchorPriceReady = awaitingSellerConfirmation && initialAnchorPrice > 0;
            const showPnL = initialFeedReady && getEffectiveFeedPrice(order) > 0;
            const showSellerQuoteSummary =
              isSellerOrder && (Number(order.premiumRate || 0) > 0 || Number(order.premiumAmount || 0) > 0);
            const sellerQuoteLabel = order.sellerQuotePending ? '针对买方报价' : '公开市场报价';
            const sellerQuoteExpanded = order.sellerQuotePending
              ? expandedSellerQuoteIds[orderId] !== false
              : false;
            const sellerQuoteDetailsOpen = Boolean(sellerQuoteDetailOpenIds[orderId]);
            const quoteCapacity = order.sellerQuotePending
              ? getActiveQuoteCapacity(order)
              : Math.min(5, activeQuotes.length);
            const visibleQuoteCapacity = Math.min(5, isBuyerInquiryOrder
              ? activeQuotes.length + (displayQuotes.some((quote: any) => Number(quote.status) === 1) ? 1 : 0)
              : Math.max(0, quoteCapacity));
            const buyerQuoteRead = getBuyerQuoteRead(quoteReadStateByOrder[orderId], Array.isArray(order.quotes), visibleQuoteCapacity);
            const sellerQuoteStatusLabel = getQuoteStatusLabel(order);
            const initialWindow=getInitialTradeWindow(order,currentTime,initialFeedRules?.deadlineSeconds??null);
            const sellerQuoteLifecycle = getSellerQuoteLifecycle(order,currentTime);
            const selectedSellerInitial = isSellerOrder && isSameAddress(order.seller, account)
              && (awaitingInitialFeed || awaitingSellerConfirmation)
              && (!order.sellerQuotePending || (order.onChainSeller ? isSameAddress(order.onChainSeller, account) : Number(order.quoteStatus) === 1));
            const sellerQuoteCountdownText = selectedSellerInitial && initialWindow.stage
              ? `${initialWindow.stage === 'confirmation' ? '卖方确认' : '初始喂价'}倒计时 ${initialWindowCountdown(initialWindow,currentTime)}`
              : inquiryCountdownText;
            const canSellerDecideInitial = selectedSellerInitial && initialAnchorPriceReady && initialWindow.canDecide;
            const feedEngineProfile = feedEngineProfilesByOrder[orderId];
            const initialFeedLedger = (feeRecordsByOrder[orderId] as (HoldingFeeRecord[] & { ledger?: OrderFundingLedger }) | undefined)?.ledger;
            const initialPriceProof = initialFeedLedger?.events.filter(event => event.source === 'core' && event.name === 'InitialFeedPriceReady'
              && Number(event.args.orderId) === orderId && Number(event.args.timestamp) >= Number(order.matchedAt || 0))
              .sort((a, b) => b.blockNumber - a.blockNumber || b.index - a.index)[0];
            const initialPriceSource = initialPriceProof
              ? initialFeedLedger?.events.some(event => event.transactionHash === initialPriceProof.transactionHash && event.source === 'feed') ? 'Feed 协议' : '链上初始价格'
              : '待核验';
            const initialFeedExpired =
              initialFeedRules !== null && isInitialFeedTimeoutEligible(order, currentTime, initialFeedRules.deadlineSeconds);
            const initialFeedExpiredAt = Number(order.initialFeedExpiresAt || 0) > 0
              ? Number(initialAnchorPriceReady ? order.sellerConfirmationExpiresAt : order.initialFeedExpiresAt)
              : initialFeedRules && Number(order.matchedAt) > 0 && !initialAnchorPriceReady
                ? Number(order.matchedAt) + initialFeedRules.deadlineSeconds : 0;
            const feedQuoteCurrency = order.quoteCurrency;
            const acceptedBuyerQuote = displayQuotes.find((quote: any) => Number(quote.status || 0) === 1);
            const matchedBuyerQuote = acceptedBuyerQuote && isSameAddress(acceptedBuyerQuote.seller, order.seller) ? acceptedBuyerQuote : undefined;
            const activeSellerQuoteExpired = Number(order.quoteStatus ?? 0) === 0 && isSellerQuoteExpired(order, currentTime);
            const activeRequoteTarget = order.sellerQuotePending && isConnected && chainId === targetChain.chainId
              ? buildActiveSellerRequote(order, {
                orderId, quoteId: order.quoteId, seller: order.seller, status: order.quoteStatus,
                expiresAt: order.quoteExpiresAt, archivedBySeller: order.archivedBySeller,
              }, account, targetChain.chainId, currentTime)
              : null;
            const sellerQuoteCanRequote = order.sellerQuotePending && canRequoteSellerQuote(order, {
              quoteExpired: activeSellerQuoteExpired,
              orderExpired: openOrderExpired,
            });
            const sellerQuoteChangeRows = order.sellerQuotePending ? getSubmittedSellerQuoteChangeRows(order) : [];
            const sellerQuoteAllChangeRows = order.sellerQuotePending ? getSubmittedSellerQuoteChangeRows(order, true) : [];
            const sellerQuoteArchiveEnabled = order.sellerQuotePending ? canArchiveSellerQuote(order, currentTime) : false;
            const buyerInquiryStatusLabel = buyerQuoteRead.state==='ready'
              ? getBuyerInquiryCollapsedStatus(order, quoteCapacity, currentTime) : buyerQuoteRead.title;
            const phaseLabel = isBuyerInquiryOrder && initialWindow.kind === 'expired'
              ? initialWindowTimeoutLabel(initialWindow)
              : getMyOrderPhaseLabel(order, isSellerOrder, currentTime);
            const sellerReasonOptions = getSellerExerciseReasons(order);
            const selectedBuyerReason = findExerciseReason(
              buyerExerciseReasons,
              buyerExerciseReasonByOrder[orderId] || defaultBuyerExerciseReason
            );
            const selectedSellerReason = findExerciseReason(
              sellerReasonOptions,
              sellerExerciseReasonByOrder[orderId] || sellerReasonOptions[0]?.value || ''
            );
            const holdingSnapshot = initialFeedReady
              ? buildHoldingSnapshot(
                  order,
                  account,
                  status,
                  pnl,
                  feedRecordsByOrder[orderId] || [],
                  marginRecordsByOrder[orderId] || [],
                  feeRecordsByOrder[orderId] || [],
                  riskSnapshotsByOrder[orderId],
                  sellerFinalFeedGraceByOrder[orderId] || 0,
                  closingFeedDeadlineSeconds,
                  currentTime
                )
              : null;

            return (
              <SectionCard
                key={orderId}
                className={`alert-order-${orderId} overflow-hidden ${order.sellerQuotePending || isBuyerInquiryOrder || isPublicSellerQuoteCard ? 'quote-order-card' : ''} ${sellerQuoteExpanded || buyerInquiryExpanded || publicSellerQuoteExpanded ? 'border-primary/60 shadow-[0_0_0_1px_rgba(16,185,129,0.22)]' : ''}`}
                title={
                  order.sellerQuotePending ? (
                    <QuoteOrderHeading title={<>{order.underlyingName}（{order.underlyingCode}）</>} number={<>{getMyOrderNumberText(orderId, false)}</>} tags={<><QuoteOrderTag tone="seller">
                              {getMyOrderTypeLabel(order, false)}
                            </QuoteOrderTag>
                            <QuoteOrderTag tone="structure">{getContractStructureLabel(order.contractStructure)}</QuoteOrderTag>
                            <QuoteOrderTag tone={directionTone}>{shortDirectionLabel}</QuoteOrderTag>
                            <QuoteOrderTag tone="status">
                              {selectedSellerInitial ? (initialWindow.kind === 'expired' ? initialWindowTimeoutLabel(initialWindow) : initialAnchorPriceReady ? '初始喂价已回传 · 待我方确认' : '订单已接受 · 待初始喂价') : activeSellerQuoteExpired ? '已过期' : (Number(order.quoteStatus ?? 0) <= 1 ? '报价中' : sellerQuoteStatusLabel)}
                            </QuoteOrderTag>
                            {sellerQuoteCountdownText && <span className="text-rose-400">{sellerQuoteCountdownText}</span>}</>}
 created={<>创建时间 {formatFullDateTime(order.createdAt)}（北京时间 UTC+8）</>} market={<>{order.underlyingCode} · {order.market} · {order.country} · #{orderId}</>}
 actions={<><button
                            type="button"
                            className="relative rounded-full border border-primary/50 bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-[0_0_18px_rgba(16,185,129,0.22)]"
                            onClick={(event) => {
                              event.stopPropagation();
                              openOrderDetails(order, 'seller');
                            }}
                          >
                            查看订单详情
                            {orderUnread ? <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-card bg-rose-500" aria-label="未查看订单详情" /> : null}
                          </button>
                          <button
                            type="button"
                            className="rounded-full border border-border bg-secondary/40 px-4 py-2 text-sm font-semibold text-foreground transition hover:border-rose-400/45 hover:bg-rose-400/10 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={busy || (!sellerQuoteCanRequote && !isSellerQuotePending(order, currentTime))}
                            onClick={(event) => {
                              event.stopPropagation();
                              sellerQuoteCanRequote ? openRequote(order) : requestCancelOrder(order, true);
                            }}
                          >
                            {sellerQuoteCanRequote ? '按原条件新报价' : '取消报价'}
                          </button>
                          {activeRequoteTarget && <button
                            type="button"
                            className="rounded-full border border-primary/50 bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={busy}
                            onClick={(event) => {
                              event.stopPropagation();
                              navigate('/buyer-hall', { state: { sellerRequote: activeRequoteTarget } });
                            }}
                          >重新报价</button>}
                          <button
                            type="button"
                            className="rounded-full border border-border bg-secondary/40 px-4 py-2 text-sm font-semibold text-foreground transition hover:border-primary/50 hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={busy || !sellerQuoteArchiveEnabled}
                            onClick={(event) => {
                              event.stopPropagation();
                              void archiveSellerQuote(order);
                            }}
                          >
                            归档历史
                          </button><QuoteCardToggle expanded={quoteCardExpanded} onToggle={() => setCollapsedQuoteCardIds((prev) => ({ ...prev, [quoteCardKey]: !prev[quoteCardKey] }))} /></>} />
                  ) : isBuyerInquiryOrder ? (
                    <QuoteOrderHeading title={<>{order.underlyingName}（{order.underlyingCode}）</>} number={<>{getMyOrderNumberText(orderId, false)}</>} tags={<><QuoteOrderTag tone="buyer">
                              {getMyOrderTypeLabel(order, false)}
                            </QuoteOrderTag>
                            <QuoteOrderTag tone="structure">{getContractStructureLabel(order.contractStructure)}</QuoteOrderTag>
                            <QuoteOrderTag tone={directionTone}>{shortDirectionLabel}</QuoteOrderTag>
                            <QuoteOrderTag tone="status" title={buyerInquiryOpen ? buyerInquiryStatusLabel : phaseLabel}>
                              {buyerInquiryOpen ? openOrderExpired ? '已过期' : '询价中' : phaseLabel}
                            </QuoteOrderTag>
                            {buyerInquiryOpen && <>
                              <span className="text-muted-foreground">报价容量 {buyerQuoteRead.capacity}</span>
                              {inquiryCountdownText && <span className="text-rose-400">{inquiryCountdownText}</span>}
                            </>}</>}
 created={<>创建时间 {formatFullDateTime(order.createdAt)}（北京时间 UTC+8）</>} market={<>{order.underlyingCode} · {order.market} · {order.country} · #{orderId}</>}
 actions={<><button
                            type="button"
                            className="relative rounded-full border border-primary/50 bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-[0_0_18px_rgba(16,185,129,0.22)]"
                            onClick={(event) => {
                              event.stopPropagation();
                              openOrderDetails(order, isSellerOrder ? 'seller' : 'buyer');
                            }}
                          >
                            查看订单详情
                            {orderUnread ? <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-card bg-rose-500" aria-label="未查看订单详情" /> : null}
                          </button>
                          {buyerInquiryOpen && <><button
                            type="button"
                            className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                              !openOrderExpired
                                ? 'border-border bg-secondary/40 text-foreground hover:border-rose-400/45 hover:bg-rose-400/10 hover:text-rose-200'
                                : 'cursor-not-allowed border-border bg-secondary/40 text-muted-foreground opacity-60'
                            }`}
                            disabled={openOrderExpired || busy}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (!openOrderExpired) requestCancelOrder(order, false);
                            }}
                          >
                            取消询价
                          </button>
                          <button
                            type="button"
                            className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                              openOrderExpired
                                ? 'border-primary/50 bg-primary px-4 py-2 text-primary-foreground shadow-[0_0_18px_rgba(16,185,129,0.22)]'
                                : 'cursor-not-allowed border-border bg-secondary/40 text-muted-foreground opacity-60'
                            }`}
                            disabled={!openOrderExpired || busy}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (openOrderExpired) requestCancelOrder(order, false);
                            }}
                          >
                            归档历史
                          </button></>}</>} />
                  ) : isPublicSellerQuoteCard ? (
                    <QuoteOrderHeading title={<>{order.underlyingName}（{order.underlyingCode}）</>} number={<>{getMyOrderNumberText(orderId, true)}</>} tags={<><QuoteOrderTag tone="seller">{getMyOrderTypeLabel(order, true)}</QuoteOrderTag>
                            <QuoteOrderTag tone="structure">{getContractStructureLabel(order.contractStructure)}</QuoteOrderTag>
                            <QuoteOrderTag tone={directionTone}>{shortDirectionLabel}</QuoteOrderTag>
                            <StatusBadge status={statusBadgeValue} customLabel={statusBadgeLabel} />
                            {rfqDeadline ? <span className="text-rose-400">倒计时 {openOrderExpired ? '已过期' : getRfqDeadlineText(order, currentTime).replace('剩余 ', '').replace('分', ':').replace('秒', '')}</span> : null}</>}
 created={<>创建时间 {formatFullDateTime(order.createdAt)}（北京时间 UTC+8）</>} market={<>{order.underlyingCode} · {order.market} · {order.country} · #{orderId}</>}
 actions={<><button type="button" className="relative rounded-full border border-primary/50 bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-[0_0_18px_rgba(16,185,129,0.22)]" onClick={(event) => { event.stopPropagation(); openOrderDetails(order, 'seller'); }}>
                            查看订单详情
                            {orderUnread ? <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-card bg-rose-500" aria-label="未查看订单详情" /> : null}
                          </button>
                          <button type="button" className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${canCancelOrder && !openOrderExpired ? 'border-border bg-secondary/40 text-foreground hover:border-rose-400/45 hover:bg-rose-400/10 hover:text-rose-200' : 'cursor-not-allowed border-border bg-secondary/40 text-muted-foreground opacity-60'}`} disabled={!canCancelOrder || openOrderExpired || busy} onClick={(event) => { event.stopPropagation(); requestCancelOrder(order, true); }}>取消报价</button>
                          <button type="button" className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${openOrderExpired && canCancelOrder ? 'border-primary/50 bg-primary text-primary-foreground shadow-[0_0_18px_rgba(16,185,129,0.22)]' : 'cursor-not-allowed border-border bg-secondary/40 text-muted-foreground opacity-60'}`} disabled={!openOrderExpired || !canCancelOrder || busy} onClick={(event) => { event.stopPropagation(); requestCancelOrder(order, true); }}>归档历史</button><QuoteCardToggle expanded={quoteCardExpanded} onToggle={() => setCollapsedQuoteCardIds((prev) => ({ ...prev, [quoteCardKey]: !prev[quoteCardKey] }))} /></>} />
                  ) : (
                    <div className="relative w-full pr-0 md:pr-36">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-lg font-semibold text-foreground">
                            {order.underlyingName}（{order.underlyingCode}）
                          </div>
                          <div className="mt-1 text-xs font-medium text-muted-foreground">
                            {getMyOrderNumberText(orderId, isSellerOrder)}
                          </div>
                          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
                            <span className={`rounded-full border px-2 py-1 ${isSellerOrder ? 'border-orange-400/35 bg-orange-400/10 text-orange-300' : 'border-sky-400/35 bg-sky-400/10 text-sky-300'}`}>
                              {getMyOrderTypeLabel(order, isSellerOrder)}
                            </span>
                            <span className="text-muted-foreground">{getContractStructureLabel(order.contractStructure)}</span>
                            <span className="text-muted-foreground">｜</span>
                            <span className="text-muted-foreground">{getDirectionLabel(order).replace(' Call', '').replace(' Put', '')}</span>
                            <StatusBadge
                              status={statusBadgeValue}
                              customLabel={statusBadgeLabel}
                            />
                            {isSellerOrder && !order.sellerQuotePending && rfqDeadline ? (
                              <span className="text-rose-400">倒计时 {openOrderExpired ? '已过期' : getRfqDeadlineText(order, currentTime).replace('剩余 ', '')}</span>
                            ) : null}
                          </div>
                          <div className="mt-3 text-xs text-muted-foreground">
                            创建时间 {formatFullDateTime(order.createdAt)}（北京时间 UTC+8）
                          </div>
                          <div className="mt-2 text-xs text-muted-foreground">
                            {order.underlyingCode} · {order.market} · {order.country} · #{orderId}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="relative shrink-0 rounded-full border border-primary/50 bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-[0_0_18px_rgba(16,185,129,0.22)] md:absolute md:right-0 md:top-0"
                          onClick={(event) => {
                            event.stopPropagation();
                            openOrderDetails(order, isSellerOrder ? 'seller' : 'buyer');
                          }}
                        >
                          查看订单详情
                          {orderUnread ? <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-card bg-rose-500" aria-label="未查看订单详情" /> : null}
                        </button>
                      </div>
                      {showSellerQuoteSummary ? (
                        <div className="mt-3 inline-flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-400/10 px-3 py-2 text-xs shadow-[0_0_18px_rgba(52,211,153,0.12)]">
                          <span className="text-emerald-300">{sellerQuoteLabel}</span>
                          <span className="font-semibold text-foreground">{formatPercentFromBp(order.premiumRate)}</span>
                          <span className="text-muted-foreground">/</span>
                          <span className="font-semibold text-emerald-200">{formatMoney(order.premiumAmount)}</span>
                        </div>
                      ) : null}
                    </div>
                  )
                }
                action={null}
              >
                <div className="space-y-4">
                  {selectedSellerInitial && <div role="status" className={`rounded-lg border px-3 py-2 text-sm ${initialWindow.kind==='expired'?'border-amber-400/40 bg-amber-400/10 text-amber-200':'border-primary/35 bg-primary/10 text-foreground'}`}>
                    <div className="font-semibold">{initialWindow.kind==='expired' ? `${initialWindowTimeoutLabel(initialWindow)}，等待链上处理` : initialAnchorPriceReady ? '初始喂价已回传 · 待我方确认' : '买方已接受 · 等待初始喂价回传'}</div>
                    {initialAnchorPriceReady && <div className="mt-1 text-xs">初始价格：{formatFeedPriceWithCurrency(initialAnchorPrice, feedQuoteCurrency)}</div>}
                    {initialWindow.kind==='loading' && <div className="mt-1 text-xs text-amber-200">{initialAnchorPriceReady ? '正在核验卖方确认期限，核验后才可确认或拒绝。' : '正在核验初始喂价期限。'}</div>}
                    {initialWindow.deadline && <div className="mt-1 text-xs">{initialWindow.stage==='confirmation'?'卖方确认':'初始喂价'}截止：{formatFullDateTime(initialWindow.deadline)}（北京时间）</div>}
                  </div>}
                  {!quotingCard && !isBuyerInquiryOrder ? <OrderProgressPanel order={order} side={isSellerOrder ? 'seller' : 'buyer'} now={currentTime} initialFeedDeadlineSeconds={initialFeedRules?.deadlineSeconds ?? null} /> : null}
                  {order.sellerQuotePending ? (
                    <QuoteCardDetails expanded={quoteCardExpanded} items={quoteSummaryItems}>
                  
                      <button type="button" className="quote-module-bar" aria-expanded={sellerQuoteExpanded}
                        onClick={() => setExpandedSellerQuoteIds((prev) => ({ ...prev, [orderId]: prev[orderId] === false }))}>
                        <span className="quote-own-heading">我方报价（卖方）{order.quoteId ? ` #${order.quoteId}` : null}<small>我方报价时间：{formatFullDateTime(order.quoteCreatedAt || order.quoteSubmittedAt || order.createdAt).slice(0, 16)}</small></span>
                        <small>
                          {Number(order.quoteStatus) === 1 ? <span className="quote-own-decision">买方已处理 · 选择成交</span>
                            : Number(order.quoteStatus) === 2 ? <span className="quote-rejected">买方已拒绝报价</span>
                            : Number(order.quoteStatus) === 4 ? <span className="quote-cancelled">我方已取消报价</span>
                            : activeSellerQuoteExpired || Number(order.quoteStatus) === 3 ? <span className="quote-expired">报价已过期</span> : null}
                          <QuoteIcon name="caret" />
                        </small>
                      </button>

                      {sellerQuoteExpanded ? (
                        <>
                      <QuoteSellerTerms items={getSubmittedSellerQuoteSummaryItems(order)} action={<button type="button" onClick={() => setSellerQuoteDetailOpenIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }))}>{sellerQuoteDetailsOpen ? '收起参数详情' : '更改参数详情'}</button>} />


                      {sellerQuoteDetailsOpen ? <div className="rounded-xl border border-border/80 bg-secondary/15">
                        <div className="border-b border-border/70 px-4 py-2.5 text-sm font-semibold text-foreground">参数对比</div>
                        <div>
                          <div className="grid grid-cols-[1fr_0.8fr_0.9fr_0.55fr] border-b border-border/60 px-3 py-1.5 text-[11px] text-muted-foreground sm:text-xs">
                            <span>参数</span><span>买方原始要求</span><span>卖方报价修改值</span><span>状态</span>
                          </div>
                          {sellerQuoteChangeRows.length > 0 ? (
                            sellerQuoteChangeRows.map((row) => (
                              <SubmittedQuoteChangeRow key={row.label} label={row.label} original={row.original} changed={row.changed} modified={row.modified} />
                            ))
                          ) : (
                            <div className="px-3 py-3 text-xs text-muted-foreground">暂无修改参数。</div>
                          )}
                        </div>
                      </div> : null}

                      {sellerQuoteDetailsOpen ? (
                        <div className="rounded-xl border border-border/80 bg-secondary/15">
                          <div className="border-b border-border/70 px-4 py-3 text-sm font-semibold text-foreground">参数详情</div>
                          <div className="grid gap-3 p-4 sm:grid-cols-2">
                            <SellerQuotePair label="报价编号" value={order.quoteId ? `#${order.quoteId}` : '--'} />
                            <SellerQuotePair label="报价提交时间" value={formatFullDateTime(order.quoteCreatedAt || order.quoteSubmittedAt || order.createdAt)} />
                            <SellerQuotePair label="报价有效期至" value={order.quoteExpiresAt ? formatFullDateTime(order.quoteExpiresAt) : '--'} />
                            <SellerQuotePair label="报价状态" value={activeSellerQuoteExpired ? '已过期' : sellerQuoteStatusLabel} highlight />
                            <SellerQuotePair label="报价服务费" value="1 USDT（已支付，不退）" />
                            <SellerQuotePair label="履约保证金" value={`${formatMoney(order.marginAmount ?? order.initialMargin ?? order.currentMargin)}（报价有效期内锁定）`} highlight />
                            <SellerQuotePair label="合约结构" value={getContractStructureLabel(order.contractStructure)} />
                            <SellerQuotePair label="卖方类型" value={getSellerTypeText({ sellerType: order.quoteSellerType ?? order.sellerType })} highlight />
                            <SellerQuotePair label="结算币种" value={getSettlementCurrencyLabel(order)} />
                            {getBuyerResponsibilityPairs(order).map((item) => (
                              <SellerQuotePair key={item.label} label={item.label} value={item.value} />
                            ))}
                            {order.buyerProcessedAt ? (
                              <SellerQuotePair label="买方处理时间" value={formatFullDateTime(order.buyerProcessedAt)} />
                            ) : null}
                            <SellerQuotePair label="提前行权" value={`T+${Number(order.exerciseDelay ?? 1)}`} />
                            <SellerQuotePair label="喂价规则" value={getFeedRuleLabel(order.feedRule)} />
                            <SellerQuotePair label="仲裁窗口" value={formatHoursFromSeconds(order.arbitrationWindow)} />
                          </div>
                          <div className="border-t border-border/70 p-4">
                            <div className="mb-2 text-sm font-semibold text-foreground">完整参数对比</div>
                            <div className="overflow-hidden rounded-xl border border-border/70">
                              <div className="grid grid-cols-[1fr_0.8fr_0.9fr_0.55fr] border-b border-border/60 px-3 py-1.5 text-[11px] text-muted-foreground sm:text-xs">
                                <span>参数</span><span>买方原始要求</span><span>卖方报价修改值</span><span>状态</span>
                              </div>
                              {sellerQuoteAllChangeRows.map((row) => (
                                <SubmittedQuoteChangeRow key={row.label} label={row.label} original={row.original} changed={row.changed} modified={row.modified} />
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : null}

                        </>
                      ) : null}
                      {isConnected && chainId === targetChain.chainId && <SellerQuoteHistory key={quoteCardKey} order={order} account={account} now={currentTime} />}
                      {selectedSellerInitial || Number(order.quoteStatus ?? 0) === 1 ? <QuoteTradeInfo collapsible
                        seller="买方已选择成交" currencyLabel="标的币种" priceSource={initialPriceSource} priceTimestamp={initialPriceProof ? formatFullDateTime(Number(initialPriceProof.args.timestamp)) : '--'} status="已接受并锁定" feedStatus={initialWindow.kind==='expired'?`${initialWindowTimeoutLabel(initialWindow)}，等待链上处理`:initialWindow.kind==='loading'?'确认期限读取中':canSellerDecideInitial ? '待我方确认' : sellerQuoteLifecycle.feedStatus}
                        price={(selectedSellerInitial && initialAnchorPriceReady) || sellerQuoteLifecycle.initialPriceReady ? formatFeedPriceWithCurrency(initialAnchorPrice, feedQuoteCurrency) : ''}
                        currency={feedQuoteCurrency}
                      >
                      <InitialTradeWindowNotice order={order} now={currentTime} legacyFeedSeconds={initialFeedRules?.deadlineSeconds??null}/>
                      {awaitingInitialFeed ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-400/25 bg-cyan-400/5 px-3 py-2 text-xs">
                          <span className="text-muted-foreground">初始喂价发起时买卖双方各扣 1.5 USDT；单独结算，不计入净盈亏。</span>
                          <ActionButton size="sm" variant="ghost" onClick={() => handleAuthorizeInitialFeedFee(order)} disabled={busy}>检查 / 授权我的喂价费</ActionButton>
                        </div>
                      ) : null}

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <ActionButton
                          variant="ghost"
                          onClick={() => handleRejectTradeAfterInitialFeed(order)}
                          disabled={busy || !canSellerDecideInitial}
                        >
                          拒绝该价格成交
                        </ActionButton>
                        <ActionButton
                          onClick={() => handleConfirmTradeAfterInitialFeed(order)}
                          disabled={busy || !canSellerDecideInitial}
                        >
                          {busy ? '处理中...' : sellerQuoteLifecycle.tradeCompleted ? '已接受并成交' : '接受该价格成交'}
                        </ActionButton>
                      </div>
                      </QuoteTradeInfo> : null}
                    </QuoteCardDetails>

                  ) : isBuyerInquiryOrder ? (
                    <>
                      {!buyerInquiryOpen && initialWindow.stage && <OrderProgressPanel
                        order={order} side="buyer" now={currentTime}
                        initialFeedDeadlineSeconds={initialFeedRules?.deadlineSeconds ?? null} showInitialDeadline
                      />}
                      <QuoteCardDetails expanded={Boolean(!buyerInquiryOpen && initialWindow.stage)} items={[
                          { label: '方向', value: `买入${getDirectionLabel(order)}` },
                          { label: '名义本金', value: `${toNumber(order.notionalUSDT).toLocaleString(undefined, { maximumFractionDigits: 2 })} USDT` },
                          { label: '合约周期', value: <span title="按询价发布日和到期日（北京时间）计算">{getBuyerInquiryContractPeriod(order)}</span> },
                          { label: '到期时间', value: formatFullDateTime(order.expiryTimestamp) },
                      ]}>
                        {!buyerInquiryOpen && initialWindow.stage && (
                          <QuoteTradeInfo
                            seller={matchedBuyerQuote
                              ? `${getSellerNameText(order, matchedBuyerQuote, displayQuotes).replace('开放', '')} · 报价${displayQuotes.indexOf(matchedBuyerQuote) + 1}`
                              : order.seller && !isSameAddress(order.seller, ZERO_ADDRESS) ? `已选卖方 ${formatShortAddress(order.seller)}` : '已选卖方'}
                            status="已接受并锁定"
                            feedStatus={initialWindow.kind === 'expired' ? `${initialWindowTimeoutLabel(initialWindow)}，等待链上处理` : initialWindow.stage === 'confirmation' ? '待卖方确认初始价格' : '等待初始喂价'}
                            price={initialWindow.stage === 'confirmation' && initialAnchorPrice > 0 ? formatFeedPriceWithCurrency(initialAnchorPrice, feedQuoteCurrency) : ''}
                            currency={feedQuoteCurrency}
                            currencyLabel="标的币种"
                            priceSource={initialPriceSource}
                            priceTimestamp={initialPriceProof ? formatFullDateTime(Number(initialPriceProof.args.timestamp)) : undefined}
                          >
                            {Number(order.matchedAt) > 0 && <p className="mt-2 text-xs text-muted-foreground">接受报价时间：{formatFullDateTime(order.matchedAt)}</p>}
                            <p className="mt-2 text-xs leading-5 text-muted-foreground">
                              {initialWindow.kind === 'expired'
                                ? '当前阶段已超时，合约尚未生效；链上取消确认后可查看退款记录。'
                                : initialWindow.stage === 'confirmation'
                                  ? '请等待卖方确认；确认前合约尚未生效。'
                                  : '买卖双方等待 Feed 回传。回传后由卖方确认或拒绝，买方无需再次接受报价。'}
                            </p>
                            {awaitingInitialFeed && initialWindow.kind !== 'expired' && (
                              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <span>初始喂价发起时买卖双方各扣 1.5 USDT；单独结算，不计入净盈亏。</span>
                                <ActionButton size="sm" variant="ghost" onClick={() => handleAuthorizeInitialFeedFee(order)} disabled={busy}>检查 / 授权我的喂价费</ActionButton>
                              </div>
                            )}
                            {initialFeedExpired && (
                              <div className="mt-3 space-y-2">
                                <ActionButton onClick={() => handleCancelInitialFeedTimeout(order)} disabled={busy} className="w-full">
                                  {busy ? '正在提交链上退款...' : '取消交易并按合约退款'}
                                </ActionButton>
                                <div className="text-center text-[11px] text-muted-foreground">合约只允许成功取消一次，不会重复退款、收费或锁款。</div>
                              </div>
                            )}
                          </QuoteTradeInfo>
                        )}
                      </QuoteCardDetails>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1">
                          {buyerInquiryOpen ? <div className="quote-module-bar quote-module-heading"><span>{buyerQuoteRead.title}</span></div> : <button type="button" className="quote-module-bar" aria-expanded={buyerInquiryExpanded}
                            onClick={() => setExpandedBuyerInquiryIds((prev) => ({ ...prev, [orderId]: prev[orderId] === false }))}>
                            <span>报价记录与成交条件</span>
                            <small>{buyerInquiryExpanded ? '收起报价详情' : '查看报价详情'}<QuoteIcon name="caret" /></small>
                          </button>}
                        </div>
                        {buyerInquiryOpen && !openOrderExpired && buyerQuoteSession && (
                          <ActionButton size="sm" variant="ghost" className="shrink-0 self-start sm:self-auto"
                            onClick={() => buyerQuoteSchedulerRef.current?.refresh(orderId)}
                            disabled={busy || Boolean(buyerQuoteManualPending[orderId])}>
                            {buyerQuoteManualPending[orderId] ? '报价刷新中…' : '单独刷新报价'}
                          </ActionButton>
                        )}
                      </div>

                      <QuoteCancellationNotice quotes={buyerQuoteRecords.cancelled} stale={buyerQuoteRead.state === 'stale'} />
                      {buyerInquiryOpen || buyerInquiryExpanded ? (
                        <div className="space-y-3">
                          {buyerInquiryOpen && <BuyerQuoteSyncNotice read={buyerQuoteRead} hasQuotes={buyerQuoteRecords.current.length > 0} />}
                          {displayQuotes.length > 0 ? (
                            [{ title: '当前报价', collapsed: false, quotes: buyerQuoteRecords.current }, { title: '历史报价', collapsed: true, quotes: buyerQuoteRecords.history }].map((group) => <QuoteRecordsGroup key={group.title} title={group.title} count={group.quotes.length} collapsed={group.collapsed}>{group.quotes.map((quote: any) => {
                              const index = displayQuotes.indexOf(quote);
                              const quoteKey = getQuoteKey(orderId, quote, index);
                              const quoteChangeOpen = Boolean(expandedQuoteChangeIds[quoteKey]);
                              const quoteChangeRows = getQuoteChangeRows(order, quote);
                              const quoteAllChangeRows = getQuoteChangeRows(order, quote, true);
                              const quoteLifecycle = getBuyerQuoteLifecycle(order, quote, currentTime);
                              const historyStatus = inactiveBuyerQuoteStatus(quote, currentTime);
                              return (
                                <QuoteConditionRow key={quoteKey}
                                  title={`${getSellerNameText(order, quote, displayQuotes).replace('开放', '')} · 报价${group.collapsed ? ` #${quote.quoteId}` : index + 1}`}
                                  timestamp={formatFullDateTime(quote.createdAt || quote.timestamp || order.createdAt)}
                                  status={historyStatus ?? Number(quote.status ?? 0)}
                                  items={getQuoteSummaryItems(order, quote)}
                                  actions={<>
                                    <button type="button" onClick={() => setExpandedQuoteChangeIds((prev) => ({ ...prev, [quoteKey]: !prev[quoteKey] }))}>查看更改参数</button>
                                    {!group.collapsed && <>
                                      <button type="button" onClick={() => handleRejectQuote(order, quote)} disabled={busy || openOrderExpired || !quoteLifecycle.canBuyerAct}>拒绝报价条件</button>
                                      <button type="button" onClick={() => handleAcceptQuote(order, quote)} disabled={busy || openOrderExpired || !quoteLifecycle.canBuyerAct}>接受报价条件</button>
                                    </>}
                                  </>}
                                >
                                  {historyStatus === 4 && Number(quote.cancelledAt || 0) > 0 && <p className="mt-1 text-xs text-rose-300">取消时间：{formatFullDateTime(quote.cancelledAt)}（北京时间）</p>}
                                  {quoteChangeOpen ? (
                                    <div className="mt-4 rounded-xl border border-border/80 bg-background/40">
                                      <div className="border-b border-border/70 px-4 py-3 text-sm font-semibold text-foreground">报价参数详情</div>
                                      <QuoteDetailPairs order={order} quote={quote} />
                                      <div className="border-t border-border/70 px-4 pb-4">
                                        <div className="mb-2 pt-3 text-sm font-semibold text-foreground">已修改参数</div>
                                        <div className="overflow-hidden rounded-xl border border-border/70">
                                          <div className="grid grid-cols-[1fr_0.8fr_0.8fr_0.6fr] border-b border-border/60 px-3 py-2 text-xs text-muted-foreground">
                                            <span>参数</span><span>买方原始要求</span><span>卖方报价修改值</span><span>状态</span>
                                          </div>
                                          {quoteChangeRows.length > 0 ? (
                                            quoteChangeRows.map((row) => <QuoteChangeRow key={row.label} row={row} />)
                                          ) : (
                                            <div className="px-3 py-3 text-xs text-muted-foreground">暂无修改参数。</div>
                                          )}
                                        </div>
                                      </div>
                                      <div className="border-t border-border/70 px-4 pb-4">
                                        <div className="mb-2 pt-3 text-sm font-semibold text-foreground">完整参数对比</div>
                                        <div className="overflow-hidden rounded-xl border border-border/70">
                                          <div className="grid grid-cols-[1fr_0.8fr_0.8fr_0.6fr] border-b border-border/60 px-3 py-2 text-xs text-muted-foreground">
                                            <span>参数</span><span>买方原始要求</span><span>卖方报价修改值</span><span>状态</span>
                                          </div>
                                          {quoteAllChangeRows.map((row) => <QuoteChangeRow key={row.label} row={row} />)}
                                        </div>
                                      </div>
                                    </div>
                                  ) : null}
                                </QuoteConditionRow>
                              );
                            })}</QuoteRecordsGroup>)
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  ) : isPublicSellerQuoteCard ? (
                    <QuoteCardDetails expanded={quoteCardExpanded} items={quoteSummaryItems}>
                  
                      <button type="button" className="quote-module-bar" aria-expanded={publicSellerQuoteExpanded}
                        onClick={() => setExpandedPublicSellerQuoteIds((prev) => ({ ...prev, [orderId]: prev[orderId] === false }))}>
                        <span>我的公开报价</span><small>{publicSellerQuoteExpanded ? '收起报价详情' : '查看报价详情'}<QuoteIcon name="caret" /></small>
                      </button>
                      {publicSellerQuoteExpanded ? (
                        <QuoteConditionRow title="我的公开报价"
                          timestamp={formatFullDateTime(order.createdAt)} status={0}
                          items={getSubmittedSellerQuoteSummaryItems(order).filter((item) => item.label !== '已更改')} actions={null} />

                      ) : null}
                      {(status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.CANCELLED || openOrderExpired) ? (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {openOrderExpired ? (
                            <>
                              <ActionButton onClick={() => quickRepublishSellerOrder(order)} disabled={busy}>快捷发布</ActionButton>
                              <ActionButton variant="ghost" onClick={() => republishSellerOrder(order)} disabled={busy}>复制并编辑</ActionButton>
                            </>
                          ) : (
                            <ActionButton onClick={() => republishSellerOrder(order)} disabled={busy}>重新发布报价</ActionButton>
                          )}
                        </div>
                      ) : null}
                    </QuoteCardDetails>
                  ) : (
                    <>
                  {!holdingSnapshot && !isSellerOrder && acceptedBuyerQuote && status >= ORDER_STATUS.LIVE && status < ORDER_STATUS.CANCELLED ? (
                    <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-primary/30 bg-primary/8 sm:grid-cols-4">
                      {[
                        { label: '报价状态', value: '已接受 / 已成交' },
                        { label: '喂价状态', value: '喂价已完成' },
                        { label: '初始成交价格', value: initialAnchorPrice > 0 ? formatFeedPriceWithCurrency(initialAnchorPrice, feedQuoteCurrency) : '' },
                        { label: '计价币种', value: feedQuoteCurrency },
                      ].map((item) => (
                        <div key={item.label} className="min-h-16 border-b border-r border-border/60 px-3 py-2 last:border-r-0 sm:border-b-0">
                          <div className="text-[11px] text-muted-foreground">{item.label}</div>
                          <div className={`mt-1 min-h-5 text-sm font-semibold ${item.label === '初始成交价格' ? 'text-emerald-300' : 'text-foreground'}`}>{item.value || '\u00A0'}</div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {holdingSnapshot ? <HoldingContractSummary order={order} pnl={pnl} /> : <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">方向</div>
                      <div className="mt-2 text-base font-semibold text-foreground">{getDirectionLabel(order)}</div>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">名义本金</div>
                      <div className="mt-2 text-base font-semibold text-foreground">{formatMoney(order.notionalUSDT)}</div>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">{showPnL ? '净盈亏' : '当前阶段'}</div>
                      {showPnL ? (
                        <div className={`mt-2 text-base font-semibold ${pnl.positive ? 'text-primary' : 'text-rose-400'}`}>
                          {pnl.verified ? `${pnl.positive ? '+' : '-'}${Math.abs(pnl.net).toFixed(2)}` : '待资金流水核验'}
                        </div>
                      ) : (
                        <div className="mt-2 text-base font-semibold text-foreground">{phaseLabel}</div>
                      )}
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">开始日期</div>
                      <div className="mt-2 text-sm font-semibold text-foreground">{formatDate(order.createdAt)}</div>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">到期时间</div>
                      <div className="mt-2 text-sm font-semibold text-foreground">{formatDate(order.expiryTimestamp)}</div>
                    </div>
                    {rfqDeadline ? (
                      <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-3">
                        <div className="text-xs text-amber-200/80">询价截止</div>
                        <div className="mt-2 text-sm font-semibold text-foreground">{formatDate(rfqDeadline)}</div>
                        <div className={`mt-1 text-xs ${currentTime >= rfqDeadline ? 'text-rose-300' : 'text-amber-200'}`}>
                          {getRfqDeadlineText(order, currentTime)}
                        </div>
                      </div>
                    ) : null}
                  </div>}

                  {status === ORDER_STATUS.CANCELLED && !order.sellerQuotePending && cancellationFundsReader ? <OrderCancellationDetails key={`${targetChain.chainId}-${account?.toLowerCase()}-${orderId}`} order={order} chainId={targetChain.chainId} reader={cancellationFundsReader} /> : null}
                  <OrderAlertsPanel orderId={orderId} chainId={chainId || TARGET_CHAIN_ID} />
                  {[ORDER_STATUS.SETTLED, ORDER_STATUS.PENDING_SETTLEMENT, ORDER_STATUS.ARBITRATION].some(value => value === status) ? (
                    <>
                      <HoldingFeeDetailsTable order={order} side={orderSide} feedRecords={feedRecordsByOrder[orderId] || []} feeRecords={feeRecordsByOrder[orderId] || []} />
                      <p className="text-xs text-amber-300">下方结算预览尚未与完整费用及到账流水核对，不作为实际付款、钱包到账或最终净盈亏证明。</p>
                    </>
                  ) : null}
                  {status === ORDER_STATUS.SETTLED ? (
                    <SettledResultPanel
                      order={order}
                      result={settlementResultsByOrder[orderId]}
                      account={account}
                      feedRecords={feedRecordsByOrder[orderId] || []}
                      feeRecords={feeRecordsByOrder[orderId] || []}
                      marginRecords={marginRecordsByOrder[orderId] || []}
                    />
                  ) : status === ORDER_STATUS.PENDING_SETTLEMENT ? (
                    <PendingSettlementPanel
                      order={order}
                      confirmation={settlementConfirmationsByOrder[orderId] || emptySettlementConfirmation}
                      account={account}
                      chainId={chainId ?? targetChain.chainId}
                      feedRecords={feedRecordsByOrder[orderId] || []}
                      feeRecords={feeRecordsByOrder[orderId] || []}
                      currentTime={currentTime}
                      busy={busy}
                      seatTopUp={seatTopUpsByOrder[orderId]}
                      onConfirmSettlement={() => setConfirmSettlementTarget(order)}
                      onOpenArbitration={() => openArbitrationModal(orderId)}
                      onSeatTopUp={() => handleSeatTopUp(order)}
                    />
                  ) : status === ORDER_STATUS.ARBITRATION ? (
                    <ArbitrationPanel
                      order={order}
                      arbitrationCase={arbitrationCasesByOrder[orderId]}
                      feedEngineCase={feedEngineArbitrationCasesByOrder[orderId]}
                      account={account}
                      feedRecords={feedRecordsByOrder[orderId] || []}
                      feeRecords={feeRecordsByOrder[orderId] || []}
                      marginRecords={marginRecordsByOrder[orderId] || []}
                      currentTime={currentTime}
                      busy={busy}
                      onOpenArbitrationRegistration={() => openArbitrationModal(orderId)}
                    />
                  ) : holdingSnapshot ? (
                    <HoldingOrderPanels
                      order={order}
                      snapshot={holdingSnapshot}
                      feedRecords={feedRecordsByOrder[orderId] || []}
                      settledSingleNodeFeeds={settledSingleNodeFeeds}
                      feeRecords={feeRecordsByOrder[orderId] || []}
                      selectedBuyerReason={selectedBuyerReason}
                      selectedSellerReason={selectedSellerReason}
                      currentTime={currentTime}
                      busy={busy}
                      dynamicFeedPending={Boolean(pendingDynamicFeeds[orderId])}
                      onInitialFeed={() => handleInitialFeed(order)}
                      onDynamicFeed={() => handleDynamicFeed(order)}
                      onOpenMargin={(action, side) => openMarginModal(orderId, action, side)}
                      riskRefreshing={Boolean(riskRefreshingByOrder[orderId])}
                      onRetryRisk={() => void retryOrderRisk(orderId)}
                      onBuyerReasonChange={(value) => setBuyerExerciseReasonByOrder((prev) => ({ ...prev, [orderId]: value }))}
                      onSellerReasonChange={(value) => setSellerExerciseReasonByOrder((prev) => ({ ...prev, [orderId]: value }))}
                      onExercise={(bypassExerciseDelay) => handleExercise(order, bypassExerciseDelay)}
                      onSellerExerciseRequest={() => handleSellerExerciseRequest(order)}
                      onSellerExerciseFeed={() => handleSellerExerciseFeed(order)}
                      onTimeoutFinalFeed={() => handleTimeoutFinalFeed(order)}
                    />
                  ) : null}

                  {(awaitingInitialFeed || awaitingSellerConfirmation) && !order.sellerQuotePending && !isBuyerInquiryOrder ? (
                    <div className={`rounded-xl border p-4 ${initialFeedExpired ? 'border-red-400/45 bg-red-400/10' : initialAnchorPriceReady ? 'border-emerald-400/35 bg-emerald-400/10' : 'border-amber-400/35 bg-amber-400/10'}`}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-foreground">
                            {initialFeedExpired ? initialWindowTimeoutLabel(initialWindow) : initialAnchorPriceReady ? '待卖方确认标的价格' : '报价已接受，待初始喂价'}
                          </div>
                          <div className="mt-1 text-xs leading-5 text-muted-foreground">
                            {initialFeedExpired
                              ? '当前阶段已超时，交易尚未生效。系统将提交取消退款；也可手动执行同一幂等取消入口，不重复收费或退款。'
                              : initialAnchorPriceReady
                              ? isSellerOrder
                                ? '请核对 Feed 返回的锚定标的价格。确认后正式成交；拒绝后按合约退回可退资金，询价是否恢复由订单类型和有效期决定。'
                                : 'Feed 已返回锚定标的价格，正在等待卖方确认。卖方确认后合约才会生效并进入持仓。'
                              : '买方已接受报价，系统正在自动发起初始喂价。买卖双方共同等待 Feed 返回锚定标的价格。'}
                          </div>
                          <div className="mt-2 text-xs leading-5 text-muted-foreground">
                            {initialAnchorPriceReady
                              ? `${initialFeedExpiredAt ? `卖方确认独立计时十分钟，截止 ${formatFullDateTime(initialFeedExpiredAt)}，剩余 ${formatCountdownToTimestamp(initialFeedExpiredAt, currentTime)}。超时取消退回锁定资金，不扣超时罚金。` : initialWindow.kind==='loading' ? '卖方确认期限待核验。' : '历史订单未记录新的确认截止时间。'} 卖方主动拒绝仍按原规则扣费，喂价服务费独立结算。`
                              : initialFeedRules
                                ? `初始价格链上回传期限：${Number(order.initialFeedExpiresAt || 0) > 0 ? '从初始 Feed 请求生效起 600 秒' : `历史规则从接受报价起 ${initialFeedRules.deadlineSeconds} 秒`}${initialFeedExpiredAt ? `，截止 ${formatFullDateTime(initialFeedExpiredAt)}，剩余 ${formatCountdownToTimestamp(initialFeedExpiredAt, currentTime)}` : ''}。超时取消，买方锁定期权费与双方保证金退回，不扣超时罚金；原喂价服务费单独结算。`
                                : '初始喂价资金规则待读取；请刷新重试。旧版本或读取失败时暂停超时取消和拒绝扣费入口，不猜测金额。'}
                          </div>
                          {awaitingInitialFeed && !initialFeedExpired ? (
                            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span>初始喂价发起时买卖双方各扣 1.5 USDT；单独结算，不计入净盈亏。</span>
                              <ActionButton size="sm" variant="ghost" onClick={() => handleAuthorizeInitialFeedFee(order)} disabled={busy}>检查 / 授权我的喂价费</ActionButton>
                            </div>
                          ) : null}
                          {initialFeedExpired ? (
                            <div className="mt-2 space-y-1 text-xs text-red-200/80">
                              {initialFeedExpiredAt > 0 ? <div>超时时间：{formatFullDateTime(initialFeedExpiredAt)}</div> : null}
                              {feedEngineProfile?.id ? <div className="break-all">Feed Task ID：{feedEngineProfile.id}</div> : null}
                              <div>订单号：{getMyOrderNumberText(orderId, true)}</div>
                            </div>
                          ) : null}
                        </div>
                        <div className={`rounded-lg border px-4 py-3 text-right ${initialAnchorPriceReady ? 'border-emerald-400/35 bg-background/35' : 'border-border bg-background/25'}`}>
                          <div className="text-xs text-muted-foreground">初始成交价格</div>
                          <div className={`mt-1 text-xl font-semibold ${initialAnchorPriceReady ? 'text-emerald-300' : 'text-muted-foreground'}`}>
                            {initialAnchorPriceReady ? formatFeedPrice(order.lastFeedPrice || order.strikePrice, order) : '\u00A0'}
                          </div>
                        </div>
                      </div>
                      {initialFeedExpired ? (
                        <div className="mt-4 space-y-2">
                          <ActionButton
                            onClick={() => handleCancelInitialFeedTimeout(order)}
                            disabled={busy}
                            className="w-full"
                          >
                            {busy ? '正在提交链上退款...' : '取消交易并按合约退款'}
                          </ActionButton>
                          <div className="text-center text-[11px] leading-5 text-muted-foreground">
                            可重复点击检查状态；合约只允许成功取消一次，不会重复退款、重复收费或重复锁款。
                          </div>
                        </div>
                      ) : isSellerOrder ? (
                        <div className="mt-4 grid grid-cols-2 gap-3">
                          <ActionButton
                            onClick={() => handleConfirmTradeAfterInitialFeed(order)}
                            disabled={busy || !initialAnchorPriceReady || !initialWindow.canDecide}
                          >
                            {busy ? '处理中...' : '接受这个价格成交'}
                          </ActionButton>
                          <ActionButton
                            variant="ghost"
                            onClick={() => handleRejectTradeAfterInitialFeed(order)}
                            disabled={busy || !initialAnchorPriceReady || !initialWindow.canDecide}
                          >
                            拒绝这个价格成交
                          </ActionButton>
                        </div>
                      ) : (
                        <div className="mt-4 rounded-lg border border-border/70 bg-background/30 px-3 py-2 text-center text-sm text-muted-foreground">
                          {initialAnchorPriceReady ? '待卖方确认标的价格' : '买卖双方等待 Feed 回传标的价格'}
                        </div>
                      )}
                    </div>
                  ) : null}

                  {!isSellerOrder && (status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING) ? (
                    <div className="rounded-xl border border-primary/25 bg-primary/10 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-foreground">卖方报价</div>
                          <div className="mt-1 text-xs text-muted-foreground">
                            {openOrderExpired ? '该询价单已过期，已有报价不可成交。' : activeQuotes.length > 0 ? `已收到 ${activeQuotes.length} 个有效报价，可接受报价。` : '订单已进入报价中，正在同步卖方报价。'}
                          </div>
                        </div>
                      </div>
                      {displayQuotes.length > 0 ? (
                        <div className="mt-3 space-y-2">
                          {displayQuotes.slice(0, 5).map((quote: any) => (
                            <div
                              key={Number(quote.quoteId)}
                              className="grid gap-3 rounded-lg border border-border/80 bg-background/45 p-3 text-sm sm:grid-cols-[1.2fr_0.8fr_0.8fr_auto] sm:items-center"
                            >
                              <div>
                                <div className="text-xs text-muted-foreground">卖方地址</div>
                                <div className="mt-1 font-medium text-foreground">{formatShortAddress(quote.seller)}</div>
                              </div>
                              <div>
                                <div className="text-xs text-muted-foreground">期权费率</div>
                                <div className="mt-1 font-medium text-foreground">{formatPercentFromBp(quote.premiumRate)}</div>
                              </div>
                              <div>
                                <div className="text-xs text-muted-foreground">保证金率</div>
                                <div className="mt-1 font-medium text-foreground">{formatPercentFromBp(quote.marginRate)}</div>
                              </div>
                              <div className="text-xs text-muted-foreground">{getQuoteStatusText(quote, order)}</div>
                              <ActionButton size="sm" onClick={() => handleAcceptQuote(order, quote)} disabled={busy || openOrderExpired || Number(quote.status || 0) !== 0}>
                                {openOrderExpired ? '已过期' : busy ? '确认中...' : '接受报价'}
                              </ActionButton>
                              {Number(quote.status || 0) === 0 ? (
                                <ActionButton size="sm" variant="ghost" onClick={() => handleRejectQuote(order, quote)} disabled={busy || openOrderExpired}>
                                  拒绝报价
                                </ActionButton>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {canCancelOrder ? (
                      <ActionButton variant="ghost" onClick={() => requestCancelOrder(order, isSellerOrder)} disabled={busy}>
                        {busy ? '处理中...' : '取消订单'}
                      </ActionButton>
                    ) : null}

                    {!isSellerOrder && (status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING || status === ORDER_STATUS.CANCELLED || openOrderExpired) ? (
                      openOrderExpired ? (
                        <>
                          <ActionButton onClick={() => quickRepublishBuyerRFQ(order)} disabled={busy}>
                            快捷发布
                          </ActionButton>
                          <ActionButton variant="ghost" onClick={() => republishBuyerRFQ(order)} disabled={busy}>
                            复制并编辑
                          </ActionButton>
                        </>
                      ) : (
                        <ActionButton onClick={() => republishBuyerRFQ(order)} disabled={busy}>
                          重新发布询价
                        </ActionButton>
                      )
                    ) : null}

                    {isSellerOrder && !order.sellerQuotePending && (status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.CANCELLED || openOrderExpired) ? (
                      openOrderExpired ? (
                        <>
                          <ActionButton onClick={() => quickRepublishSellerOrder(order)} disabled={busy}>
                            快捷发布
                          </ActionButton>
                          <ActionButton variant="ghost" onClick={() => republishSellerOrder(order)} disabled={busy}>
                            复制并编辑
                          </ActionButton>
                        </>
                      ) : (
                        <ActionButton onClick={() => republishSellerOrder(order)} disabled={busy}>
                          重新发布报价
                        </ActionButton>
                      )
                    ) : null}

                    {status === ORDER_STATUS.LIVE && !holdingSnapshot ? (
                      <ActionButton variant="ghost" onClick={() => handleDynamicFeed(order)} disabled={busy}>
                        {busy ? '处理中...' : '发起动态喂价'}
                      </ActionButton>
                    ) : null}

                    {!isSellerOrder && status === ORDER_STATUS.LIVE && !holdingSnapshot ? (
                      <ActionButton onClick={() => handleExercise(order)} disabled={busy || isMarginCallActive(order, currentTime) || !getExerciseReady(order, currentTime)}>
                        {isMarginCallActive(order, currentTime) ? '追保中不可行权' : getExerciseReady(order, currentTime) ? '提前行权' : '未到提前行权时间'}
                      </ActionButton>
                    ) : null}

                    {isSellerOrder && status === ORDER_STATUS.LIVE && !holdingSnapshot ? (
                      <ActionButton onClick={() => handleSellerExerciseFeed(order)} disabled={busy || isMarginCallActive(order, currentTime)}>
                        发起行权喂价
                      </ActionButton>
                    ) : null}

                    {!isSellerOrder && Number(order.contractStructure || 0) !== 0 && status === ORDER_STATUS.LIVE && !holdingSnapshot ? (
                      <>
                        <ActionButton onClick={() => openMarginModal(orderId, 'add', 'buyer')} disabled={busy}>
                          追加买方保证金
                        </ActionButton>
                        <ActionButton variant="ghost" onClick={() => openMarginModal(orderId, 'withdraw', 'buyer')} disabled={busy}>
                          提取买方超额保证金
                        </ActionButton>
                      </>
                    ) : null}

                    {isSellerOrder && (status === ORDER_STATUS.LIVE || status === ORDER_STATUS.WAITING_FINAL_FEED) && !holdingSnapshot ? (
                      <>
                        <ActionButton onClick={() => openMarginModal(orderId, 'add', 'seller')} disabled={busy}>
                          追加保证金
                        </ActionButton>
                        <ActionButton variant="ghost" onClick={() => openMarginModal(orderId, 'withdraw', 'seller')} disabled={busy}>
                          提取超额保证金
                        </ActionButton>
                      </>
                    ) : null}

                  </div>
                    </>
                  )}
                </div>
              </SectionCard>
            );
          })}
          </div>
        </div>
      )}

      <Modal open={cancelTarget !== null} title={cancelTarget?.order?.sellerQuotePending ? '确认取消报价' : '确认取消订单'} onClose={() => setCancelTarget(null)}>
        {cancelTarget ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-400/25 bg-amber-400/10 px-4 py-3">
              <div className="text-sm font-semibold text-foreground">
                {cancelTarget.order.underlyingName} ({cancelTarget.order.underlyingCode}) · 订单 #{Number(cancelTarget.order.orderId)}
              </div>
              <div className="mt-2 text-sm leading-6 text-muted-foreground">
                {cancelTarget.order.sellerQuotePending
                  ? '确认取消本次报价吗？取消后买方将无法再接受该报价，履约保证金将原路释放；已支付的报价服务费不退。确认前会重新检查链上状态。'
                  : cancelTarget.isSellerOrder
                  ? '取消卖方挂单后，未成交保证金会按合约规则退回。确认前会重新检查链上状态。'
                  : '取消买方询价后，该订单将不再接收报价。确认前会重新检查链上状态。'}
              </div>
            </div>
            <div className="text-xs leading-5 text-muted-foreground">
              如果订单已经在你确认前被接单或状态发生变化，系统会停止取消并提示“已成交/无法取消”，不会把页面停留在旧状态。
            </div>
            <div className="grid grid-cols-2 gap-3">
              <ActionButton variant="ghost" onClick={() => setCancelTarget(null)} disabled={workingOrderId === Number(cancelTarget.order.orderId)}>
                暂不取消
              </ActionButton>
              <ActionButton onClick={handleCancelOrder} disabled={workingOrderId === Number(cancelTarget.order.orderId)}>
                {workingOrderId === Number(cancelTarget.order.orderId) ? '处理中...' : '确认取消'}
              </ActionButton>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={initialRejectionReview !== null} title="确认拒绝初始价格" alertDialog onClose={() => answerInitialRejectionReview(false)}>
        {initialRejectionReview ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-400/25 bg-amber-400/10 px-4 py-3">
              <div className="text-sm font-semibold text-foreground">
                订单 #{initialRejectionReview.orderId}{initialRejectionReview.underlyingName ? ` · ${initialRejectionReview.underlyingName}` : ''}
                {initialRejectionReview.underlyingCode ? `（${initialRejectionReview.underlyingCode}）` : ''}
              </div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">拒绝后，本次成交不生效。确认后会重新核对链上状态，再请求钱包签名。</p>
            </div>
            <div className="rounded-xl border border-border bg-secondary/20 px-3 py-1">
              <SnapshotLine label="当前锁定保证金" value={`${formatUnits(initialRejectionReview.funds.margin, 18)} USDT`} />
              <SnapshotLine label={`拒绝扣费（${initialRejectionReview.rateBp / 100}%）`} value={<span className="text-amber-300">{formatUnits(initialRejectionReview.funds.fee, 18)} USDT</span>} />
              <SnapshotLine label="预计退回保证金" value={`${formatUnits(initialRejectionReview.funds.refund, 18)} USDT`} highlight />
            </div>
            <p className="text-xs leading-5 text-muted-foreground">已收取的原喂价服务费不退；另需网络 Gas。买方锁定资金与询价恢复按订单类型和有效期处理。实际金额以链上结果为准。</p>
            <div className="grid grid-cols-2 gap-3">
              <button className="btn-ghost h-9 rounded-md px-4 py-2 text-sm" type="button" autoFocus onClick={() => answerInitialRejectionReview(false)}>暂不拒绝</button>
              <ActionButton variant="destructive" onClick={() => answerInitialRejectionReview(true)}>确认拒绝</ActionButton>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={confirmSettlementTarget !== null} title="确认结算" onClose={() => setConfirmSettlementTarget(null)}>
        {confirmSettlementTarget && confirmSettlementLedger ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
              确认后不可撤回，且我方不能再发起仲裁。双方都确认后，系统会立即尝试执行链上结算。
            </div>
            <div className="rounded-xl border border-border bg-secondary/20 p-3">
              <SnapshotLine label="订单号" value={`#${Number(confirmSettlementTarget.orderId || 0)}`} />
              <SnapshotLine label="当前身份" value={confirmSettlementSide === 'buyer' ? '买方' : '卖方'} highlight />
              <SnapshotLine label="买方最终获得" value={formatMoney(confirmSettlementLedger.buyerFinal)} />
              <SnapshotLine label="卖方最终获得" value={formatMoney(confirmSettlementLedger.sellerFinal)} />
              <SnapshotLine label="平台获得" value={formatMoney(confirmSettlementLedger.platformReceives)} />
              <SnapshotLine label="资金平衡校验" value={confirmSettlementLedger.balanced ? '已平衡' : '未平衡，不能确认'} highlight={confirmSettlementLedger.balanced} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <ActionButton variant="ghost" onClick={() => setConfirmSettlementTarget(null)} disabled={workingOrderId === Number(confirmSettlementTarget.orderId)}>
                取消
              </ActionButton>
              <ActionButton
                onClick={() => handleConfirmSettlement(confirmSettlementTarget)}
                disabled={!confirmSettlementLedger.balanced || workingOrderId === Number(confirmSettlementTarget.orderId)}
              >
                {workingOrderId === Number(confirmSettlementTarget.orderId) ? '确认中...' : '确认并签名'}
              </ActionButton>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={marginModalOpen} title={`${marginSide === 'buyer' ? '买方' : '卖方'}${marginAction === 'add' ? '追加保证金' : '提取超额保证金'}`} onClose={() => { if (workingOrderId !== marginOrderId) setMarginModalOpen(false); }}>
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">
            {marginAction === 'add' ? '输入本次需要追加的保证金额度。' : '仅可提取超出当前保证金底线的余额。'}
          </div>
          {marginAction === 'add' && marginSide === 'seller' ? (
            <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 text-sm">
              {marginTargetLoading ? <div className="mt-2 text-primary" role="status">正在按最新链上价格计算补足金额...</div> : marginTarget ? <>
                <div className="font-semibold text-primary [overflow-wrap:anywhere]">本次实际最低补足：{formatUnits(marginTarget.required, 18)} USDT</div>
                <div className="mt-2 [overflow-wrap:anywhere]">恢复至初始保证金率（{marginTarget.notional > 0n ? (Number(marginTarget.initial * 1000000n / marginTarget.notional) / 10000).toFixed(2) : '0.00'}%）需补 {formatUnits(marginTarget.restoreAmount, 18)} USDT</div>
                <div className="mt-1">单次最低追加（订单约定）：{marginTarget.orderMinimum > 0n ? `${formatUnits(marginTarget.orderMinimum, 18)} USDT` : '大于 0 USDT'}</div>
                <div className="mt-1 text-xs text-muted-foreground">实际最低额取这两个金额中的较高值，距追保线的差额不是提交金额。</div>
                {marginAmountWei !== null && marginAmountWei < marginTarget.required ? <div className="mt-2 text-destructive" role="alert">当前金额不足以满足本次补足要求，请至少追加 {formatUnits(marginTarget.required, 18)} USDT。</div> : null}
              </> : null}
              {marginTargetError ? <div className="mt-2 text-destructive" role="alert">{marginTargetError}</div> : null}
              <div className="mt-2"><ActionButton size="sm" variant="ghost" disabled={marginTargetLoading || workingOrderId === marginOrderId} onClick={() => marginOrderId && void openMarginModal(marginOrderId, 'add', 'seller')}>重新计算补足金额</ActionButton></div>
              <div className="mt-2 text-xs text-muted-foreground">追加后风险保证金率须大于等于初始率，且符合单次最低追加额，不设差额例外。补款不重置追保倒计时；追保解除仍需动态喂价确认。</div>
            </div>
          ) : null}
          <input className="nst-input" value={marginAmount} disabled={workingOrderId === marginOrderId || marginTargetLoading} onChange={(e) => setMarginAmount(e.target.value)} placeholder={sellerTopUp ? '默认补足至初始风险保证金率，可增加金额' : '输入 USDT 金额'} />
          <div className="grid grid-cols-2 gap-3">
            <ActionButton variant="ghost" onClick={() => setMarginModalOpen(false)} disabled={workingOrderId === marginOrderId}>
              取消
            </ActionButton>
            <ActionButton onClick={handleMarginSubmit} disabled={!marginAmountValid || workingOrderId === marginOrderId}>
              {workingOrderId === marginOrderId ? '处理中...' : '确认提交'}
            </ActionButton>
          </div>
        </div>
      </Modal>

      <Modal
        open={arbitrationOrderId !== null}
        title={arbitrationOrderInChain ? '登记 FeedEngine 仲裁' : '发起仲裁'}
        onClose={() => setArbitrationOrderId(null)}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3">
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <SnapshotLine label="当前身份" value={arbitrationSide === 'buyer' ? '买方' : '卖方'} highlight />
              <SnapshotLine label="当前状态" value={arbitrationOrderInChain ? '仲裁中' : '待双方确认结算'} highlight />
              <SnapshotLine label="原始行权价格" value={arbitrationOrder ? formatMoney(arbitrationOrder.strikePrice || arbitrationOrder.refPrice) : '--'} />
              <SnapshotLine label="喂价时间" value={arbitrationFeed ? formatDate(arbitrationFeed.createdAt) : '--'} />
            </div>
            <div className="mt-3 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
              {arbitrationOrderInChain
                ? '该订单链上已经进入仲裁中，本次只会重试 FeedEngine 仲裁案件登记。'
                : '发起仲裁将先发送链上交易，成功后登记 FeedEngine 仲裁案件。已确认结算的一方不可再发起仲裁。'}
            </div>
          </div>
          <label className="block space-y-2 text-sm">
            <span className="text-muted-foreground">仲裁类型</span>
            <NstSelect value={arbitrationType} onChange={setArbitrationType} options={[{ value: 'final_price_dispute', label: '最终喂价争议' }, { value: 'non_trading_session', label: '非交易时段争议' }, { value: 'feed_source_dispute', label: '数据源争议' }, { value: 'settlement_amount_dispute', label: '结算金额争议' }]} />
          </label>
          <label className="block space-y-2 text-sm">
            <span className="text-muted-foreground">仲裁理由</span>
            <textarea
              className="nst-input min-h-[96px] resize-none py-3"
              value={arbitrationReason}
              onChange={(event) => setArbitrationReason(event.target.value)}
              placeholder="请填写仲裁理由"
              maxLength={500}
            />
            <span className="block text-right text-xs text-muted-foreground">{arbitrationReason.length}/500</span>
          </label>
          <label className="block space-y-2 text-sm">
            <span className="text-muted-foreground">补充说明（选填）</span>
            <textarea
              className="nst-input min-h-[72px] resize-none py-3"
              value={arbitrationEvidence}
              onChange={(event) => setArbitrationEvidence(event.target.value)}
              placeholder="可补充数据源、截图摘要、成交依据或其他说明"
              maxLength={200}
            />
            <span className="block text-right text-xs text-muted-foreground">{arbitrationEvidence.length}/200</span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <ActionButton variant="ghost" onClick={() => setArbitrationOrderId(null)}>
              取消
            </ActionButton>
            <ActionButton onClick={handleArbitration} disabled={!arbitrationOrderInChain && !arbitrationReason.trim()}>
              {arbitrationOrderInChain ? '提交登记' : '提交仲裁申请'}
            </ActionButton>
          </div>
        </div>
      </Modal>

      <Modal open={dynamicPaymentOpen} title={`动态喂价 · #${dynamicPaymentInput?.orderId || ''}`} onClose={() => { if (!dynamicPaymentBusy.current && !['pending', 'approval_pending'].includes(dynamicPaymentProgress.stage)) { dynamicPaymentGeneration.current += 1; setDynamicPaymentOpen(false); } }}>
        <div className="space-y-4 max-h-[75vh] overflow-y-auto">
          <DynamicFeedPaymentDetails quote={dynamicPaymentQuote} progress={dynamicPaymentProgress} result={dynamicPaymentProgress.result} explorer={getTargetChainConfig().blockExplorer} />
          {dynamicPaymentProgress.stage === 'ready' && !dynamicPaymentInput?.volume && <DynamicFeedChoices choices={dynamicPaymentChoices} selected={dynamicPaymentInput?.tier ?? 0} decimals={dynamicPaymentQuote?.decimals ?? 18}
            disabled={dynamicPaymentBusy.current || !['ready', 'error'].includes(dynamicPaymentProgress.stage) || Boolean(dynamicPaymentProgress.txHash)}
            onSelect={tier => { const input = { ...dynamicPaymentInput, tier }; setDynamicPaymentInput(input); void loadDynamicPaymentQuote(input); }} />}
          {dynamicPaymentInput?.volume && dynamicPaymentProgress.stage === 'ready' && <>
            <input className="nst-input" value={vbfSuggestedPrice} onChange={e => setVbfSuggestedPrice(e.target.value)} placeholder="建议成交价" />
            <textarea className="nst-input" value={vbfEvidence} onChange={e => setVbfEvidence(e.target.value)} placeholder="成交依据" />
          </>}
          {['blocked', 'unverified'].includes(dynamicPaymentProgress.stage) && <ActionButton onClick={() => loadDynamicPaymentQuote()}>查询原任务状态（不收费）</ActionButton>}
          {dynamicPaymentProgress.stage === 'error' && !dynamicPaymentProgress.txHash && <ActionButton onClick={() => loadDynamicPaymentQuote()}>重新核验任务与费用</ActionButton>}
          {dynamicPaymentProgress.txHash && dynamicPaymentProgress.stage !== 'success' && <ActionButton onClick={checkDynamicPaymentReceipt}>查询交易结果（不重复提交）</ActionButton>}
          {dynamicPaymentProgress.stage === 'ready' && <ActionButton onClick={() => { if (dynamicPaymentQuote && !dynamicPaymentBusy.current) setDynamicPaymentConfirmation({ quote: dynamicPaymentQuote, price: vbfSuggestedPrice, evidence: vbfEvidence }); }} disabled={!dynamicPaymentQuote || (!dynamicPaymentInput?.volume && !dynamicPaymentChoices.some(choice => choice.available && choice.tier === dynamicPaymentInput?.tier)) || (dynamicPaymentInput?.volume && (!vbfSuggestedPrice || !vbfEvidence.trim()))}>确认并发起动态喂价</ActionButton>}
          {dynamicPaymentProgress.stage === 'success' && <ActionButton onClick={() => setDynamicPaymentOpen(false)}>完成</ActionButton>}
        </div>
      </Modal>
      <DynamicFeedConfirmation quote={dynamicPaymentConfirmation?.quote || null} onCancel={() => setDynamicPaymentConfirmation(null)} onConfirm={() => void confirmDynamicPayment()} />
      {dynamicPaymentHistory.length > 0 && <SectionCard title="动态喂价费用记录（当前钱包 · 本机已核验回执）">
        <div className="space-y-2 text-sm">{dynamicPaymentHistory.map(record => <div key={record.txHash} className="rounded-xl border border-border p-3 space-y-1">
          <div>订单 #{record.orderId} · 实际服务费 {record.amount} USDT · 网络 Gas {record.gas} BNB</div>
          <div className="break-all text-muted-foreground">付款方：{record.payer}</div>
          <a className="text-primary underline" href={`${getTargetChainConfig().blockExplorer}/tx/${record.txHash}`} target="_blank" rel="noreferrer">查看扣费交易 · 喂价请求 #{record.requestId}</a>
        </div>)}</div>
      </SectionCard>}
      <Modal open={vbfModalOpen} title={vbfExerciseTarget ? '发起行权喂价（跟量成交）' : '提交跟量成交价格'} onClose={() => setVbfModalOpen(false)}>
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">请输入建议成交价，并补充成交依据或参考说明。</div>
          <input className="nst-input" value={vbfSuggestedPrice} onChange={(e) => setVbfSuggestedPrice(e.target.value)} placeholder="建议成交价" />
          <textarea
            className="nst-input min-h-[120px] resize-none py-3"
            value={vbfEvidence}
            onChange={(e) => setVbfEvidence(e.target.value)}
            placeholder="成交依据、盘口说明、截图摘要等"
          />
          <div className="grid grid-cols-2 gap-3">
            <ActionButton variant="ghost" onClick={() => setVbfModalOpen(false)}>
              取消
            </ActionButton>
            <ActionButton onClick={handleVbfSubmit} disabled={!vbfSuggestedPrice || !vbfEvidence.trim() || workingOrderId === vbfOrderId}>
              提交建议价格
            </ActionButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default MyOrders;
