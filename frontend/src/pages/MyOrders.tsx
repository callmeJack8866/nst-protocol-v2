import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatUnits, parseUnits } from 'ethers';

import { useFeedProtocol, useOptions, useVolumeBasedFeed } from '../hooks';
import { useToast } from '../components/Toast';
import { useWalletContext } from '../context/WalletContext';
import { FEED_TIER, FEED_TYPE, ORDER_STATUS } from '../constants/orderStatus';
import { ActionButton, EmptyState, PillTab, SectionCard, StatusBadge } from '../components/UI';
import OrderDetailModal from '../components/OrderDetailModal';
import { registerNstArbitrationCase } from '../services/feedEngineArbitration';
import { formatCountdownToTimestamp } from '../utils/countdown';
import { getMarketListingExpiresAt, isMarketListingExpired } from '../utils/marketLifecycle';
import { getTargetChainConfig } from '../contracts/config';

type StatusFilter = 'all' | 'inquiry' | 'quote' | 'live' | 'settlement' | 'arbitration' | 'settled' | 'history';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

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

function formatPercentFromBp(value: any) {
  const num = Number(value || 0) / 100;
  return `${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function formatShortAddress(address?: string) {
  if (!address) return '--';
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function isSameAddress(left?: string, right?: string) {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

function formatCurrentMarginRatio(order: any) {
  const notional = toNumber(order.notionalUSDT);
  const currentMargin = toNumber(order.currentMargin ?? order.marginAmount);
  if (!notional) return '--';
  return `${((currentMargin / notional) * 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

const MONEY_FIELDS = new Set(['notionalUSDT', 'premiumAmount', 'marginAmount', 'initialMargin', 'currentMargin']);

const ORDER_DETAIL_FIELDS = [
  'orderId',
  'buyer',
  'seller',
  'underlyingName',
  'underlyingCode',
  'market',
  'country',
  'refPrice',
  'direction',
  'notionalUSDT',
  'strikePrice',
  'expiryTimestamp',
  'premiumRate',
  'premiumAmount',
  'initialMargin',
  'currentMargin',
  'minMarginRate',
  'maxPremiumRate',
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
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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
  if (nowTimestamp >= deadline) return '宸茶繃鏈燂紝涓嶅彲鎴愪氦';
  return `鍓╀綑 ${formatCountdownToTimestamp(deadline, nowTimestamp)}`;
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
  if (/user rejected|ACTION_REJECTED|4001/i.test(text)) {
    return '你已取消钱包确认，订单没有被取消。';
  }
  return err?.reason || err?.shortMessage || err?.message || '取消订单失败';
}

function getStatusValue(order: any) {
  return typeof order.status === 'bigint' ? Number(order.status) : Number(order.status || 0);
}

function getActiveQuotes(order: any) {
  const quotes = Array.isArray(order?.quotes) ? order.quotes : [];
  return quotes
    .filter((quote: any) => Number(quote.status || 0) === 0)
    .slice()
    .sort((a: any, b: any) => Number(a.premiumRate || 0) - Number(b.premiumRate || 0));
}

function getDisplayQuotes(order: any) {
  const quotes = Array.isArray(order?.quotes) ? order.quotes : [];
  return quotes.slice().sort((a: any, b: any) => {
    const statusDiff = Number(a.status || 0) - Number(b.status || 0);
    if (statusDiff !== 0) return statusDiff;
    return Number(a.premiumRate || 0) - Number(b.premiumRate || 0);
  });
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
  return '未知状态';
}

function getContractStructureLabel(value: any) {
  const normalized = Number(value || 0);
  if (normalized === 1) return '差价结构';
  if (normalized === 2) return '共赢结构';
  return '期权结构';
}

function getSellerTypeLabel(value: any) {
  const normalized = Number(value || 0);
  if (normalized === 1) return '席位卖方';
  if (normalized === 2) return '指定卖方';
  return '开放卖方';
}

function getFeedRuleLabel(value: any) {
  return Number(value || 0) === 1 ? '跟量成交' : '共识喂价';
}

function formatHoursFromSeconds(value: any) {
  const seconds = Number(value || 0);
  if (!seconds) return '--';
  return `${Math.max(1, Math.round(seconds / 3600))} 小时`;
}

function getQuoteStatusLabel(order: any) {
  const status = Number(order?.quoteStatus ?? order?.status ?? 0);
  if (status === 0) return '等待买方确认';
  if (status === 1) return '买方已接受';
  if (status === 2) return '买方已拒绝';
  if (status === 3) return '已失效';
  return '等待买方确认';
}

function getActiveQuoteCapacity(order: any) {
  const quotes = Array.isArray(order?.quotes) ? order.quotes : [];
  if (!quotes.length) return order?.sellerQuotePending ? 1 : 0;
  return quotes.filter((quote: any) => Number(quote.status || 0) === 0).length;
}

function getSellerQuotedBuyerValue(order: any, quoteKey: string, orderKey: string) {
  return order?.[quoteKey] || order?.[orderKey] || 0;
}

function SellerQuotePair({ label, value, highlight = false }: { label: string; value: ReactNode; highlight?: boolean }) {
  return (
    <div className="grid grid-cols-[0.95fr_1fr] gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={`font-medium ${highlight ? 'text-primary' : 'text-foreground'}`}>{value || '--'}</span>
    </div>
  );
}

function SellerQuoteChangeRow({
  label,
  original,
  changed,
}: {
  label: string;
  original: ReactNode;
  changed: ReactNode;
}) {
  const same = String(original ?? '') === String(changed ?? '');
  return (
    <div className="grid grid-cols-[1.2fr_0.8fr_0.25fr_0.8fr] items-center border-b border-border/50 px-3 py-2 text-xs last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-foreground">{original || '--'}</span>
      <span className="text-center text-muted-foreground">→</span>
      <span className={same ? 'text-muted-foreground' : 'font-semibold text-primary'}>{changed || '--'}</span>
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
      <span className={same ? 'text-muted-foreground' : 'font-semibold text-primary'}>{changed || '--'}</span>
      <span className={same ? 'text-muted-foreground' : 'font-semibold text-primary'}>{status}</span>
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

function hasMatched(status: number) {
  return status >= ORDER_STATUS.MATCHED && status !== ORDER_STATUS.CANCELLED;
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

function shouldRefreshPnlSnapshot(order: any) {
  const status = getStatusValue(order);
  return (
    status === ORDER_STATUS.LIVE ||
    status === ORDER_STATUS.WAITING_FINAL_FEED ||
    status === ORDER_STATUS.PENDING_SETTLEMENT ||
    status === ORDER_STATUS.ARBITRATION
  );
}

function getDirectionLabel(order: any) {
  return Number(order.direction || 0) === 0 ? '鐪嬫定 Call' : '鐪嬭穼 Put';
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

function getExerciseText(order: any, nowTimestamp = Math.floor(Date.now() / 1000)) {
  const exerciseDelay = Number(order.exerciseDelay || 0);
  const enableAt = getExerciseEnableAt(order);
  if (!enableAt) return '--';
  if (nowTimestamp >= enableAt) return `宸叉弧瓒?T+${exerciseDelay}锛屽彲鎻愬墠琛屾潈`;
  return `T+${exerciseDelay}锛?{formatDate(enableAt)} 鍚庡彲鎻愬墠琛屾潈锛屽墿浣?${formatCountdownToTimestamp(enableAt, nowTimestamp)}`;
}

function calculatePnL(order: any, view: 'buyer' | 'seller') {
  const notional = toNumber(order.notionalUSDT);
  const strikePrice = toNumber(order.strikePrice);
  const lastFeedPrice = toNumber(order.lastFeedPrice);
  const currentMargin = toNumber(order.currentMargin);
  const premium = toNumber(order.premiumAmount);

  if (!strikePrice || !lastFeedPrice || !notional) {
    return { value: 0, positive: true };
  }

  const direction = Number(order.direction || 0);
  const raw =
    direction === 0
      ? ((lastFeedPrice - strikePrice) / strikePrice) * notional
      : ((strikePrice - lastFeedPrice) / strikePrice) * notional;

  const buyerPayout = raw > 0 ? Math.min(raw, currentMargin) : 0;
  const buyerPnl = buyerPayout - premium;
  const sellerPnl = premium - buyerPayout;
  const result = view === 'buyer' ? buyerPnl : sellerPnl;
  return { value: result, positive: result >= 0 };
}

function getOrderSide(order: any, account?: string | null): 'buyer' | 'seller' {
  const seller = String(order?.seller || ZERO_ADDRESS).toLowerCase();
  return account && seller === account.toLowerCase() ? 'seller' : 'buyer';
}

function isSellerSideOrder(order: any, account?: string | null) {
  return getOrderSide(order, account) === 'seller' || Boolean(order?.sellerQuotePending);
}

function filterOrders(orders: any[], filter: StatusFilter) {
  return orders.filter((order) => {
    const status = getStatusValue(order);
    const buyer = String(order.buyer || ZERO_ADDRESS).toLowerCase();
    const isPublicSellerOrder = buyer === ZERO_ADDRESS.toLowerCase() && status === ORDER_STATUS.RFQ_CREATED;
    if (filter === 'all') return true;
    if (filter === 'inquiry') return status === ORDER_STATUS.RFQ_CREATED && !isPublicSellerOrder && !order.sellerQuotePending;
    if (filter === 'quote') return status === ORDER_STATUS.QUOTING || isPublicSellerOrder || Boolean(order.sellerQuotePending);
    if (filter === 'live') {
      return (
        status === ORDER_STATUS.MATCHED ||
        status === ORDER_STATUS.WAITING_INITIAL_FEED ||
        status === ORDER_STATUS.LIVE ||
        status === ORDER_STATUS.WAITING_FINAL_FEED
      );
    }
    if (filter === 'settlement') return status === ORDER_STATUS.PENDING_SETTLEMENT;
    if (filter === 'arbitration') return status === ORDER_STATUS.ARBITRATION;
    if (filter === 'settled') return status === ORDER_STATUS.SETTLED;
    if (filter === 'history') return status === ORDER_STATUS.LIQUIDATED || status === ORDER_STATUS.CANCELLED;
    return true;
  });
}

function Modal({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-4">
          <div className="text-base font-semibold text-foreground">{title}</div>
          <button type="button" onClick={onClose} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
            鍏抽棴
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function MyOrders() {
  const navigate = useNavigate();
  const { isConnected, account } = useWalletContext();
  const { showToast } = useToast();
  const targetChain = getTargetChainConfig();

  const {
    getBuyerOrders,
    getSellerOrders,
    getSellerQuotedOrders,
    getUserOrdersByScan,
    getQuotesForOrder,
    getOrder,
    createBuyerRFQ,
    createSellerOrder,
    acceptQuote,
    rejectQuote,
    earlyExercise,
    settleOrder,
    initiateArbitration,
    addMargin,
    withdrawExcessMargin,
    addBuyerMargin,
    withdrawBuyerExcessMargin,
    cancelBuyerRFQ,
    cancelSellerOrder,
  } = useOptions();

  const { requestFeed, isLoading: feedLoading } = useFeedProtocol();
  const { submitSuggestedPrice, isLoading: vbfLoading } = useVolumeBasedFeed();

  const [buyerOrders, setBuyerOrders] = useState<any[]>([]);
  const [sellerOrders, setSellerOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [refreshKey, setRefreshKey] = useState(0);
  const [workingOrderId, setWorkingOrderId] = useState<number | null>(null);
  const [detailOrderId, setDetailOrderId] = useState<number | null>(null);
  const [expandedBuyerInquiryIds, setExpandedBuyerInquiryIds] = useState<Record<number, boolean>>({});
  const [buyerInquiryConfirmedIds, setBuyerInquiryConfirmedIds] = useState<Record<number, boolean>>({});
  const [expandedSellerQuoteIds, setExpandedSellerQuoteIds] = useState<Record<number, boolean>>({});
  const [sellerQuoteDetailOpenIds, setSellerQuoteDetailOpenIds] = useState<Record<number, boolean>>({});
  const [sellerQuoteConfirmedIds, setSellerQuoteConfirmedIds] = useState<Record<number, boolean>>({});
  const [cancelTarget, setCancelTarget] = useState<{ order: any; isSellerOrder: boolean } | null>(null);

  const [marginModalOpen, setMarginModalOpen] = useState(false);
  const [marginAction, setMarginAction] = useState<'add' | 'withdraw'>('add');
  const [marginSide, setMarginSide] = useState<'buyer' | 'seller'>('seller');
  const [marginOrderId, setMarginOrderId] = useState<number | null>(null);
  const [marginAmount, setMarginAmount] = useState('');

  const [arbitrationOrderId, setArbitrationOrderId] = useState<number | null>(null);

  const [vbfModalOpen, setVbfModalOpen] = useState(false);
  const [vbfOrderId, setVbfOrderId] = useState<number | null>(null);
  const [vbfFeedType, setVbfFeedType] = useState<number>(FEED_TYPE.INITIAL);
  const [vbfSuggestedPrice, setVbfSuggestedPrice] = useState('');
  const [vbfEvidence, setVbfEvidence] = useState('');
  const [currentTime, setCurrentTime] = useState(() => Math.floor(Date.now() / 1000));
  const pnlRefreshInFlightRef = useRef(false);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isConnected) return;
    const timer = setInterval(() => setRefreshKey((prev) => prev + 1), 30000);
    return () => clearInterval(timer);
  }, [isConnected]);

  useEffect(() => {
    if (!isConnected || !account) return;

    const refreshPnlSnapshots = async () => {
      if (pnlRefreshInFlightRef.current) return;

      const sourceOrders = [...buyerOrders, ...sellerOrders];
      const activeOrderIds = sourceOrders.filter(shouldRefreshPnlSnapshot).map((order) => Number(order.orderId));
      if (activeOrderIds.length === 0) return;

      pnlRefreshInFlightRef.current = true;
      try {
        const updatedOrders = await Promise.all(activeOrderIds.map((orderId) => getOrder(orderId)));
        const updatedById = new Map(updatedOrders.map((order) => {
          const plainOrder = toPlainOrder(order);
          return [getOrderId(plainOrder), plainOrder];
        }));

        setBuyerOrders((prev) => prev.map((order) => updatedById.get(getOrderId(order)) ?? order));
        setSellerOrders((prev) => prev.map((order) => updatedById.get(getOrderId(order)) ?? order));
      } catch (err) {
        console.error('Failed to refresh order PnL snapshots:', err);
      } finally {
        pnlRefreshInFlightRef.current = false;
      }
    };

    const timer = setInterval(refreshPnlSnapshots, 1000);
    return () => clearInterval(timer);
  }, [account, buyerOrders, getOrder, isConnected, sellerOrders]);

  useEffect(() => {
    const load = async () => {
      if (!isConnected || !account) {
        setBuyerOrders([]);
        setSellerOrders([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const buyerIds = await getBuyerOrders();
        const sellerIds = await getSellerOrders();
        const [rawBuyerData, sellerData, sellerQuotedData, scannedData] = await Promise.all([
          Promise.all(buyerIds.map((id: number) => getOrder(Number(id)))),
          Promise.all(sellerIds.map((id: number) => getOrder(Number(id)))),
          getSellerQuotedOrders(),
          getUserOrdersByScan(),
        ]);
        const rawBuyerById = new Map<number, any>();
        [...rawBuyerData, ...scannedData.buyerOrders].forEach((order) => {
          const plainOrder = toPlainOrder(order);
          const orderId = getOrderId(plainOrder);
          if (orderId && !rawBuyerById.has(orderId)) rawBuyerById.set(orderId, plainOrder);
        });
        const rawBuyerOrders = Array.from(rawBuyerById.values()).filter((order) => {
          const buyer = String(readOrderField(order, 'buyer', 1) || ZERO_ADDRESS);
          return isSameAddress(buyer, account) && toNumber(order.notionalUSDT) > 0;
        });
        const buyerData = await Promise.all(
          rawBuyerOrders.map(async (order) => {
            const status = getStatusValue(order);
            if (status !== ORDER_STATUS.RFQ_CREATED && status !== ORDER_STATUS.QUOTING) return order;
            const quotes = await getQuotesForOrder(Number(order.orderId));
            return { ...order, quotes };
          })
        );
        const sellerById = new Map<number, any>();
        [...sellerData, ...sellerQuotedData, ...scannedData.sellerOrders].forEach((order) => {
          const plainOrder = toPlainOrder(order);
          const orderId = getOrderId(plainOrder);
          if (orderId && !sellerById.has(orderId)) sellerById.set(orderId, plainOrder);
        });
        const sellerOrdersWithQuotes = await Promise.all(
          Array.from(sellerById.values()).map(async (order) => {
            if (!order.sellerQuotePending) return order;
            const quotes = await getQuotesForOrder(Number(order.orderId));
            return { ...order, quotes };
          })
        );
        setBuyerOrders(buyerData);
        setSellerOrders(sellerOrdersWithQuotes);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [account, getBuyerOrders, getOrder, getQuotesForOrder, getSellerOrders, getSellerQuotedOrders, getUserOrdersByScan, isConnected, refreshKey]);

  const sourceOrders = useMemo(() => {
    const byId = new Map<number, any>();
    [...buyerOrders, ...sellerOrders].forEach((order) => {
      const orderId = Number(order.orderId || 0);
      if (orderId && !byId.has(orderId)) byId.set(orderId, order);
    });
    return Array.from(byId.values());
  }, [buyerOrders, sellerOrders]);
  const orders = useMemo(
    () => filterOrders(sourceOrders, statusFilter).slice().sort((a, b) => Number(b.orderId) - Number(a.orderId)),
    [sourceOrders, statusFilter]
  );

  const detailOrder = useMemo(() => {
    if (detailOrderId === null) return null;
    const rawOrder = [...buyerOrders, ...sellerOrders].find((order) => Number(order.orderId) === detailOrderId);
    return rawOrder ? normalizeOrderForDetail(rawOrder) : null;
  }, [buyerOrders, detailOrderId, sellerOrders]);

  const refreshOrders = () => setRefreshKey((prev) => prev + 1);

  const handleStandardFeed = async (orderId: number, feedType: number, successText: string) => {
    try {
      setWorkingOrderId(orderId);
      await requestFeed(orderId, feedType, FEED_TIER.TIER_5_3);
      showToast('success', successText);
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '鍠備环璇锋眰澶辫触');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const openVbfModal = (orderId: number, feedType: number) => {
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
    const orderId = Number(order.orderId);
    if (Number(order.feedRule || 0) === 1) {
      openVbfModal(orderId, FEED_TYPE.DYNAMIC);
      return;
    }
    await handleStandardFeed(orderId, FEED_TYPE.DYNAMIC, '已发起动态喂价');
  };

  const handleExercise = async (order: any) => {
    const orderId = Number(order.orderId);
    if (!getExerciseReady(order, currentTime)) {
      showToast('warning', getExerciseText(order, currentTime));
      return;
    }
    try {
      setWorkingOrderId(orderId);
      await earlyExercise(orderId);
      showToast('success', '已提交提前行权请求');
      if (Number(order.feedRule || 0) === 1) {
        openVbfModal(orderId, FEED_TYPE.FINAL);
      } else {
        await requestFeed(orderId, FEED_TYPE.FINAL, FEED_TIER.TIER_5_3);
        showToast('success', '终轮喂价请求已发出');
      }
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '鎻愬墠琛屾潈澶辫触');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleSettle = async (orderId: number) => {
    try {
      setWorkingOrderId(orderId);
      await settleOrder(orderId);
      showToast('success', '订单已完成结算');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '缁撶畻澶辫触');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const requestCancelOrder = (order: any, isSellerOrder: boolean) => {
    setCancelTarget({ order, isSellerOrder });
  };

  const handleCancelOrder = async () => {
    if (!cancelTarget) return;
    const { order, isSellerOrder } = cancelTarget;
    const orderId = Number(order.orderId);

    try {
      setWorkingOrderId(orderId);
      const latestOrder = await getOrder(orderId);
      if (!isCancelStillAvailable(latestOrder, isSellerOrder)) {
        showToast('error', '订单已成交或状态已变化，当前无法取消。页面已刷新最新状态。');
        setCancelTarget(null);
        refreshOrders();
        return;
      }

      if (isSellerOrder) {
        await cancelSellerOrder(orderId);
      } else {
        await cancelBuyerRFQ(orderId);
      }
      showToast('success', '订单已取消');
      setCancelTarget(null);
      refreshOrders();
    } catch (err: any) {
      showToast('error', getCancelErrorMessage(err));
      setCancelTarget(null);
      refreshOrders();
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleAcceptQuote = async (order: any, quote: any) => {
    const orderId = Number(order.orderId);
    if (isOpenOrderExpired(order, currentTime)) {
      showToast('error', '该询价单已过期，报价不可成交。');
      return;
    }
    try {
      setWorkingOrderId(orderId);
      await acceptQuote(Number(quote.quoteId), quote.premiumAmount, order.notionalUSDT);
      showToast('success', '宸查€夋嫨鍗栨柟鎶ヤ环鎴愪氦');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.shortMessage || err?.message || '选择报价失败，请刷新订单后重试');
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
      await rejectQuote(Number(quote.quoteId));
      showToast('success', '宸叉嫆缁濊鍗栨柟鎶ヤ环');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.shortMessage || err?.message || '拒绝报价失败，请刷新订单后重试');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const openMarginModal = (orderId: number, action: 'add' | 'withdraw', side: 'buyer' | 'seller') => {
    setMarginOrderId(orderId);
    setMarginAction(action);
    setMarginSide(side);
    setMarginAmount('');
    setMarginModalOpen(true);
  };

  const handleMarginSubmit = async () => {
    if (!marginOrderId || !marginAmount || Number(marginAmount) <= 0) return;
    try {
      setWorkingOrderId(marginOrderId);
      if (marginAction === 'add') {
        if (marginSide === 'buyer') {
          await addBuyerMargin(marginOrderId, marginAmount);
        } else {
          await addMargin(marginOrderId, marginAmount);
        }
        showToast('success', '淇濊瘉閲戝凡杩藉姞');
      } else {
        if (marginSide === 'buyer') {
          await withdrawBuyerExcessMargin(marginOrderId, marginAmount);
        } else {
          await withdrawExcessMargin(marginOrderId, marginAmount);
        }
        showToast('success', '瓒呴淇濊瘉閲戝凡鎻愬彇');
      }
      setMarginModalOpen(false);
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '保证金操作失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleArbitration = async () => {
    if (!arbitrationOrderId) return;
    const order = [...buyerOrders, ...sellerOrders].find((item) => Number(item.orderId) === arbitrationOrderId);
    try {
      setWorkingOrderId(arbitrationOrderId);
      if (order && getStatusValue(order) === ORDER_STATUS.ARBITRATION) {
        await registerNstArbitrationCase({ order });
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
        });
        showToast('success', '仲裁申请已提交，FeedEngine 仲裁案件已登记');
      } catch (registerError: any) {
        showToast('warning', registerError?.message ? `閾句笂浠茶宸叉垚鍔燂紝璁㈠崟宸茶繘鍏ヤ徊瑁佷腑锛涗絾 FeedEngine 鐧昏澶辫触锛?{registerError.message}` : '閾句笂浠茶宸叉垚鍔燂紝璁㈠崟宸茶繘鍏ヤ徊瑁佷腑锛涗絾 FeedEngine 鐧昏澶辫触');
      }
      setArbitrationOrderId(null);
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '浠茶鐢宠澶辫触');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleVbfSubmit = async () => {
    if (!vbfOrderId || !vbfSuggestedPrice || !vbfEvidence.trim()) return;
    try {
      setWorkingOrderId(vbfOrderId);
      await submitSuggestedPrice(vbfOrderId, vbfSuggestedPrice, vbfEvidence, vbfFeedType, vbfFeedType === FEED_TYPE.INITIAL);
      showToast('success', '寤鸿浠锋牸宸叉彁浜よ嚦璺熼噺鎴愪氦鍠備环娴佺▼');
      setVbfModalOpen(false);
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '鎻愪氦寤鸿浠锋牸澶辫触');
    } finally {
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
        showToast('error', getCancelErrorMessage(err));
        setWorkingOrderId(null);
        refreshOrders();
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
        showToast('error', getCancelErrorMessage(err));
        setWorkingOrderId(null);
        refreshOrders();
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
    const orderId = Number(order.orderId);
    try {
      setWorkingOrderId(orderId);
      await createBuyerRFQ({
        underlyingName: String(order.underlyingName || ''),
        underlyingCode: String(order.underlyingCode || ''),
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
        exerciseDelay: Number(order.exerciseDelay || 1),
        liquidationRule: Number(order.liquidationRule || 0),
        consecutiveDays: Number(order.consecutiveDays || 0),
        dailyLimitPercent: Number(order.dailyLimitPercent || 0),
        feedRule: Number(order.feedRule || 0),
      });
      showToast('success', '已快捷发布新的询价订单');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.shortMessage || err?.message || '蹇嵎鍙戝竷璇环澶辫触');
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
        exerciseDelay: Number(order.exerciseDelay || 1),
        feedRule: Number(order.feedRule || 0),
      });
      showToast('success', '宸插揩鎹峰彂甯冩柊鐨勫叕寮€鎶ヤ环');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.shortMessage || err?.message || '蹇嵎鍙戝竷鎶ヤ环澶辫触');
    } finally {
      setWorkingOrderId(null);
    }
  };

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

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <OrderDetailModal
        open={detailOrderId !== null && detailOrder !== null}
        order={detailOrder}
        title="订单详情"
        onClose={() => setDetailOrderId(null)}
      />

      <div className="sticky top-0 z-40 -mx-1 -mt-4 rounded-2xl border border-border/80 bg-background/95 px-3 py-3 shadow-[0_14px_32px_rgba(0,0,0,0.28)] backdrop-blur sm:px-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight text-foreground sm:text-3xl">我的订单</h1>
          </div>
        </div>
      </div>

      <SectionCard>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <PillTab
            options={statusFilterOptions}
            activeValue={statusFilter}
            onChange={(value) => setStatusFilter(value as StatusFilter)}
            className="w-full overflow-x-auto sm:w-auto"
          />
          <ActionButton variant="ghost" onClick={refreshOrders}>
            鍒锋柊璁㈠崟
          </ActionButton>
        </div>
      </SectionCard>

      {loading ? (
        <SectionCard>
          <div className="py-10 text-center text-sm text-muted-foreground">姝ｅ湪鍚屾閾句笂璁㈠崟...</div>
        </SectionCard>
      ) : orders.length === 0 ? (
        <EmptyState
          title="褰撳墠绛涢€変笅鏆傛棤璁㈠崟"
          message={`当前钱包 ${formatShortAddress(account || undefined)} 在 ${targetChain.name} 下没有可展示订单。若订单是用其他钱包创建的，请切换到对应钱包后刷新。`}
          action={
            <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
              <Link to="/buyer-hall">
                <ActionButton className="w-full">杩涘叆涔版柟澶у巺</ActionButton>
              </Link>
              <Link to="/seller-hall">
                <ActionButton className="w-full" variant="ghost">
                  杩涘叆鍗栨柟澶у巺
                </ActionButton>
              </Link>
            </div>
          }
        />
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const orderId = Number(order.orderId);
            const status = getStatusValue(order);
            const orderSide = getOrderSide(order, account);
            const pnl = calculatePnL(order, orderSide);
            const isSellerOrder = isSellerSideOrder(order, account);
            const canCancelOrder = isSellerOrder
              ? status === ORDER_STATUS.RFQ_CREATED
              : status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING;
            const busy = workingOrderId === orderId || feedLoading || vbfLoading;
            const rfqDeadline = getRfqDeadline(order);
            const openOrderExpired = isOpenOrderExpired(order, currentTime);
            const activeQuotes = !isSellerOrder ? getActiveQuotes(order) : [];
            const displayQuotes = !isSellerOrder ? getDisplayQuotes(order) : [];
            const isBuyerInquiryOrder = !isSellerOrder && (status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING);
            const buyerInquiryExpanded = isBuyerInquiryOrder ? (expandedBuyerInquiryIds[orderId] ?? statusFilter === 'inquiry') : false;
            const buyerInquiryConfirmed = Boolean(buyerInquiryConfirmedIds[orderId]);
            const primaryQuote = activeQuotes[0] ?? displayQuotes[0];
            const matched = hasMatched(status);
            const initialFeedReady = hasInitialFeed(status);
            const showPnL = initialFeedReady && Number(order.lastFeedPrice || 0) > 0;
            const isWaitingBuyerAcceptance = isSellerOrder && !matched;
            const showSellerQuoteSummary =
              isSellerOrder && (Number(order.premiumRate || 0) > 0 || Number(order.premiumAmount || 0) > 0);
            const sellerQuoteLabel = order.sellerQuotePending ? '针对买方报价' : '公开市场报价';
            const sellerQuoteExpanded = order.sellerQuotePending
              ? (expandedSellerQuoteIds[orderId] ?? statusFilter === 'quote')
              : false;
            const sellerQuoteDetailsOpen = Boolean(sellerQuoteDetailOpenIds[orderId]);
            const sellerQuoteConfirmed = Boolean(sellerQuoteConfirmedIds[orderId]);
            const quoteCapacity = getActiveQuoteCapacity(order);
            const sellerQuoteStatusLabel = getQuoteStatusLabel(order);
            const buyerInquiryStatusLabel = openOrderExpired
              ? '已过期'
              : activeQuotes.length > 0
                ? '已收到卖方报价'
                : '等待报价';
            const phaseLabel = isWaitingBuyerAcceptance
              ? '待买方接单'
              : status === ORDER_STATUS.MATCHED || status === ORDER_STATUS.WAITING_INITIAL_FEED
                ? '待初始喂价'
                : initialFeedReady
                  ? '鎸佷粨/缁撶畻闃舵'
                  : '璇环/鎶ヤ环闃舵';

            return (
              <SectionCard
                key={orderId}
                className={`overflow-hidden ${sellerQuoteExpanded || buyerInquiryExpanded ? 'border-primary/60 shadow-[0_0_0_1px_rgba(16,185,129,0.22)]' : ''}`}
                title={
                  order.sellerQuotePending ? (
                    <div className="grid w-full gap-3 md:grid-cols-[1.1fr_1.4fr_0.8fr_0.7fr_auto] md:items-center">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/35 bg-primary/10 text-primary">单</div>
                        <div className="min-w-0">
                          <div className="text-base font-semibold text-foreground">报价订单 {orderId}</div>
                          <div className="mt-1 text-xs text-muted-foreground">#{order.quoteId ? `R-${Number(order.quoteId).toString().padStart(4, '0')}` : `R-${orderId}`}</div>
                        </div>
                      </div>
                      <div className="border-border/70 md:border-l md:pl-4">
                        <div className="text-sm font-semibold text-foreground">{order.underlyingName} ({order.underlyingCode})</div>
                        <div className="mt-1 text-xs text-muted-foreground">{getContractStructureLabel(order.contractStructure)}</div>
                      </div>
                      <div className="border-border/70 md:border-l md:pl-4">
                        <div className="text-xs text-muted-foreground">{getDirectionLabel(order).replace(' Call', '').replace(' Put', '')}</div>
                        <div className="mt-1 text-sm font-semibold text-foreground">买方 <span className="text-primary">{quoteCapacity}</span> / 5</div>
                      </div>
                      <div className="border-border/70 md:border-l md:pl-4">
                        <div className="text-xs text-muted-foreground">剩余</div>
                        <div className="mt-1 text-sm font-semibold text-primary">{order.quoteExpiresAt ? formatCountdownToTimestamp(Number(order.quoteExpiresAt), currentTime) : getRfqDeadlineText(order, currentTime).replace('剩余 ', '')}</div>
                      </div>
                      <button
                        type="button"
                        className="flex items-center justify-end gap-2 text-sm font-semibold text-primary"
                        onClick={(event) => {
                          event.stopPropagation();
                          setExpandedSellerQuoteIds((prev) => ({ ...prev, [orderId]: !(prev[orderId] ?? statusFilter === 'quote') }));
                        }}
                      >
                        {sellerQuoteStatusLabel}
                        <span className="text-lg text-muted-foreground">{sellerQuoteExpanded ? '⌃' : '›'}</span>
                      </button>
                    </div>
                  ) : isBuyerInquiryOrder ? (
                    <div className="grid w-full gap-3 md:grid-cols-[1.1fr_1.4fr_0.8fr_0.7fr_auto] md:items-center">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/35 bg-primary/10 text-primary">询</div>
                        <div className="min-w-0">
                          <div className="text-base font-semibold text-foreground">询价订单 {orderId}</div>
                          <div className="mt-1 text-xs text-muted-foreground">#Q-{orderId.toString().padStart(5, '0')}</div>
                        </div>
                      </div>
                      <div className="border-border/70 md:border-l md:pl-4">
                        <div className="text-sm font-semibold text-foreground">{order.underlyingName} ({order.underlyingCode})</div>
                        <div className="mt-1 text-xs text-muted-foreground">{getContractStructureLabel(order.contractStructure)}</div>
                      </div>
                      <div className="border-border/70 md:border-l md:pl-4">
                        <div className="text-xs text-muted-foreground">{getDirectionLabel(order).replace(' Call', '').replace(' Put', '')}</div>
                        <div className="mt-1 text-sm font-semibold text-foreground">报价 <span className="text-primary">{activeQuotes.length}</span> / 5</div>
                      </div>
                      <div className="border-border/70 md:border-l md:pl-4">
                        <div className="text-xs text-muted-foreground">剩余</div>
                        <div className="mt-1 text-sm font-semibold text-primary">{getRfqDeadlineText(order, currentTime).replace('剩余 ', '')}</div>
                      </div>
                      <button
                        type="button"
                        className="flex items-center justify-end gap-2 text-sm font-semibold text-primary"
                        onClick={(event) => {
                          event.stopPropagation();
                          setExpandedBuyerInquiryIds((prev) => ({ ...prev, [orderId]: !(prev[orderId] ?? statusFilter === 'inquiry') }));
                        }}
                      >
                        {buyerInquiryStatusLabel}
                        <span className="text-lg text-muted-foreground">{buyerInquiryExpanded ? '⌃' : '›'}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-foreground">
                          {order.underlyingName} ({order.underlyingCode})
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">璁㈠崟 #{orderId}</div>
                      </div>
                      <StatusBadge status={openOrderExpired ? 'EXPIRED' : getStatusLabel(status)} customLabel={openOrderExpired ? '宸茶繃鏈燂紝涓嶅彲鎴愪氦' : undefined} />
                      {showSellerQuoteSummary ? (
                        <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-400/10 px-3 py-2 text-xs shadow-[0_0_18px_rgba(52,211,153,0.12)]">
                          <span className="text-emerald-300">{sellerQuoteLabel}</span>
                          <span className="font-semibold text-foreground">{formatPercentFromBp(order.premiumRate)}</span>
                          <span className="text-muted-foreground">/</span>
                          <span className="font-semibold text-emerald-200">{formatMoney(order.premiumAmount)}</span>
                        </div>
                      ) : null}
                    </div>
                  )
                }
                action={
                  order.sellerQuotePending || isBuyerInquiryOrder ? null :
                  <button
                    type="button"
                    className="text-sm font-medium text-primary"
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      setDetailOrderId(orderId);
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      setDetailOrderId(orderId);
                    }}
                  >
                    鏌ョ湅璇︽儏
                  </button>
                }
              >
                <div className="space-y-4">
                  {order.sellerQuotePending ? (
                    sellerQuoteExpanded ? (
                      <>
                        <div className="rounded-xl border border-border/80 bg-secondary/15">
                          <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
                            <div className="text-sm font-semibold text-foreground">原始买方询价摘要</div>
                            <ActionButton size="sm" variant="ghost" onClick={() => setDetailOrderId(orderId)}>
                              查看原始询价详情
                            </ActionButton>
                          </div>
                          <div className="grid gap-3 p-4 sm:grid-cols-2">
                            <SellerQuotePair label="标的名称" value={order.underlyingName || '--'} />
                            <SellerQuotePair label="标的代码" value={order.underlyingCode || '--'} />
                            <SellerQuotePair label="交易市场" value={order.market || '--'} />
                            <SellerQuotePair label="合约结构" value={getContractStructureLabel(order.contractStructure)} />
                            <SellerQuotePair label="方向" value={getDirectionLabel(order)} />
                            <SellerQuotePair label="名义本金" value={formatMoney(order.notionalUSDT)} />
                            <SellerQuotePair label="买方允许卖方类型" value="开放卖方 + 席位卖方" highlight />
                            <SellerQuotePair label="合约期限" value={order.expiryTimestamp && order.createdAt ? `${Math.max(1, Math.ceil((Number(order.expiryTimestamp) - Number(order.createdAt)) / 86400))} 天` : '--'} />
                            <SellerQuotePair label="最高开仓费率" value={formatPercentFromBp(order.maxPremiumRate)} highlight />
                            <SellerQuotePair label="最高可接受分成比例" value={formatPercentFromBp(order.profitShareRate || 0)} highlight />
                          </div>
                        </div>

                        <div className="rounded-xl border border-border/80 bg-secondary/15">
                          <div className="border-b border-border/70 px-4 py-3 text-sm font-semibold text-foreground">我的报价摘要</div>
                          <div className="grid gap-3 p-4 sm:grid-cols-2">
                            <SellerQuotePair label="买方最高开仓费率" value={formatPercentFromBp(order.maxPremiumRate)} highlight />
                            <SellerQuotePair label="我的报价开仓费率" value={formatPercentFromBp(order.premiumRate)} highlight />
                            <SellerQuotePair label="买方最高可接受分成比例" value={formatPercentFromBp(order.profitShareRate || 0)} />
                            <SellerQuotePair label="我的要求分成比例" value={formatPercentFromBp(order.profitShareRate || 0)} />
                            <SellerQuotePair label="结算币种" value="USDT" />
                            <SellerQuotePair label="报价状态" value={sellerQuoteStatusLabel} highlight />
                            <SellerQuotePair label="买方允许卖方类型" value="开放卖方 + 席位卖方" highlight />
                            <SellerQuotePair label="我的实际参与身份" value={getSellerTypeLabel(order.sellerType)} highlight />
                          </div>
                        </div>

                        <div className="rounded-xl border border-border/80 bg-secondary/15">
                          <div className="border-b border-border/70 px-4 py-3 text-sm font-semibold text-foreground">我的修改条款摘要</div>
                          <div className="grid gap-4 p-4 lg:grid-cols-2">
                            <div className="rounded-lg border border-border/70 bg-background/35">
                              <div className="border-b border-border/60 px-3 py-2 text-sm font-semibold text-foreground">A. 买方资金责任修改</div>
                              <SellerQuoteChangeRow label="买方初始保证金率" original={formatPercentFromBp(order.buyerMarginRate)} changed={formatPercentFromBp(getSellerQuotedBuyerValue(order, 'quoteBuyerMarginRate', 'buyerMarginRate'))} />
                              <SellerQuoteChangeRow label="买方追保触发线" original={formatPercentFromBp(order.buyerLiquidationMarginRate)} changed={formatPercentFromBp(getSellerQuotedBuyerValue(order, 'quoteBuyerLiquidationMarginRate', 'buyerLiquidationMarginRate'))} />
                              <div className="px-3 py-2 text-xs text-muted-foreground">其它买方资金条款沿用买方原始规则。</div>
                            </div>
                            <div className="rounded-lg border border-border/70 bg-background/35">
                              <div className="border-b border-border/60 px-3 py-2 text-sm font-semibold text-foreground">B. 卖方保证金规则修改</div>
                              <SellerQuoteChangeRow label="最低卖方初始保证金率" original={formatPercentFromBp(order.minMarginRate)} changed={formatPercentFromBp(order.marginRate)} />
                              <SellerQuoteChangeRow label="卖方追保时限" original={formatHoursFromSeconds(order.marginCallDeadline)} changed={formatHoursFromSeconds(order.sellerMarginCallDeadline)} />
                              <SellerQuoteChangeRow label="卖方补足目标线" original={formatPercentFromBp(order.sellerMaintenanceMarginRate)} changed={formatPercentFromBp(order.sellerMaintenanceMarginRate)} />
                              <div className="px-3 py-2 text-xs text-muted-foreground">其余卖方保证金条款沿用买方原始规则。</div>
                            </div>
                            <div className="rounded-lg border border-border/70 bg-background/35 lg:col-span-1">
                              <div className="border-b border-border/60 px-3 py-2 text-sm font-semibold text-foreground">C. 执行规则修改</div>
                              <SellerQuoteChangeRow label="浮动比例" original={formatPercentFromBp(order.dailyLimitPercent)} changed={formatPercentFromBp(order.dailyLimitPercent)} />
                              <SellerQuoteChangeRow label="强平规则" original={Number(order.liquidationRule || 0) === 0 ? '接受强平' : '不接受强平'} changed={Number(order.liquidationRule || 0) === 0 ? '接受强平' : '不接受强平'} />
                              <SellerQuoteChangeRow label="喂价规则" original={getFeedRuleLabel(order.feedRule)} changed={getFeedRuleLabel(order.feedRule)} />
                              <div className="px-3 py-2 text-xs text-muted-foreground">其余条款沿用买方原始规则。</div>
                            </div>
                          </div>
                        </div>

                        <div className="rounded-xl border border-border/80 bg-secondary/15">
                          <button
                            type="button"
                            className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-foreground"
                            onClick={() => setSellerQuoteDetailOpenIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }))}
                          >
                            完整报价详情
                            <span className="text-lg text-muted-foreground">{sellerQuoteDetailsOpen ? '⌃' : '⌄'}</span>
                          </button>
                          {sellerQuoteDetailsOpen ? (
                            <div className="grid gap-3 border-t border-border/70 p-4 sm:grid-cols-2">
                              <SellerQuotePair label="报价编号" value={order.quoteId ? `#${order.quoteId}` : '--'} />
                              <SellerQuotePair label="报价金额" value={formatMoney(order.premiumAmount)} />
                              <SellerQuotePair label="保证金金额" value={formatMoney(order.marginAmount)} />
                              <SellerQuotePair label="隔夜利息" value={formatPercentFromBp(order.overnightRateBp)} />
                              <SellerQuotePair label="连续天数" value={`${Number(order.consecutiveDays || 0)} 天`} />
                              <SellerQuotePair label="仲裁窗口" value={formatHoursFromSeconds(order.arbitrationWindow)} />
                            </div>
                          ) : null}
                        </div>

                        <label className="flex items-center gap-3 text-sm text-muted-foreground">
                          <input
                            type="checkbox"
                            className="h-5 w-5 rounded border-border bg-background"
                            checked={sellerQuoteConfirmed}
                            onChange={(event) => setSellerQuoteConfirmedIds((prev) => ({ ...prev, [orderId]: event.target.checked }))}
                          />
                          我已确认我的报价条款、修改内容、费用与结算规则。
                        </label>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <ActionButton variant="ghost" onClick={() => requestCancelOrder(order, true)} disabled={busy || Number(order.quoteStatus ?? 0) !== 0}>
                            撤回报价
                          </ActionButton>
                          <ActionButton onClick={() => setSellerQuoteDetailOpenIds((prev) => ({ ...prev, [orderId]: true }))}>
                            查看提交记录
                          </ActionButton>
                        </div>
                      </>
                    ) : null
                  ) : isBuyerInquiryOrder ? (
                    buyerInquiryExpanded ? (
                      <>
                        <div className="rounded-xl border border-border/80 bg-secondary/15">
                          <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
                            <div className="text-sm font-semibold text-foreground">原始询价订单摘要</div>
                            <ActionButton size="sm" variant="ghost" onClick={() => setDetailOrderId(orderId)}>
                              查看原始询价详情
                            </ActionButton>
                          </div>
                          <div className="grid gap-3 p-4 sm:grid-cols-2">
                            <SellerQuotePair label="标的名称" value={order.underlyingName || '--'} />
                            <SellerQuotePair label="标的代码" value={order.underlyingCode || '--'} />
                            <SellerQuotePair label="交易市场" value={order.market || '--'} />
                            <SellerQuotePair label="合约结构" value={getContractStructureLabel(order.contractStructure)} />
                            <SellerQuotePair label="方向" value={getDirectionLabel(order)} />
                            <SellerQuotePair label="名义本金" value={formatMoney(order.notionalUSDT)} />
                            <SellerQuotePair label="结算币种" value="USDT" />
                            <SellerQuotePair label="合约期限" value={order.expiryTimestamp && order.createdAt ? `${Math.max(1, Math.ceil((Number(order.expiryTimestamp) - Number(order.createdAt)) / 86400))} 天` : '--'} />
                            <SellerQuotePair label="最高开仓费率" value={formatPercentFromBp(order.maxPremiumRate)} highlight />
                            <SellerQuotePair label="最高可接受分成比例" value={formatPercentFromBp(order.profitShareRate || 0)} highlight />
                          </div>
                        </div>

                        <div className="rounded-xl border border-border/80 bg-secondary/15">
                          <div className="border-b border-border/70 px-4 py-3 text-sm font-semibold text-foreground">报价条款摘要</div>
                          <div className="grid gap-3 p-4 sm:grid-cols-2">
                            <SellerQuotePair label="买方最高开仓费率" value={formatPercentFromBp(order.maxPremiumRate)} highlight />
                            <SellerQuotePair label="卖方报价开仓费率" value={primaryQuote ? formatPercentFromBp(primaryQuote.premiumRate) : '等待卖方报价'} highlight />
                            <SellerQuotePair label="买方最高可接受分成比例" value={formatPercentFromBp(order.profitShareRate || 0)} />
                            <SellerQuotePair label="卖方要求分成比例" value={primaryQuote ? formatPercentFromBp(primaryQuote.profitShareRate || 0) : '等待卖方报价'} />
                            <SellerQuotePair label="结算币种" value="USDT" />
                            <SellerQuotePair label="报价状态" value={primaryQuote ? getQuoteStatusText(primaryQuote, order) : '等待报价'} highlight />
                          </div>
                        </div>

                        <div className="rounded-xl border border-border/80 bg-secondary/15">
                          <div className="border-b border-border/70 px-4 py-3 text-sm font-semibold text-foreground">4.1 买方资金责任（可协商）</div>
                          <div className="grid grid-cols-[1fr_0.8fr_0.8fr_0.6fr] border-b border-border/60 px-3 py-2 text-xs text-muted-foreground">
                            <span>参数</span><span>买方原值</span><span>买方修改为</span><span>状态</span>
                          </div>
                          <BuyerInquiryChangeRow label="买方初始保证金率" original={formatPercentFromBp(order.buyerMarginRate)} changed={primaryQuote ? formatPercentFromBp(primaryQuote.buyerMarginRate) : '--'} />
                          <BuyerInquiryChangeRow label="买方追加保证金率" original={formatPercentFromBp(order.buyerAdditionalMarginRate)} changed={primaryQuote ? formatPercentFromBp(primaryQuote.buyerAdditionalMarginRate) : '--'} />
                          <BuyerInquiryChangeRow label="买方追保触发线" original={formatPercentFromBp(order.buyerLiquidationMarginRate)} changed={primaryQuote ? formatPercentFromBp(primaryQuote.buyerLiquidationMarginRate) : '--'} />
                          <BuyerInquiryChangeRow label="买方追保时限" original={formatHoursFromSeconds(order.buyerMarginCallDeadline)} changed={primaryQuote ? formatHoursFromSeconds(primaryQuote.buyerMarginCallDeadline) : '--'} />
                          <BuyerInquiryChangeRow label="浮动补足目标线" original={formatPercentFromBp(order.buyerMaintenanceMarginRate)} changed={primaryQuote ? formatPercentFromBp(primaryQuote.buyerMaintenanceMarginRate) : '--'} />
                          <BuyerInquiryChangeRow label="买方可提取保证金比例" original={formatPercentFromBp(order.buyerWithdrawableMarginRate)} changed={primaryQuote ? formatPercentFromBp(primaryQuote.buyerWithdrawableMarginRate) : '--'} />
                        </div>

                        <div className="rounded-xl border border-border/80 bg-secondary/15 p-4">
                          <div className="mb-3 text-sm font-semibold text-foreground">4.2 卖方参与方式与信用规则（只读）</div>
                          <div className="space-y-2 text-sm text-muted-foreground">
                            <div>买方允许卖方类型：<span className="font-medium text-foreground">开放卖方 + 席位卖方</span></div>
                            <div>本次报价参与身份：<span className="font-medium text-foreground">{primaryQuote ? getSellerTypeLabel(primaryQuote.sellerType) : '等待卖方报价'}</span></div>
                            <div className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-primary">当前钱包已通过席位卖方校验，可按席位卖方身份报价。</div>
                            <div className="rounded-xl border border-sky-400/25 bg-sky-400/10 px-4 py-3 text-sky-100">本次报价以席位卖方身份参与，按平台席位信用规则履约，不适用卖方保证金参数修改。</div>
                          </div>
                        </div>

                        <div className="rounded-xl border border-border/80 bg-secondary/15">
                          <div className="border-b border-border/70 px-4 py-3 text-sm font-semibold text-foreground">4.3 执行规则（可协商）</div>
                          <div className="grid grid-cols-[1fr_0.8fr_0.8fr_0.6fr] border-b border-border/60 px-3 py-2 text-xs text-muted-foreground">
                            <span>条款</span><span>买方原值</span><span>买方修改为</span><span>状态</span>
                          </div>
                          <BuyerInquiryChangeRow label="买方初始保证金率" original={formatPercentFromBp(order.buyerMarginRate)} changed={formatPercentFromBp(order.buyerMarginRate)} />
                          <BuyerInquiryChangeRow label="买方追保触发线" original={formatPercentFromBp(order.buyerLiquidationMarginRate)} changed={formatPercentFromBp(order.buyerLiquidationMarginRate)} />
                          <BuyerInquiryChangeRow label="最低卖方初始保证金率" original={formatPercentFromBp(order.minMarginRate)} changed={primaryQuote ? formatPercentFromBp(primaryQuote.marginRate) : '--'} />
                          <BuyerInquiryChangeRow label="卖方追保时限" original={formatHoursFromSeconds(order.sellerMarginCallDeadline || order.marginCallDeadline)} changed={primaryQuote ? formatHoursFromSeconds(primaryQuote.sellerMarginCallDeadline) : '--'} />
                          <BuyerInquiryChangeRow label="浮动比例" original={formatPercentFromBp(order.dailyLimitPercent)} changed={primaryQuote ? formatPercentFromBp(primaryQuote.dailyLimitPercent) : '--'} />
                          <div className="px-3 py-2 text-xs text-muted-foreground">其余条款沿用买方原始规则。</div>
                        </div>

                        <div className="rounded-xl border border-border/80 bg-secondary/15">
                          <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-foreground">
                            收益与费用条款
                            <span className="text-lg text-muted-foreground">⌄</span>
                          </button>
                        </div>

                        <div className="rounded-xl border border-border/80 bg-secondary/15 px-4 py-3">
                          <div className="text-sm font-semibold text-foreground">风险与结算确认</div>
                          <label className="mt-3 flex items-center gap-3 text-sm text-muted-foreground">
                            <input
                              type="checkbox"
                              className="h-5 w-5 rounded border-border bg-background"
                              checked={buyerInquiryConfirmed}
                              onChange={(event) => setBuyerInquiryConfirmedIds((prev) => ({ ...prev, [orderId]: event.target.checked }))}
                            />
                            我已确认卖方参与方式、修改内容、费用与结算规则。
                          </label>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <ActionButton variant="ghost" onClick={() => primaryQuote && handleRejectQuote(order, primaryQuote)} disabled={busy || !primaryQuote || openOrderExpired || Number(primaryQuote.status || 0) !== 0}>
                            拒绝报价
                          </ActionButton>
                          <ActionButton onClick={() => primaryQuote && handleAcceptQuote(order, primaryQuote)} disabled={busy || !buyerInquiryConfirmed || !primaryQuote || openOrderExpired || Number(primaryQuote.status || 0) !== 0}>
                            接受报价
                          </ActionButton>
                        </div>
                      </>
                    ) : null
                  ) : (
                    <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">鏂瑰悜</div>
                      <div className="mt-2 text-base font-semibold text-foreground">{getDirectionLabel(order)}</div>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">鍚嶄箟鏈噾</div>
                      <div className="mt-2 text-base font-semibold text-foreground">{formatMoney(order.notionalUSDT)}</div>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">{showPnL ? '最新盈亏' : '当前阶段'}</div>
                      {showPnL ? (
                        <div className={`mt-2 text-base font-semibold ${pnl.positive ? 'text-primary' : 'text-rose-400'}`}>
                          {pnl.positive ? '+' : '-'}${Math.abs(pnl.value).toFixed(2)}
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
                      <div className="text-xs text-muted-foreground">鍒版湡鏃堕棿</div>
                      <div className="mt-2 text-sm font-semibold text-foreground">{formatDate(order.expiryTimestamp)}</div>
                    </div>
                    {rfqDeadline ? (
                      <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-3">
                        <div className="text-xs text-amber-200/80">璇环鎴</div>
                        <div className="mt-2 text-sm font-semibold text-foreground">{formatDate(rfqDeadline)}</div>
                        <div className={`mt-1 text-xs ${currentTime >= rfqDeadline ? 'text-rose-300' : 'text-amber-200'}`}>
                          {getRfqDeadlineText(order, currentTime)}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-border bg-secondary/20 p-4 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">鏈熷垵浠锋牸</span>
                        <span className="font-medium text-foreground">{formatMoney(order.strikePrice || order.refPrice)}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-muted-foreground">最新喂价</span>
                        <span className="font-medium text-foreground">{initialFeedReady ? formatMoney(order.lastFeedPrice) : '待初始喂价'}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-muted-foreground">期权费</span>
                        <span className="font-medium text-foreground">{formatMoney(order.premiumAmount)}</span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-border bg-secondary/20 p-4 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">当前保证金</span>
                        <span className="font-medium text-foreground">{formatMoney(order.currentMargin ?? order.marginAmount)}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-muted-foreground">当前保证金比例</span>
                        <span className="font-medium text-foreground">{matched ? formatCurrentMarginRatio(order) : '接单后计算'}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-muted-foreground">鎻愬墠琛屾潈</span>
                        <span className="font-medium text-foreground">{initialFeedReady ? getExerciseText(order, currentTime) : '持仓后可用'}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-muted-foreground">鍠備环瑙勫垯</span>
                        <span className="font-medium text-foreground">{Number(order.feedRule || 0) === 1 ? '璺熼噺鎴愪氦' : '鏍囧噯鍠備环'}</span>
                      </div>
                    </div>
                  </div>

                  {!isSellerOrder && (status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING) ? (
                    <div className="rounded-xl border border-primary/25 bg-primary/10 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-foreground">鍗栨柟鎶ヤ环</div>
                          <div className="mt-1 text-xs text-muted-foreground">
                            {openOrderExpired ? '该询价单已过期，已有报价不可成交。' : activeQuotes.length > 0 ? `已收到 ${activeQuotes.length} 个有效报价，可选择成交。` : '订单已进入报价中，正在同步卖方报价。'}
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
                                <div className="text-xs text-muted-foreground">鍗栨柟鍦板潃</div>
                                <div className="mt-1 font-medium text-foreground">{formatShortAddress(quote.seller)}</div>
                              </div>
                              <div>
                                <div className="text-xs text-muted-foreground">鏈熸潈璐圭巼</div>
                                <div className="mt-1 font-medium text-foreground">{formatPercentFromBp(quote.premiumRate)}</div>
                              </div>
                              <div>
                                <div className="text-xs text-muted-foreground">淇濊瘉閲戠巼</div>
                                <div className="mt-1 font-medium text-foreground">{formatPercentFromBp(quote.marginRate)}</div>
                              </div>
                              <div className="text-xs text-muted-foreground">{getQuoteStatusText(quote, order)}</div>
                              <ActionButton size="sm" onClick={() => handleAcceptQuote(order, quote)} disabled={busy || openOrderExpired || Number(quote.status || 0) !== 0}>
                                {openOrderExpired ? '已过期' : busy ? '确认中...' : '选择成交'}
                              </ActionButton>
                              {Number(quote.status || 0) === 0 ? (
                                <ActionButton size="sm" variant="ghost" onClick={() => handleRejectQuote(order, quote)} disabled={busy || openOrderExpired}>
                                  鎷掔粷鎶ヤ环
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
                        {busy ? '澶勭悊涓?..' : '鍙栨秷璁㈠崟'}
                      </ActionButton>
                    ) : null}

                    {!isSellerOrder && (status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING || status === ORDER_STATUS.CANCELLED || openOrderExpired) ? (
                      openOrderExpired ? (
                        <>
                          <ActionButton onClick={() => quickRepublishBuyerRFQ(order)} disabled={busy}>
                            蹇嵎鍙戝竷
                          </ActionButton>
                          <ActionButton variant="ghost" onClick={() => republishBuyerRFQ(order)} disabled={busy}>
                            澶嶅埗骞剁紪杈?                          </ActionButton>
                        </>
                      ) : (
                        <ActionButton onClick={() => republishBuyerRFQ(order)} disabled={busy}>
                          閲嶆柊鍙戝竷璇环
                        </ActionButton>
                      )
                    ) : null}

                    {isSellerOrder && !order.sellerQuotePending && (status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.CANCELLED || openOrderExpired) ? (
                      openOrderExpired ? (
                        <>
                          <ActionButton onClick={() => quickRepublishSellerOrder(order)} disabled={busy}>
                            蹇嵎鍙戝竷
                          </ActionButton>
                          <ActionButton variant="ghost" onClick={() => republishSellerOrder(order)} disabled={busy}>
                            澶嶅埗骞剁紪杈?                          </ActionButton>
                        </>
                      ) : (
                        <ActionButton onClick={() => republishSellerOrder(order)} disabled={busy}>
                          閲嶆柊鍙戝竷鎶ヤ环
                        </ActionButton>
                      )
                    ) : null}

                    {!isSellerOrder && status === ORDER_STATUS.MATCHED ? (
                      <ActionButton onClick={() => handleInitialFeed(order)} disabled={busy}>
                        {busy ? '澶勭悊涓?..' : '鍙戣捣鍒濆鍠備环'}
                      </ActionButton>
                    ) : null}

                    {isSellerOrder && status === ORDER_STATUS.MATCHED ? (
                      <div className="col-span-full rounded-xl border border-border bg-secondary/20 px-4 py-3 text-sm text-muted-foreground">
                        鈴?绛夊緟涔版柟鍙戣捣鍒濆鍠備环...
                      </div>
                    ) : null}

                    {status === ORDER_STATUS.LIVE ? (
                      <ActionButton variant="ghost" onClick={() => handleDynamicFeed(order)} disabled={busy}>
                        {busy ? '处理中...' : '发起动态喂价'}
                      </ActionButton>
                    ) : null}

                    {!isSellerOrder && status === ORDER_STATUS.LIVE ? (
                      <ActionButton onClick={() => handleExercise(order)} disabled={busy || !getExerciseReady(order, currentTime)}>
                        {getExerciseReady(order, currentTime) ? '提前行权' : '未到提前行权时间'}
                      </ActionButton>
                    ) : null}

                    {!isSellerOrder && status === ORDER_STATUS.LIVE ? (
                      <>
                        <ActionButton onClick={() => openMarginModal(orderId, 'add', 'buyer')} disabled={busy}>
                          追加买方保证金
                        </ActionButton>
                        <ActionButton variant="ghost" onClick={() => openMarginModal(orderId, 'withdraw', 'buyer')} disabled={busy}>
                          提取买方超额保证金
                        </ActionButton>
                      </>
                    ) : null}

                    {isSellerOrder && (status === ORDER_STATUS.LIVE || status === ORDER_STATUS.WAITING_FINAL_FEED) ? (
                      <>
                        <ActionButton onClick={() => openMarginModal(orderId, 'add', 'seller')} disabled={busy}>
                          杩藉姞淇濊瘉閲?
                        </ActionButton>
                        <ActionButton variant="ghost" onClick={() => openMarginModal(orderId, 'withdraw', 'seller')} disabled={busy}>
                          鎻愬彇瓒呴淇濊瘉閲?
                        </ActionButton>
                      </>
                    ) : null}

                    {status === ORDER_STATUS.PENDING_SETTLEMENT ? (
                      <>
                        <ActionButton onClick={() => handleSettle(orderId)} disabled={busy}>
                          鎵ц缁撶畻
                        </ActionButton>
                        <ActionButton variant="ghost" onClick={() => setArbitrationOrderId(orderId)} disabled={busy}>
                          鍙戣捣浠茶
                        </ActionButton>
                      </>
                    ) : null}

                    {status === ORDER_STATUS.ARBITRATION ? (
                      <ActionButton variant="ghost" onClick={() => setArbitrationOrderId(orderId)} disabled={busy}>
                        閲嶈瘯 FeedEngine 鐧昏
                      </ActionButton>
                    ) : null}
                  </div>
                    </>
                  )}
                </div>
              </SectionCard>
            );
          })}
        </div>
      )}

      <Modal open={cancelTarget !== null} title="纭鍙栨秷璁㈠崟" onClose={() => setCancelTarget(null)}>
        {cancelTarget ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-400/25 bg-amber-400/10 px-4 py-3">
              <div className="text-sm font-semibold text-foreground">
                {cancelTarget.order.underlyingName} ({cancelTarget.order.underlyingCode}) 路 璁㈠崟 #{Number(cancelTarget.order.orderId)}
              </div>
              <div className="mt-2 text-sm leading-6 text-muted-foreground">
                {cancelTarget.isSellerOrder
                  ? '取消卖方挂单后，未成交保证金会按合约规则退回。确认前会重新检查链上状态。'
                  : '取消买方询价后，该订单将不再接收报价。确认前会重新检查链上状态。'}
              </div>
            </div>
            <div className="text-xs leading-5 text-muted-foreground">
              濡傛灉璁㈠崟宸茬粡鍦ㄤ綘纭鍓嶈鎺ュ崟鎴栫姸鎬佸彂鐢熷彉鍖栵紝绯荤粺浼氬仠姝㈠彇娑堝苟鎻愮ず鈥滃凡鎴愪氦/鏃犳硶鍙栨秷鈥濓紝涓嶄細鎶婇〉闈㈠仠鐣欏湪鏃х姸鎬併€?            </div>
            <div className="grid grid-cols-2 gap-3">
              <ActionButton variant="ghost" onClick={() => setCancelTarget(null)} disabled={workingOrderId === Number(cancelTarget.order.orderId)}>
                鏆備笉鍙栨秷
              </ActionButton>
              <ActionButton onClick={handleCancelOrder} disabled={workingOrderId === Number(cancelTarget.order.orderId)}>
                {workingOrderId === Number(cancelTarget.order.orderId) ? '澶勭悊涓?..' : '纭鍙栨秷'}
              </ActionButton>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={marginModalOpen} title={`${marginSide === 'buyer' ? '买方' : '卖方'}${marginAction === 'add' ? '追加保证金' : '提取超额保证金'}`} onClose={() => setMarginModalOpen(false)}>
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">
            {marginAction === 'add' ? '输入本次需要追加的保证金额度。' : '仅可提取超出当前保证金底线的余额。'}
          </div>
          <input className="nst-input" value={marginAmount} onChange={(e) => setMarginAmount(e.target.value)} placeholder="杈撳叆 USDT 閲戦" />
          <div className="grid grid-cols-2 gap-3">
            <ActionButton variant="ghost" onClick={() => setMarginModalOpen(false)}>
              鍙栨秷
            </ActionButton>
            <ActionButton onClick={handleMarginSubmit} disabled={!marginAmount || Number(marginAmount) <= 0}>
              纭鎻愪氦
            </ActionButton>
          </div>
        </div>
      </Modal>

      <Modal
        open={arbitrationOrderId !== null}
        title={
          [...buyerOrders, ...sellerOrders].some((item) => Number(item.orderId) === arbitrationOrderId && getStatusValue(item) === ORDER_STATUS.ARBITRATION)
            ? '鐧昏 FeedEngine 浠茶'
            : '鍙戣捣浠茶'
        }
        onClose={() => setArbitrationOrderId(null)}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">
            {[...buyerOrders, ...sellerOrders].some((item) => Number(item.orderId) === arbitrationOrderId && getStatusValue(item) === ORDER_STATUS.ARBITRATION)
              ? '该订单链上已经进入仲裁中。本次只会重试 FeedEngine 仲裁案件登记，不会再次发起链上交易。'
              : '发起仲裁将支付 30 USDT 仲裁费，并进入高级喂价复核流程。'}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <ActionButton variant="ghost" onClick={() => setArbitrationOrderId(null)}>
              鍙栨秷
            </ActionButton>
            <ActionButton onClick={handleArbitration}>纭鍙戣捣</ActionButton>
          </div>
        </div>
      </Modal>

      <Modal open={vbfModalOpen} title="鎻愪氦璺熼噺鎴愪氦浠锋牸" onClose={() => setVbfModalOpen(false)}>
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">请输入建议成交价，并补充成交依据或参考说明。</div>
          <input className="nst-input" value={vbfSuggestedPrice} onChange={(e) => setVbfSuggestedPrice(e.target.value)} placeholder="建议成交价" />
          <textarea
            className="nst-input min-h-[120px] resize-none py-3"
            value={vbfEvidence}
            onChange={(e) => setVbfEvidence(e.target.value)}
            placeholder="鎴愪氦渚濇嵁銆佺洏鍙ｈ鏄庛€佹埅鍥炬憳瑕佺瓑"
          />
          <div className="grid grid-cols-2 gap-3">
            <ActionButton variant="ghost" onClick={() => setVbfModalOpen(false)}>
              鍙栨秷
            </ActionButton>
            <ActionButton onClick={handleVbfSubmit} disabled={!vbfSuggestedPrice || !vbfEvidence.trim()}>
              鎻愪氦寤鸿浠锋牸
            </ActionButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default MyOrders;
