import { type InputHTMLAttributes, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { usdtToNumber } from '../utils/transformers';
import { useOptions } from '../hooks';
import { useSeatManager } from '../hooks/useSeatManager';
import { useWalletContext } from '../context/WalletContext';
import { useAlertDraft } from '../hooks/useAlertDraft';
import { requireTradingChannel } from '../services/tradeAlerts';
import { ActionButton, EmptyState, LoadingState, PageHeader, PillTab, SectionCard } from '../components/UI';
import { useToast } from '../components/Toast';
import OrderDetailModal from '../components/OrderDetailModal';
import HallOrderCard from '../components/HallOrderCard';
import QuoteSubmissionConfirmModal from '../components/QuoteSubmissionConfirmModal';
import { getPremiumRateLimitError, getQuoteSubmissionRoute } from '../utils/quoteRouting';
import { orderMatchesAssetPresetSearch } from '../constants/assetPresets';
import { BEIJING_TIME_ZONE, formatBeijingDateTime } from '../utils/beijingTime';
import { getMarketListingExpiresAt, isMarketListingExpired, MAX_QUOTES_PER_BUYER_RFQ } from '../utils/marketLifecycle';
import { activeHallQuotes, visibleHallQuotes, mergeHallQuoteSnapshot, inactiveBuyerQuoteStatus, splitBuyerQuoteRecords, type HallQuoteSnapshot } from '../utils/buyerHallQuotes';
import { QuoteCancellationNotice, QuoteConditionRow, QuoteRecordsGroup } from '../components/QuoteConditionRow';
import { formatReferencePrice } from '../utils/underlyingPrice';
import { WalletSignatureCancelledError } from '../utils/walletSignature';
import { getContractAddresses, getTargetChainConfig, TARGET_CHAIN_ID } from '../contracts/config';
import { assertSellerRequoteState, buildActiveSellerRequote, parseSellerRequoteIntent, type SellerRequoteIntent } from '../utils/sellerRequote';
import { createRpcSellerRequoteReader } from '../services/sellerRequoteRead';

const requoteChain = getTargetChainConfig();
const readSellerRequote = createRpcSellerRequoteReader(TARGET_CHAIN_ID, [requoteChain.rpcUrl, ...requoteChain.rpcFallbackUrls], getContractAddresses(TARGET_CHAIN_ID).OptionsCore);

interface RFQOrder {
  orderId: number;
  buyer: string;
  seller?: string;
  underlyingName: string;
  underlyingCode: string;
  assetCategory?: string;
  quoteCurrency?: string;
  market: string;
  country: string;
  refPrice: string;
  direction: string;
  notionalUSDT: bigint;
  premiumAmount?: bigint;
  marginAmount?: bigint;
  maxPremiumRate: number;
  minMarginRate?: number;
  contractStructure?: number;
  overnightRateBp?: number;
  profitShareRate?: number;
  buyerMaxOvernightRateBp?: number;
  buyerMarginRate?: number;
  buyerAdditionalMarginRate?: number;
  buyerMarginCallDeadline?: number;
  buyerMaintenanceMarginRate?: number;
  buyerLiquidationMarginRate?: number;
  buyerWithdrawableMarginRate?: number;
  sellerAdditionalMarginRate?: number;
  sellerMaintenanceMarginRate?: number;
  sellerLiquidationMarginRate?: number;
  sellerWithdrawableMarginRate?: number;
  sellerType?: number;
  designatedSeller?: string;
  arbitrationWindow?: number;
  marginCallDeadline?: number;
  sellerMarginCallDeadline?: number;
  dividendAdjustment?: boolean;
  exerciseDelay?: number;
  feedRule?: number;
  liquidationRule?: number;
  consecutiveDays?: number;
  dailyLimitPercent?: number;
  expiryTimestamp: number;
  status: string;
  createdAt: number;
  settlementCurrency?: string;
  buyerPremiumReserve?: bigint;
}

interface RFQQuote {
  quoteId: number;
  orderId?: number;
  seller: string;
  sellerType?: number;
  premiumRate?: number;
  premiumAmount?: bigint;
  marginRate?: number;
  marginAmount?: bigint;
  overnightRateBp?: number;
  profitShareRate?: number;
  sellerAdditionalMarginRate?: number;
  sellerMarginCallDeadline?: number;
  sellerMaintenanceMarginRate?: number;
  sellerLiquidationMarginRate?: number;
  sellerWithdrawableMarginRate?: number;
  createdAt?: number;
  expiresAt?: number;
  cancelledAt?: number;
  status?: number;
}

type SortMode = 'newest' | 'oldest' | 'notional_desc' | 'notional_asc';
type StructureFilter = 'all' | 'option' | 'winwin' | 'spread';

const PAGE_SIZE = 10;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const MAX_QUOTES_PER_RFQ = MAX_QUOTES_PER_BUYER_RFQ;
const LOAD_TIMEOUT_MS = 20000;
const SEAT_STATUS_TIMEOUT_MS = 12000;

const isSameAddress = (left?: string | null, right?: string | null) => (
  Boolean(left && right && left.toLowerCase() === right.toLowerCase())
);

const formatShortAddress = (address?: string) => (
  address ? `${address.slice(0, 6)}...${address.slice(-4)}` : '--'
);

const withTimeout = <T,>(promise: Promise<T>, label: string, timeoutMs = LOAD_TIMEOUT_MS): Promise<T> => (
  new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`${label}超时，请稍后重试。`)), timeoutMs);
    promise
      .then((value) => {
        window.clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        window.clearTimeout(timer);
        reject(error);
      });
  })
);

const structureName = (value?: number) => {
  if (Number(value) === 1) return '差价结构';
  if (Number(value) === 2) return '共赢结构';
  return '期权结构';
};

const directionName = (value?: string) => {
  const normalized = String(value || '').toUpperCase();
  if (normalized === '1' || normalized === 'PUT') return '买入看跌';
  return '买入看涨';
};

const sanitizePercentInput = (value: string, decimals = 2) => {
  const normalized = value.replace(/[^\d.]/g, '');
  const [integer = '', ...fractionParts] = normalized.split('.');
  const fraction = fractionParts.join('').slice(0, decimals);
  if (normalized.includes('.')) return `${integer || '0'}.${fraction}`;
  return integer || '';
};

const clampPercentInput = (value: string, minBp = 0, max = 100) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return (minBp / 100).toFixed(2);
  return Math.min(max, Math.max(minBp / 100, parsed)).toFixed(2);
};

const clampHoursInput = (value: string, min = 1, max = 24) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return String(min);
  return String(Math.min(max, Math.max(min, Math.round(parsed))));
};


const formatFullDateTime = (timestamp?: number) => formatBeijingDateTime(timestamp);

const formatDateOnly = (timestamp?: number) =>
  timestamp
    ? new Date(timestamp * 1000).toLocaleDateString('zh-CN', {
        timeZone: BEIJING_TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
    : '--';

const formatCountdown = (targetTimestamp: number, nowTimestamp: number) => {
  const remaining = Math.max(0, targetTimestamp - nowTimestamp);
  if (remaining <= 0) return '已结束';
  const displayRemaining = Math.min(remaining, 3600);
  const minutes = Math.floor(displayRemaining / 60);
  const seconds = displayRemaining % 60;
  return `${String(minutes).padStart(2, '0')}分${seconds.toString().padStart(2, '0')}秒`;
};

const formatAmount = (value: bigint) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(usdtToNumber(value));

const formatRateFromBp = (value?: number, fallback = '--') => {
  const parsed = Number(value || 0);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return `${(parsed / 100).toFixed(2)}%`;
};

const formatDailyRateFromBp = (value?: number, fallback = '--') => {
  const parsed = Number(value || 0);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return `${(parsed / 100).toFixed(2)}%/天`;
};

const formatPercentInput = (value?: string | number, fallback = '') => {
  const parsed = Number(value || 0);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return `${parsed.toFixed(2)}%`;
};

const formatHoursFromSeconds = (value?: number, fallbackHours = 12) => `${Math.max(1, Math.round(Number(value || fallbackHours * 3600) / 3600))}小时`;

const getSettlementCurrency = (rfq?: RFQOrder | null) => rfq?.settlementCurrency || 'USDT';

const feedRuleLabel = (value?: number) => {
  const normalized = Number(value || 0);
  if (normalized === 1) return '跟量成交';
  if (normalized === 2) return '5分钟均价';
  if (normalized === 3) return '15分钟均价';
  if (normalized === 4) return '30分钟均价';
  return '市价成交';
};

const valueChanged = (original: string, changed?: string) => {
  const next = String(changed || '').trim();
  return Boolean(next) && String(original || '').trim() !== next;
};

const getContractDays = (rfq: RFQOrder) => {
  const createdAt = Number(rfq.createdAt || 0);
  const expiry = Number(rfq.expiryTimestamp || 0);
  if (!createdAt || !expiry || expiry <= createdAt) return '--';
  return `${Math.max(1, Math.ceil((expiry - createdAt) / 86400))}天`;
};

const getSellerRequirementLabel = (value?: number) => {
  const normalized = Number(value || 0);
  if (normalized === 1) return '席位卖方';
  if (normalized === 2) return '指定地址';
  return '开放 + 席位卖方';
};

const structureFilterValue = (value?: number): StructureFilter => {
  if (Number(value) === 1) return 'spread';
  if (Number(value) === 2) return 'winwin';
  return 'option';
};

function getActiveQuoteFromAccount(quotes: RFQQuote[], account?: string | null, nowTimestamp = Math.floor(Date.now() / 1000)) {
  const seller = String(account || '').toLowerCase();
  if (!seller) return null;
  return activeHallQuotes(quotes, nowTimestamp).find(quote => quote.seller.toLowerCase() === seller) || null;
}

function getQuoteSubmitErrorMessage(error: unknown, rfq?: RFQOrder | null) {
  const text = error instanceof Error ? error.message : String(error || '');
  if (/PremiumRateTooHigh|premium rate too high/i.test(text)) {
    const maxRate = Number(rfq?.maxPremiumRate || 0);
    return maxRate > 0
      ? `卖方报价开仓费率超过买方最高接受费率 ${(maxRate / 100).toFixed(2)}%，请调低后再提交。`
      : '卖方报价开仓费率超过买方最高接受费率，请调低后再提交。';
  }
  if (/USDT 余额不足|BNB 余额不足|钱包地址不可用/.test(text)) return text;
  if (/CannotQuoteOwnOrder/i.test(text)) return '不能给自己创建的买方询价单报价。';
  if (/SellerAlreadyQuotedThisRFQ|0x3f612302|同一卖方对同一询价单/i.test(text)) {
    return '同一卖方对同一询价单只能保留一条有效报价。你已经提交过报价，请到“我的订单 - 报价中”查看、取消或等待该报价失效后再重新报价。';
  }
  if (/ActiveSellerOrderAlreadyExists|0x3f9ca604/i.test(text)) {
    return '你已经有同标的、同结构、同方向的有效卖方挂单。请先到“卖方大厅 / 我的订单”处理原挂单，再重新提交。';
  }
  if (/user rejected|ACTION_REJECTED|4001/i.test(text)) return '你已取消钱包确认，报价没有提交。';
  return text || '报价提交失败，请检查参数和钱包授权后重试。';
}

export function BuyerHall() {
  const { account, chainId, provider, connect, switchAccount } = useWalletContext();
  const { getAllActiveRFQs, getOrder, getQuotesForOrder, submitQuote, createSellerOrder, acceptQuote, cancelQuote, isConnected } = useOptions();
  const { isSeatActive, getSeatCapacity } = useSeatManager();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [structureFilter, setStructureFilter] = useState<StructureFilter>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [rfqs, setRfqs] = useState<RFQOrder[]>([]);
  const rfqsRef = useRef<RFQOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRFQ, setSelectedRFQ] = useState<RFQOrder | null>(null);
  const [detailRFQ, setDetailRFQ] = useState<RFQOrder | null>(null);

  const [detailQuotesLoading, setDetailQuotesLoading] = useState(false);
  const [detailQuotesError, setDetailQuotesError] = useState('');
  const [acceptingQuoteId, setAcceptingQuoteId] = useState<number | null>(null);
  const [detailQuotesRefreshKey, setDetailQuotesRefreshKey] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [quoteForm, setQuoteForm] = useState({
    premiumRate: '6.50',
    marginRate: '15.00',
    liquidationRule: 0,
    consecutiveDays: 3,
    dailyLimitPercent: 10,
    overnightRateBp: '0',
    profitShareRate: '20.00',
    sellerAdditionalMarginRate: '',
    sellerMarginCallHours: '12',
    sellerMaintenanceMarginRate: '',
    sellerLiquidationMarginRate: '',
    sellerWithdrawableMarginRate: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [quoteConfirmed, setQuoteConfirmed] = useState(false);
  const [quoteConfirmOpen, setQuoteConfirmOpen] = useState(false);
  const clearAlertsDraft = useAlertDraft(`buyer-hall-quote:${selectedRFQ?.orderId ?? 'none'}`, account, chainId, quoteForm, setQuoteForm);
  const [seatActive, setSeatActive] = useState(false);
  const [seatAvailableLimit, setSeatAvailableLimit] = useState<bigint>(0n);
  const [seatSingleOrderLimit, setSeatSingleOrderLimit] = useState<bigint>(0n);
  const [quoteSnapshots, setQuoteSnapshots] = useState<Record<number, HallQuoteSnapshot<RFQQuote>>>({});
  const quoteReadRevision = useRef(0);
  const hallLoadRevision = useRef(0);
  const sessionKey = `${chainId}:${(account || '').toLowerCase()}`;
  const sessionRef = useRef(sessionKey);
  sessionRef.current = sessionKey;
  const [cancellingQuoteId, setCancellingQuoteId] = useState<number | null>(null);
  const [replacementCancelled, setReplacementCancelled] = useState(false);
  const [replacementTarget, setReplacementTarget] = useState<SellerRequoteIntent | null>(null);
  const replacementSubmitting = useRef(false);
  const openingRequote = useRef<SellerRequoteIntent | null>(null);
  const lastRequoteWarning = useRef({ key: '', at: 0 });
  const [openingRequoteId, setOpeningRequoteId] = useState<number | null>(null);
  const [nowTimestamp, setNowTimestamp] = useState(() => Math.floor(Date.now() / 1000));

  const quoteCounts = useMemo(() => Object.fromEntries(Object.entries(quoteSnapshots)
    .map(([id, snapshot]) => [id, activeHallQuotes(snapshot.quotes, nowTimestamp).length])), [quoteSnapshots, nowTimestamp]);
  const myActiveQuotes = useMemo(() => Object.fromEntries(Object.entries(quoteSnapshots)
    .flatMap(([id, snapshot]) => {
      const quote = getActiveQuoteFromAccount(snapshot.quotes, account, nowTimestamp);
      return !snapshot.error && quote ? [[id, quote]] : [];
    })), [quoteSnapshots, account, nowTimestamp]);

  const loadRFQs = useCallback(async () => {
    const loadRevision = ++hallLoadRevision.current;
    const readRevision = ++quoteReadRevision.current;
    const isCurrent = () => sessionRef.current === sessionKey && hallLoadRevision.current === loadRevision;
    setNowTimestamp(Math.floor(Date.now() / 1000));
    setLoading(true);
    setLoadError('');
    try {
      const orders = await withTimeout(getAllActiveRFQs(), '买方询价订单读取');
      const fetchedOrders = (orders as RFQOrder[]).filter((order) => !isMarketListingExpired(order));
      const fetchedOrderIds = new Set(fetchedOrders.map((order) => Number(order.orderId)));
      const missingCachedOrders = rfqsRef.current.filter((order) => (
        !fetchedOrderIds.has(Number(order.orderId)) && !isMarketListingExpired(order)
      ));
      const recoveredResults = await Promise.allSettled(missingCachedOrders.map(async (cachedOrder) => {
        const latestOrder = await getOrder(Number(cachedOrder.orderId));
        const latestStatus = Number(latestOrder?.status);
        if ((latestStatus !== 0 && latestStatus !== 1) || isMarketListingExpired(latestOrder)) return null;
        return { ...cachedOrder, ...latestOrder } as RFQOrder;
      }));
      const recoveredOrders = recoveredResults.flatMap((result) => (
        result.status === 'fulfilled' && result.value ? [result.value] : []
      ));
      const visibleOrders = [...fetchedOrders, ...recoveredOrders];
      const summaries = await withTimeout((async () => {
        const results: (HallQuoteSnapshot<RFQQuote> & { orderId: number })[] = [];
        for (let i = 0; i < visibleOrders.length && isCurrent(); i += 4) {
          results.push(...await Promise.all(visibleOrders.slice(i, i + 4).map(async (order) => {
            const orderId = Number(order.orderId);
            try {
              const quotes = await withTimeout(getQuotesForOrder(orderId, true), '报价读取');
              return { orderId, quotes: quotes as RFQQuote[], revision: readRevision, error: '' };
            } catch {
              return { orderId, quotes: [] as RFQQuote[], revision: readRevision, error: '报价读取失败，请查看详情并重试。' };
            }
          })));
        }
        return results;
      })(), '报价数量读取', LOAD_TIMEOUT_MS + 1000);
      if (!isCurrent()) return;
      rfqsRef.current = visibleOrders;
      setRfqs(visibleOrders);
      setQuoteSnapshots(current => summaries.reduce((snapshots, summary) =>
        mergeHallQuoteSnapshot(snapshots, summary.orderId, summary), current));
      if (account) {
        try {
          const nextSeatActive = await withTimeout(isSeatActive(account), '席位状态读取', SEAT_STATUS_TIMEOUT_MS);
          if (!isCurrent()) return;
          setSeatActive(nextSeatActive);
          if (nextSeatActive) {
            const capacity = await withTimeout(getSeatCapacity(account), '席位额度读取', SEAT_STATUS_TIMEOUT_MS);
            if (!isCurrent()) return;
            setSeatAvailableLimit(capacity?.availableNotionalLimit ?? 0n);
            setSeatSingleOrderLimit(capacity?.singleOrderLimit ?? 0n);
          } else {
            setSeatAvailableLimit(0n);
            setSeatSingleOrderLimit(0n);
          }
        } catch (seatErr) {
          if (!isCurrent()) return;
          console.warn('Failed to refresh seat status in buyer hall:', seatErr);
          setSeatActive(false);
          setSeatAvailableLimit(0n);
          setSeatSingleOrderLimit(0n);
        }
      }
    } catch (err) {
      if (!isCurrent()) return;
      console.error('Failed to load buyer hall RFQs:', err);
      setLoadError('买方大厅加载失败，请检查钱包网络或稍后重新刷新订单。');
      // Keep the last verified cards visible when a public RPC refresh fails.
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [account, sessionKey, getAllActiveRFQs, getOrder, getQuotesForOrder, getSeatCapacity, isSeatActive]);

  useEffect(() => {
    rfqsRef.current = [];
    setRfqs([]);
    setQuoteSnapshots({});
    setDetailRFQ(null);
    setSelectedRFQ(null);
    setReplacementTarget(null);
    openingRequote.current = null;
    setOpeningRequoteId(null);
    setQuoteConfirmOpen(false);
    setQuoteConfirmed(false);
    return () => { openingRequote.current = null; };
  }, [sessionKey]);

  useEffect(() => {
    loadRFQs();
  }, [loadRFQs]);

  const detailIsOwnedByAccount = Boolean(detailRFQ && isSameAddress(detailRFQ.buyer, account));
  const detailMyActiveQuote = detailRFQ ? myActiveQuotes[Number(detailRFQ.orderId)] : undefined;
  const detailSnapshot = detailRFQ ? quoteSnapshots[Number(detailRFQ.orderId)] : undefined;
  const detailQuotes = detailRFQ ? visibleHallQuotes(detailSnapshot?.quotes || [], detailRFQ.buyer, account, nowTimestamp) : [];
  const detailQuoteRecords = splitBuyerQuoteRecords(detailIsOwnedByAccount ? detailSnapshot?.quotes || [] : [], nowTimestamp);
  const detailQuoteCount = detailSnapshot && !detailSnapshot.error
    ? activeHallQuotes(detailSnapshot.quotes, nowTimestamp).length : null;

  useEffect(() => {
    let cancelled = false;
    setDetailQuotesError('');
    setAcceptingQuoteId(null);
    if (!detailRFQ) {
      setDetailQuotesLoading(false);
      return;
    }
    const orderId = Number(detailRFQ.orderId);
    const revision = ++quoteReadRevision.current;
    setDetailQuotesLoading(true);
    void withTimeout(getQuotesForOrder(orderId, true), '订单报价读取')
      .then(quotes => {
        if (cancelled || sessionRef.current !== sessionKey) return;
        setQuoteSnapshots(current => mergeHallQuoteSnapshot(current, orderId, { quotes: quotes as RFQQuote[], revision, error: '' }));
      })
      .catch(error => {
        if (cancelled || sessionRef.current !== sessionKey) return;
        console.error('Failed to load buyer hall detail quotes:', error);
        setDetailQuotesError('报价列表读取失败，询价内容不受影响，请单独重试报价列表。');
        setQuoteSnapshots(current => mergeHallQuoteSnapshot(current, orderId, { quotes: [], revision, error: '报价列表读取失败，请重试。' }));
      })
      .finally(() => {
        if (!cancelled && sessionRef.current === sessionKey) setDetailQuotesLoading(false);
      });
    return () => { cancelled = true; };
  }, [sessionKey, detailQuotesRefreshKey, detailRFQ, getQuotesForOrder]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextTimestamp = Math.floor(Date.now() / 1000);
      setNowTimestamp(nextTimestamp);
      setRfqs((current) => {
        const next = current.filter((order) => !isMarketListingExpired(order, nextTimestamp));
        rfqsRef.current = next;
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = rfqs.filter((rfq) => {
      if (isMarketListingExpired(rfq, nowTimestamp)) return false;
      if (structureFilter !== 'all' && structureFilterValue(rfq.contractStructure) !== structureFilter) return false;
      if (!query) return true;
      return orderMatchesAssetPresetSearch(rfq, query);
    });
    return list.sort((a, b) => {
      if (sortMode === 'oldest') return Number(a.createdAt || 0) - Number(b.createdAt || 0);
      if (sortMode === 'notional_desc') return usdtToNumber(b.notionalUSDT) - usdtToNumber(a.notionalUSDT);
      if (sortMode === 'notional_asc') return usdtToNumber(a.notionalUSDT) - usdtToNumber(b.notionalUSDT);
      return Number(b.createdAt || 0) - Number(a.createdAt || 0);
    });
  }, [nowTimestamp, rfqs, searchQuery, sortMode, structureFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageOrders = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const minAllowedMarginRateBp = selectedRFQ ? Math.max(Number(selectedRFQ.minMarginRate || 0), 1000) : 1000;
  const selectedStructure = Number(selectedRFQ?.contractStructure || 0);
  const selectedActiveQuote = selectedRFQ ? myActiveQuotes[Number(selectedRFQ.orderId)] : undefined;
  const selectedQuoteIsCancelling = Boolean(selectedActiveQuote && cancellingQuoteId === Number(selectedActiveQuote.quoteId));

  const quoteChangeCount = useMemo(() => {
    if (!selectedRFQ) return 0;
    const changes = [
      valueChanged(formatRateFromBp(selectedRFQ.maxPremiumRate, '0.00%'), formatPercentInput(quoteForm.premiumRate)),
      selectedStructure === 2 ? valueChanged(formatRateFromBp(selectedRFQ.profitShareRate, '0.00%'), formatPercentInput(quoteForm.profitShareRate)) : false,
      selectedStructure === 1 ? valueChanged(formatDailyRateFromBp(selectedRFQ.buyerMaxOvernightRateBp, '0.00%/天'), quoteForm.overnightRateBp ? `${Number(quoteForm.overnightRateBp).toFixed(2)}%/天` : '') : false,
      valueChanged(formatRateFromBp(minAllowedMarginRateBp, '0.00%'), formatPercentInput(quoteForm.marginRate)),
      valueChanged(formatHoursFromSeconds(selectedRFQ.sellerMarginCallDeadline || selectedRFQ.marginCallDeadline), quoteForm.sellerMarginCallHours ? `${quoteForm.sellerMarginCallHours}小时` : ''),
      valueChanged(formatRateFromBp(selectedRFQ.sellerAdditionalMarginRate, '0.00%'), formatPercentInput(quoteForm.sellerAdditionalMarginRate)),
      valueChanged(formatRateFromBp(selectedRFQ.sellerMaintenanceMarginRate, '0.00%'), formatPercentInput(quoteForm.sellerMaintenanceMarginRate)),
      valueChanged(formatRateFromBp(selectedRFQ.sellerLiquidationMarginRate, '0.00%'), formatPercentInput(quoteForm.sellerLiquidationMarginRate)),
    ];
    return changes.filter(Boolean).length;
  }, [minAllowedMarginRateBp, quoteForm, selectedRFQ, selectedStructure]);

  const toggleStructureFilter = (value: StructureFilter) => {
    setStructureFilter((prev) => (prev === value ? 'all' : value));
    setCurrentPage(1);
  };

  const toggleNotionalSort = () => {
    setSortMode((prev) => (prev === 'notional_desc' ? 'notional_asc' : prev === 'notional_asc' ? 'newest' : 'notional_desc'));
    setCurrentPage(1);
  };

  const closeQuoteDialog = () => {
    setSelectedRFQ(null);
    setReplacementTarget(null);
    setQuoteConfirmOpen(false);
    setQuoteConfirmed(false);
    setSubmitError('');
    setSubmitting(false);
    setReplacementCancelled(false);
  };

  const returnToQuoteForm = () => {
    setQuoteConfirmOpen(false);
    setQuoteConfirmed(false);
    setSubmitError('');
  };

  const quoteBlockedReason = (rfq: RFQOrder) => {
    if (isMarketListingExpired(rfq, nowTimestamp)) return '订单已过期';
    if (account && rfq.buyer?.toLowerCase() === account.toLowerCase()) return '不能给自己的询价单报价';
    if (!quoteSnapshots[Number(rfq.orderId)] || quoteSnapshots[Number(rfq.orderId)].error) return '请先刷新报价状态';
    if ((quoteCounts[Number(rfq.orderId)] || 0) >= MAX_QUOTES_PER_RFQ && !myActiveQuotes[Number(rfq.orderId)]) return '报价已满';
    const sellerType = Number(rfq.sellerType || 0);
    if (sellerType === 1 && !seatActive) return '仅允许可接单的席位卖方报价。';
    if (sellerType === 1 && seatSingleOrderLimit > 0n && rfq.notionalUSDT > seatSingleOrderLimit) return '订单名义本金超过席位单笔额度。';
    if (sellerType === 1 && rfq.notionalUSDT > seatAvailableLimit) return '席位可用额度不足，暂不能报价。';
    if (sellerType === 2) {
      const designatedSeller = String(rfq.designatedSeller || ZERO_ADDRESS).toLowerCase();
      if (!account || designatedSeller !== account.toLowerCase()) return '仅允许指定卖方地址报价。';
    }
    return '';
  };

  const showQuoteForm = useCallback((rfq: RFQOrder, existingQuote?: RFQQuote, target: SellerRequoteIntent | null = null) => {
    const maxPremiumRate = Number(rfq.maxPremiumRate || 0);
    const quoteFieldValue = (quoteValue: number | undefined, fallbackValue: number | undefined) => (
      existingQuote && quoteValue !== undefined ? Number(quoteValue) : Number(fallbackValue || 0)
    );
    const overnightRateBp = quoteFieldValue(existingQuote?.overnightRateBp, rfq.buyerMaxOvernightRateBp);
    const profitShareRate = quoteFieldValue(existingQuote?.profitShareRate, rfq.profitShareRate);
    const sellerAdditionalMarginRate = quoteFieldValue(existingQuote?.sellerAdditionalMarginRate, rfq.sellerAdditionalMarginRate);
    const sellerMaintenanceMarginRate = quoteFieldValue(existingQuote?.sellerMaintenanceMarginRate, rfq.sellerMaintenanceMarginRate);
    const sellerLiquidationMarginRate = quoteFieldValue(existingQuote?.sellerLiquidationMarginRate, rfq.sellerLiquidationMarginRate);
    const sellerWithdrawableMarginRate = quoteFieldValue(existingQuote?.sellerWithdrawableMarginRate, rfq.sellerWithdrawableMarginRate);
    setSelectedRFQ(rfq);
    setReplacementTarget(target);
    setSubmitError('');
    setSubmitting(false);
    setQuoteConfirmed(false);
    setQuoteConfirmOpen(false);
    setReplacementCancelled(false);
    setQuoteForm({
      premiumRate: existingQuote?.premiumRate
        ? (Number(existingQuote.premiumRate) / 100).toFixed(2)
        : maxPremiumRate > 0 ? (maxPremiumRate / 100).toFixed(2) : '5.00',
      marginRate: existingQuote?.marginRate
        ? (Number(existingQuote.marginRate) / 100).toFixed(2)
        : (Math.max(Number(rfq.minMarginRate || 0), 1000) / 100).toFixed(2),
      liquidationRule: Number(rfq.liquidationRule || 0),
      consecutiveDays: Number(rfq.consecutiveDays || 1),
      dailyLimitPercent: Number(rfq.dailyLimitPercent || 0),
      overnightRateBp: overnightRateBp ? (overnightRateBp / 100).toFixed(2) : '0.00',
      profitShareRate: profitShareRate ? (profitShareRate / 100).toFixed(2) : existingQuote ? '0.00' : '20.00',
      sellerAdditionalMarginRate: sellerAdditionalMarginRate ? (sellerAdditionalMarginRate / 100).toFixed(2) : '',
      sellerMarginCallHours: String(Math.max(1, Math.round(Number(existingQuote?.sellerMarginCallDeadline || rfq.sellerMarginCallDeadline || rfq.marginCallDeadline || 12 * 3600) / 3600))),
      sellerMaintenanceMarginRate: sellerMaintenanceMarginRate ? (sellerMaintenanceMarginRate / 100).toFixed(2) : '',
      sellerLiquidationMarginRate: sellerLiquidationMarginRate ? (sellerLiquidationMarginRate / 100).toFixed(2) : '',
      sellerWithdrawableMarginRate: sellerWithdrawableMarginRate ? (sellerWithdrawableMarginRate / 100).toFixed(2) : '',
    });
  }, []);

  const readRequoteTarget = useCallback(async (target: SellerRequoteIntent, originalCancelled = false, minimumBlock = 0) => {
    const expectedSession = `${target.chainId}:${target.seller}`;
    const requireSameWallet = () => {
      if (target.chainId !== TARGET_CHAIN_ID || sessionRef.current !== expectedSession) {
        throw new Error('请使用提交原报价的钱包和网络。');
      }
    };
    requireSameWallet();
    const { order, quotes, block } = await readSellerRequote(target.orderId, target.quoteId, minimumBlock);
    requireSameWallet();
    const quote = assertSellerRequoteState(order, quotes as RFQQuote[], target, block.timestamp, originalCancelled);
    return { order: order as unknown as RFQOrder, quotes: quotes as RFQQuote[], quote };
  }, []);

  const openVerifiedRequote = useCallback(async (target: SellerRequoteIntent) => {
      if (openingRequote.current) return;
      openingRequote.current = target;
      setOpeningRequoteId(target.orderId);
      const active = () => openingRequote.current === target;
      try {
        const { order, quotes, quote } = await readRequoteTarget(target);
        if (!active()) return;
        if (Number(order.sellerType) === 1) {
          const [eligible, capacity] = await Promise.all([
            withTimeout(isSeatActive(target.seller), '席位状态读取', SEAT_STATUS_TIMEOUT_MS),
            withTimeout(getSeatCapacity(target.seller), '席位额度读取', SEAT_STATUS_TIMEOUT_MS),
          ]);
          if (!active()) return;
          if (!eligible || !capacity || order.notionalUSDT > capacity.availableNotionalLimit
            || (capacity.singleOrderLimit > 0n && order.notionalUSDT > capacity.singleOrderLimit)) {
            throw new Error('当前席位或额度不满足该询价的报价要求。');
          }
        }
        if (!active() || sessionRef.current !== `${target.chainId}:${target.seller}`) return;
        const revision = ++quoteReadRevision.current;
        setQuoteSnapshots(current => mergeHallQuoteSnapshot(current, target.orderId, { quotes, revision, error: '' }));
        showQuoteForm(order, quote, target);
      } catch (err) {
        if (active()) {
          const message = err instanceof Error ? err.message : '该报价状态待核验，请稍后重试。';
          const key = `${target.chainId}:${target.seller}:${target.orderId}:${target.quoteId}:${message}`;
          const at = Date.now();
          if (lastRequoteWarning.current.key !== key || at - lastRequoteWarning.current.at >= 3000) {
            lastRequoteWarning.current = { key, at };
            showToast('warning', message);
          }
        }
      } finally {
        if (active()) {
          openingRequote.current = null;
          setOpeningRequoteId(null);
        }
      }
  }, [getSeatCapacity, isSeatActive, readRequoteTarget, showQuoteForm, showToast]);

  useEffect(() => {
    const target = parseSellerRequoteIntent(location.state);
    if (!target || !account || !chainId) return;
    void openVerifiedRequote(target);
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [account, chainId, location.pathname, location.search, location.state, navigate, openVerifiedRequote]);

  const openQuote = (rfq: RFQOrder) => {
    if (openingRequote.current) return;
    const existing = getActiveQuoteFromAccount(quoteSnapshots[Number(rfq.orderId)]?.quotes || [], account);
    if (!existing) {
      if (!quoteBlockedReason(rfq)) showQuoteForm(rfq);
      return;
    }
    if (chainId !== TARGET_CHAIN_ID) {
      showToast('warning', '请切回提交原报价时使用的网络。');
      return;
    }
    const target = buildActiveSellerRequote(rfq, existing, account, chainId, Math.floor(Date.now() / 1000));
    if (!target) {
      showToast('warning', '原询价或报价已不在可修改阶段，请核对订单。');
      return;
    }
    void openVerifiedRequote(target);
  };

  const cancelCurrentQuote = async (rfq: RFQOrder) => {
    const orderId = Number(rfq.orderId);
    try {
      setSubmitError('');
      const latestQuotes = await getQuotesForOrder(orderId);
      const latestQuote = getActiveQuoteFromAccount(latestQuotes as RFQQuote[], account);
      const quoteToCancel = latestQuote;
      if (!quoteToCancel?.quoteId || Number(quoteToCancel.status || 0) !== 0) {
        throw new Error('当前报价已处理或已过期，请刷新订单后重试。');
      }
      setCancellingQuoteId(Number(quoteToCancel.quoteId));
      await cancelQuote(Number(quoteToCancel.quoteId));
      setDetailQuotesRefreshKey(value => value + 1);
      showToast('success', '当前报价已取消，履约保证金将按合约规则释放；原报价服务费不退。');
      await loadRFQs();
      return true;
    } catch (error) {
      if (error instanceof WalletSignatureCancelledError) {
        showToast('info', error.message);
        return false;
      }
      const message = error instanceof Error ? error.message : '取消报价失败，请稍后重试。';
      setSubmitError(message);
      showToast('error', message);
      return false;
    } finally {
      setCancellingQuoteId(null);
    }
  };

  const closeDetailDialog = () => {
    setDetailRFQ(null);
    setDetailQuotesError('');
    setDetailQuotesLoading(false);
    setAcceptingQuoteId(null);
  };

  const quoteFromDetail = (rfq: RFQOrder) => {
    closeDetailDialog();
    openQuote(rfq);
  };

  const acceptQuoteFromDetail = async (quote: RFQQuote) => {
    if (!detailRFQ || !account || !isSameAddress(detailRFQ.buyer, account)) {
      showToast('error', '仅该询价单的买方钱包可以接受报价。');
      return;
    }
    if (isMarketListingExpired(detailRFQ)) {
      showToast('error', '该询价单已过期，报价不可成交。');
      return;
    }

    const orderId = Number(detailRFQ.orderId);
    const quoteId = Number(quote.quoteId);
    try {
      setAcceptingQuoteId(quoteId);
      setDetailQuotesError('');
      const [latestOrder, latestQuotes] = await Promise.all([
        withTimeout(getOrder(orderId), '询价订单状态校验'),
        withTimeout(getQuotesForOrder(orderId), '报价状态校验'),
      ]);
      const latestStatus = Number(latestOrder?.status || 0);
      if (!isSameAddress(String(latestOrder?.buyer || ''), account) || (latestStatus !== 0 && latestStatus !== 1) || isMarketListingExpired(latestOrder)) {
        closeDetailDialog();
        void loadRFQs();
        throw new Error('询价订单状态已变化，当前不能再选择报价。');
      }
      const latestQuote = (latestQuotes as RFQQuote[]).find((item) => Number(item.quoteId) === quoteId);
      const quoteExpired = Number(latestQuote?.expiresAt || 0) > 0 && Math.floor(Date.now() / 1000) >= Number(latestQuote?.expiresAt);
      if (!latestQuote || Number(latestQuote.status || 0) !== 0 || quoteExpired) {
        setDetailQuotesRefreshKey((value) => value + 1);
        throw new Error('该报价已处理或已过期，报价列表已刷新。');
      }

      await acceptQuote(
        quoteId,
        latestQuote.premiumAmount ?? 0n,
        latestOrder.notionalUSDT,
        latestOrder.buyerPremiumReserve ?? 0n,
        undefined,
        Number(latestOrder.orderId),
      );
      showToast('success', '报价已接受，系统正在自动发起初始喂价；卖方确认标的价格后合约才会生效。');
      closeDetailDialog();
      await loadRFQs();
    } catch (error) {
      const message = error instanceof Error ? error.message : '接受报价失败，请刷新报价后重试。';
      setDetailQuotesError(message);
      showToast('error', message);
    } finally {
      setAcceptingQuoteId(null);
    }
  };

  const submitSelectedQuote = async (confirmedSubmission = false) => {
    if (!selectedRFQ || (replacementTarget && replacementSubmitting.current)) return;
    if (replacementTarget) replacementSubmitting.current = true;
    setSubmitting(true);
    setSubmitError('');
    let cancelledExistingQuote = Boolean(replacementTarget && replacementCancelled);
    let cancellationBlock = 0;
    try {
      const premiumRateBp = Math.round(Number(quoteForm.premiumRate || 0) * 100);
      const marginRateBp = Math.round(Number(quoteForm.marginRate || 0) * 100);
      const maxPremiumRate = Number(selectedRFQ.maxPremiumRate || 0);
      if (account && selectedRFQ.buyer?.toLowerCase() === account.toLowerCase()) {
        throw new Error('不能给自己创建的买方询价单报价。');
      }
      if (isMarketListingExpired(selectedRFQ, nowTimestamp)) throw new Error('该买方询价已过期，不可继续报价。');
      if (!Number.isFinite(premiumRateBp) || premiumRateBp <= 0) throw new Error('请输入有效的开仓费率。');
      const premiumRateLimitError = getPremiumRateLimitError(premiumRateBp, maxPremiumRate);
      if (premiumRateLimitError) throw new Error(premiumRateLimitError);
      if (marginRateBp < minAllowedMarginRateBp) throw new Error(`保证金率不能低于 ${(minAllowedMarginRateBp / 100).toFixed(2)}%。`);
      const contractStructure = Number(selectedRFQ.contractStructure || 0);
      const profitShareRate = contractStructure === 2 ? Math.round(Number(quoteForm.profitShareRate || 0) * 100) : 0;
      const overnightRateBp = contractStructure === 1 ? Math.round(Number(quoteForm.overnightRateBp || 0) * 100) : 0;
      const maxOvernightRateBp = Number(selectedRFQ.buyerMaxOvernightRateBp || 0);
      if (confirmedSubmission && !quoteConfirmed) throw new Error('请先确认本次报价信息。');
      if (profitShareRate > 10000) throw new Error('盈利分成不能超过 100%。');
      const sellerMaintenance = Number(quoteForm.sellerMaintenanceMarginRate || 0);
      const sellerLiquidation = Number(quoteForm.sellerLiquidationMarginRate || 0);
      if (sellerMaintenance > 0 && sellerMaintenance > Number(quoteForm.marginRate || 0)) throw new Error('卖方追保触发线不能高于本次报价保证金率。');
      if (sellerLiquidation > 0 && sellerMaintenance > 0 && sellerLiquidation >= sellerMaintenance) throw new Error('卖方强平触发线必须低于追保触发线。');
      const liquidationRule = Number(selectedRFQ.liquidationRule || 0);
      const consecutiveDays = Math.max(1, Math.round(Number(selectedRFQ.consecutiveDays || 1)));
      const dailyLimitPercent = Math.max(0, Math.min(100, Math.round(Number(selectedRFQ.dailyLimitPercent || 0))));
      let existingActiveQuote: RFQQuote | null = null;
      const checkReplacement = async () => {
        if (!replacementTarget) return;
        const fresh = await readRequoteTarget(replacementTarget, cancelledExistingQuote, cancellationBlock);
        const limitError = getPremiumRateLimitError(premiumRateBp, Number(fresh.order.maxPremiumRate || 0));
        if (limitError) throw new Error(limitError);
        existingActiveQuote = cancelledExistingQuote ? null : fresh.quote;
      };
      if (replacementTarget) await checkReplacement();
      else {
        const latestQuotes = await getQuotesForOrder(Number(selectedRFQ.orderId));
        existingActiveQuote = getActiveQuoteFromAccount(latestQuotes as RFQQuote[], account, nowTimestamp);
      }
      if (!confirmedSubmission) {
        setQuoteConfirmOpen(true);
        return;
      }
      // A replacement must pass the new-trade gate before cancelling its old quote.
      await requireTradingChannel(account, chainId, provider, 'submitQuote');
      if (replacementTarget) await checkReplacement();
      if (existingActiveQuote) {
        setCancellingQuoteId(Number(existingActiveQuote.quoteId));
        const receipt = await cancelQuote(Number(existingActiveQuote.quoteId));
        if (replacementTarget && receipt?.status !== 1) throw new Error('原报价撤销结果待核实，未提交新报价。');
        cancellationBlock = Number(receipt?.blockNumber || 0);
        cancelledExistingQuote = true;
        setReplacementCancelled(true);
        setCancellingQuoteId(null);
        if (replacementTarget) await checkReplacement();
      }
      const route = getQuoteSubmissionRoute(premiumRateBp, maxPremiumRate);

      if (route.kind === 'seller-order') {
        const direction = String(selectedRFQ.direction || '').toUpperCase() === 'PUT' || String(selectedRFQ.direction) === '1' ? 1 : 0;
        const marginAmount = (selectedRFQ.notionalUSDT * BigInt(marginRateBp)) / 10000n;

        await createSellerOrder({
          underlyingName: selectedRFQ.underlyingName,
          underlyingCode: selectedRFQ.underlyingCode,
          market: selectedRFQ.market,
          country: selectedRFQ.country,
          refPrice: selectedRFQ.refPrice,
          direction,
          notionalUSDT: selectedRFQ.notionalUSDT,
          expiryTimestamp: selectedRFQ.expiryTimestamp,
          premiumRate: premiumRateBp,
          marginAmount,
          sellerAdditionalMarginRate: Math.round(Number(quoteForm.sellerAdditionalMarginRate || 0) * 100),
          sellerMaintenanceMarginRate: Math.round(Number(quoteForm.sellerMaintenanceMarginRate || 0) * 100),
          sellerLiquidationMarginRate: Math.round(Number(quoteForm.sellerLiquidationMarginRate || 0) * 100),
          sellerWithdrawableMarginRate: 0,
          buyerMarginRate: Number(selectedRFQ.buyerMarginRate || 0),
          buyerMaintenanceMarginRate: Number(selectedRFQ.buyerMaintenanceMarginRate || 0),
          buyerLiquidationMarginRate: Number(selectedRFQ.buyerLiquidationMarginRate || 0),
          buyerAdditionalMarginRate: Number(selectedRFQ.buyerAdditionalMarginRate || 0),
          buyerMarginCallDeadline: Number(selectedRFQ.buyerMarginCallDeadline || 0),
          buyerWithdrawableMarginRate: Number(selectedRFQ.buyerWithdrawableMarginRate || 0),
          overnightRateBp,
          profitShareRate,
          contractStructure,
          liquidationRule,
          consecutiveDays,
          dailyLimitPercent,
          exerciseDelay: Math.min(5, Math.max(0, Number(selectedRFQ.exerciseDelay ?? 1))),
          feedRule: Number(selectedRFQ.feedRule || 0),
          arbitrationWindow: Number(selectedRFQ.arbitrationWindow || 24 * 3600),
          marginCallDeadline: Number(clampHoursInput(quoteForm.sellerMarginCallHours)) * 3600,
          dividendAdjustment: Boolean(selectedRFQ.dividendAdjustment),
        });
        clearAlertsDraft();
        closeQuoteDialog();
        navigate('/seller-hall');
        return;
      }
      if (maxOvernightRateBp > 0 && overnightRateBp > maxOvernightRateBp) {
        throw new Error(`隔夜利息不能超过买方设置的最高隔夜利息 ${(maxOvernightRateBp / 100).toFixed(2)}%/天。`);
      }

      await submitQuote({
        orderId: selectedRFQ.orderId,
        premiumRate: premiumRateBp,
        marginRate: marginRateBp,
        overnightRateBp,
        profitShareRate,
        buyerMarginRate: Number(selectedRFQ.buyerMarginRate || 0),
        buyerMaintenanceMarginRate: Number(selectedRFQ.buyerMaintenanceMarginRate || 0),
        buyerLiquidationMarginRate: Number(selectedRFQ.buyerLiquidationMarginRate || 0),
        buyerAdditionalMarginRate: Number(selectedRFQ.buyerAdditionalMarginRate || 0),
        buyerMarginCallDeadline: Number(selectedRFQ.buyerMarginCallDeadline || 0),
        buyerWithdrawableMarginRate: Number(selectedRFQ.buyerWithdrawableMarginRate || 0),
        sellerAdditionalMarginRate: Math.round(Number(quoteForm.sellerAdditionalMarginRate || 0) * 100),
        sellerMarginCallDeadline: Number(clampHoursInput(quoteForm.sellerMarginCallHours)) * 3600,
        sellerMaintenanceMarginRate: Math.round(Number(quoteForm.sellerMaintenanceMarginRate || 0) * 100),
        sellerLiquidationMarginRate: Math.round(Number(quoteForm.sellerLiquidationMarginRate || 0) * 100),
        sellerWithdrawableMarginRate: 0,
        liquidationRule,
        consecutiveDays,
        dailyLimitPercent,
        notionalUSDT: selectedRFQ.notionalUSDT,
      });
      if (cancelledExistingQuote) {
        showToast('success', '原报价已取消，新报价已提交成功。');
      }
      clearAlertsDraft();
      closeQuoteDialog();
      await loadRFQs();
    } catch (err) {
      if (err instanceof WalletSignatureCancelledError && !cancelledExistingQuote) {
        showToast('info', err.message);
        return;
      }
      const message = getQuoteSubmitErrorMessage(err, selectedRFQ);
      setSubmitError(cancelledExistingQuote
        ? `原报价已取消，但新报价提交失败：${message}。请返回修改后重新提交。`
        : message);
    } finally {
      if (replacementTarget) replacementSubmitting.current = false;
      setCancellingQuoteId(null);
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="买方大厅"
        description="展示买方发起的询价需求，卖方可查看标的、方向、名义本金、期限及保证金要求，并提交报价"
        action={<ActionButton onClick={() => navigate('/create-rfq')}>创建询价单</ActionButton>}
        sticky
      />

      <SectionCard>
        <div className="space-y-4">
          <input
            className="nst-input"
            placeholder="搜索资产名称、代码、市场或国家"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setCurrentPage(1);
            }}
          />
          <div className="grid grid-cols-5 gap-1.5">
            {[
              { label: '期权结构', value: 'option' as StructureFilter },
              { label: '共赢结构', value: 'winwin' as StructureFilter },
              { label: '差价结构', value: 'spread' as StructureFilter },
            ].map((item) => (
              <button
                key={item.value}
                type="button"
                className={`h-12 rounded-lg border px-1 text-[11px] font-semibold transition ${structureFilter === item.value ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-secondary/20 text-foreground'}`}
                onClick={() => toggleStructureFilter(item.value)}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              className={`h-12 rounded-lg border px-1 text-[11px] font-semibold transition ${(sortMode === 'notional_desc' || sortMode === 'notional_asc') ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-secondary/20 text-foreground'}`}
              onClick={toggleNotionalSort}
            >
              名义本金 {sortMode === 'notional_desc' ? '↓' : sortMode === 'notional_asc' ? '↑' : '↑↓'}
            </button>
            <button
              type="button"
              className="h-12 rounded-lg border border-border bg-secondary/20 px-1 text-[11px] font-semibold text-foreground transition hover:border-primary/60 disabled:opacity-50"
              onClick={() => loadRFQs()}
              disabled={loading}
            >
              刷新订单
            </button>
          </div>
          <div className="hidden">
            <PillTab
              options={[
                { label: '最新发布', value: 'newest' },
                { label: '最早发布', value: 'oldest' },
                { label: '名义本金高', value: 'notional_desc' },
              ]}
              activeValue={sortMode}
              onChange={(value) => setSortMode(value as SortMode)}
            />
            <ActionButton variant="ghost" onClick={() => loadRFQs()} disabled={loading}>
              刷新订单
            </ActionButton>
          </div>
        </div>
      </SectionCard>

      {!isConnected ? (
        <SectionCard>
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-muted-foreground">连接钱包后可以提交卖方报价。</span>
            <ActionButton onClick={connect}>连接钱包</ActionButton>
          </div>
        </SectionCard>
      ) : null}

      {loadError ? (
        <SectionCard className="border-amber-400/30 bg-amber-400/10">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold text-amber-100">买方大厅加载异常</div>
              <div className="mt-1 text-sm text-amber-100/80">{loadError}</div>
            </div>
            <ActionButton variant="ghost" onClick={() => loadRFQs()} disabled={loading}>
              重新加载
            </ActionButton>
          </div>
        </SectionCard>
      ) : null}

      {loading && rfqs.length === 0 ? (
        <LoadingState text="正在加载买方询价单..." />
      ) : loadError && rfqs.length === 0 ? null : pageOrders.length === 0 ? (
        <EmptyState title="暂无买方询价单" message="当前没有匹配的买方询价单。" />
      ) : (
        <div className="space-y-4">
          {pageOrders.map((rfq) => {
            const blocked = quoteBlockedReason(rfq);
            const snapshot = quoteSnapshots[Number(rfq.orderId)];
            const quoteCount = quoteCounts[Number(rfq.orderId)] || 0;
            const quoteCountText = snapshot && !snapshot.error ? `${quoteCount}/${MAX_QUOTES_PER_RFQ}` : '--（读取失败）';
            const quoteCapacityFull = quoteCount >= MAX_QUOTES_PER_RFQ;
            const myActiveQuote = myActiveQuotes[Number(rfq.orderId)];
            // A cached quote may identify which exact quote to verify, but is not permission to submit.
            const requoteCandidate = myActiveQuote || getActiveQuoteFromAccount(snapshot?.quotes || [], account, nowTimestamp);
            const requoteBlocked = blocked === '请先刷新报价状态' ? '' : blocked;
            const cancellingMyQuote = Boolean(myActiveQuote && cancellingQuoteId === Number(myActiveQuote.quoteId));
            const quoteDeadline = getMarketListingExpiresAt(rfq);
            const quoteWindowText = Number(rfq.createdAt || 0) ? formatCountdown(quoteDeadline, nowTimestamp) : '--';
            const structure = Number(rfq.contractStructure || 0);
            return (
              <HallOrderCard
                key={rfq.orderId}
                title={rfq.underlyingName}
                structure={structureName(rfq.contractStructure)}
                direction={directionName(rfq.direction)}
                status={quoteCapacityFull ? '报价已满 / 只读' : '等待报价'}
                full={quoteCapacityFull}
                quoted={Boolean(myActiveQuote)}
                metadata={`${rfq.underlyingCode} · ${rfq.market} · ${rfq.country} · #${rfq.orderId}`}
                createdAt={formatFullDateTime(rfq.createdAt)}
                summary={`报价容量 ${quoteCountText}`}
                countdown={quoteWindowText}
                fields={[
                  { label: '名义本金', value: formatAmount(rfq.notionalUSDT) },
                  { label: '最高开仓费率', value: formatRateFromBp(rfq.maxPremiumRate, '0.00%') },
                  structure === 2
                    ? { label: '买方最高可接受分成比例', value: formatRateFromBp(rfq.profitShareRate, '0.00%') }
                    : structure === 1
                      ? { label: '买方最高可接受隔夜利率', value: formatDailyRateFromBp(rfq.buyerMaxOvernightRateBp, '0.00%/天') }
                      : null,
                  { label: '卖方最低保证金率', value: formatRateFromBp(rfq.minMarginRate, '0.00%'), highlight: true },
                  { label: '结算币种', value: getSettlementCurrency(rfq) },
                  { label: '合约期限', value: getContractDays(rfq) },
                  { label: '标的当前参考价', value: formatReferencePrice(rfq.refPrice, rfq) },
                  { label: '合约到期日', value: formatDateOnly(rfq.expiryTimestamp) },
                ]}
                requirement={getSellerRequirementLabel(rfq.sellerType)}
                actions={
                  <>
                    <ActionButton size="sm" variant="ghost" onClick={() => setDetailRFQ(rfq)}>查看详情</ActionButton>
                    {requoteCandidate ? (
                      <>
                        {myActiveQuote && <ActionButton size="sm" variant="destructive" onClick={() => void cancelCurrentQuote(rfq)} disabled={cancellingMyQuote || submitting || openingRequoteId !== null}>
                          {cancellingMyQuote ? '取消中...' : '取消报价'}
                        </ActionButton>}
                        <ActionButton size="sm" onClick={() => openQuote(rfq)} disabled={Boolean(requoteBlocked) || !isConnected || cancellingMyQuote || openingRequoteId !== null}>
                          {openingRequoteId === Number(rfq.orderId) ? '核验原报价…' : requoteBlocked || '重新报价'}
                        </ActionButton>
                      </>
                    ) : (
                      <ActionButton size="sm" onClick={() => openQuote(rfq)} disabled={Boolean(blocked) || !isConnected}>{blocked || '立即报价'}</ActionButton>
                    )}
                  </>
                }
              >
                {myActiveQuote && <MyActiveQuoteSummary quote={myActiveQuote} rfq={rfq} compact />}
                {isSameAddress(rfq.buyer, account) && <QuoteCancellationNotice quotes={splitBuyerQuoteRecords(snapshot?.quotes || [], nowTimestamp).cancelled} stale={Boolean(snapshot?.error)} />}
              </HallOrderCard>
            );
          })}
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>第 {currentPage} / {totalPages} 页</span>
            <div className="flex gap-2">
              <ActionButton size="sm" variant="ghost" disabled={currentPage <= 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>上一页</ActionButton>
              <ActionButton size="sm" variant="ghost" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>下一页</ActionButton>
            </div>
          </div>
        </div>
      )}

      {selectedRFQ ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-4 backdrop-blur-sm">
          <div className="mx-auto flex min-h-full w-full max-w-2xl items-start justify-center py-2">
            <div className="flex max-h-[calc(100vh-2rem)] w-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/80 px-4 py-4 sm:px-6">
                <div className="min-w-0 text-base font-semibold leading-6 text-foreground">{`${selectedActiveQuote ? '重新提交卖方报价' : '提交卖方报价'} - #${selectedRFQ.orderId}`}</div>
                <button className="shrink-0 text-muted-foreground hover:text-foreground" onClick={closeQuoteDialog} disabled={submitting}>x</button>
              </div>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-scroll overscroll-contain px-4 py-5 pr-3 sm:px-6">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-center text-2xl font-bold text-foreground sm:flex-1">{selectedActiveQuote ? '重新报价' : '卖方报价'}</h2>
                  <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-300">本次更改 {quoteChangeCount} 项</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <QuoteTopMetric label="合约结构" value={structureName(selectedRFQ.contractStructure)} />
                  <QuoteTopMetric label="标的资产" value={`${selectedRFQ.underlyingCode}/${getSettlementCurrency(selectedRFQ)}`} />
                  <QuoteTopMetric label="方向" value={directionName(selectedRFQ.direction)} highlight />
                  <QuoteTopMetric label="名义本金" value={`${usdtToNumber(selectedRFQ.notionalUSDT).toLocaleString()} ${getSettlementCurrency(selectedRFQ)}`} />
                  <QuoteTopMetric label="持仓周期" value={getContractDays(selectedRFQ)} />
                </div>

                {selectedActiveQuote ? (
                  <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-xs leading-5 text-amber-100">
                    <div className="font-semibold">当前有效报价：开仓费率 {formatRateFromBp(selectedActiveQuote.premiumRate, '0.00%')}，保证金率 {formatRateFromBp(selectedActiveQuote.marginRate, '0.00%')}</div>
                    <div className="mt-1 text-amber-100/80">重新报价时将先取消当前报价，待链上确认后再提交新报价。原报价服务费不退，原履约保证金按合约规则释放。</div>
                  </div>
                ) : null}

                <QuoteTable title="1. 报价条款">
                  <QuoteRow label="买方最高开仓费率" original={formatRateFromBp(selectedRFQ.maxPremiumRate)} changed={formatPercentInput(quoteForm.premiumRate)}>
                    <QuoteRateInput value={quoteForm.premiumRate} onChange={(e) => setQuoteForm((p) => ({ ...p, premiumRate: sanitizePercentInput(e.target.value) }))} onBlur={() => setQuoteForm((p) => ({ ...p, premiumRate: clampPercentInput(p.premiumRate, 0) }))} />
                  </QuoteRow>
                  {selectedStructure === 2 ? (
                    <QuoteRow label="买方最高可接受分成比例" original={formatRateFromBp(selectedRFQ.profitShareRate, '0.00%')} changed={formatPercentInput(quoteForm.profitShareRate)}>
                      <QuoteRateInput type="number" min="0" max="100" step="0.01" value={quoteForm.profitShareRate} onChange={(e) => setQuoteForm((p) => ({ ...p, profitShareRate: e.target.value }))} />
                    </QuoteRow>
                  ) : null}
                  {selectedStructure === 1 ? (
                    <QuoteRow label="买方最高可接受隔夜利率" original={formatDailyRateFromBp(selectedRFQ.buyerMaxOvernightRateBp, '0.00%/天')} changed={quoteForm.overnightRateBp ? `${Number(quoteForm.overnightRateBp).toFixed(2)}%/天` : ''}>
                      <QuoteRateInput suffix="%/天" type="number" min="0" step="0.01" value={quoteForm.overnightRateBp} onChange={(e) => setQuoteForm((p) => ({ ...p, overnightRateBp: sanitizePercentInput(e.target.value) }))} />
                    </QuoteRow>
                  ) : null}
                  <QuoteRow label="结算币种" original={getSettlementCurrency(selectedRFQ)} locked />
                </QuoteTable>

                <QuoteTable title="2. 买方资金责任">
                  <QuoteRow label="买方初始保证金率" original={selectedStructure === 0 ? '无' : formatRateFromBp(selectedRFQ.buyerMarginRate, '0.00%')} locked />
                  <QuoteRow label="买方追保时限" original={selectedStructure === 0 ? '无' : formatHoursFromSeconds(selectedRFQ.buyerMarginCallDeadline)} locked />
                  <QuoteRow label="买方单次最低追加保证金率" original={selectedStructure === 0 ? '无' : formatRateFromBp(selectedRFQ.buyerAdditionalMarginRate, '0.00%')} locked />
                  <QuoteRow label="买方追保触发线" original={selectedStructure === 0 ? '无' : formatRateFromBp(selectedRFQ.buyerMaintenanceMarginRate, '0.00%')} locked />
                  <QuoteRow label="买方强平触发线" original={selectedStructure === 0 ? '无' : formatRateFromBp(selectedRFQ.buyerLiquidationMarginRate, '0.00%')} locked />
                </QuoteTable>

                <QuoteTable title="3. 卖方履约要求">
                  <QuoteRow label="卖方初始保证金率" original={formatRateFromBp(minAllowedMarginRateBp)} changed={formatPercentInput(quoteForm.marginRate)}>
                    <QuoteRateInput value={quoteForm.marginRate} onChange={(e) => setQuoteForm((p) => ({ ...p, marginRate: sanitizePercentInput(e.target.value) }))} onBlur={() => setQuoteForm((p) => ({ ...p, marginRate: clampPercentInput(p.marginRate, minAllowedMarginRateBp) }))} />
                  </QuoteRow>
                  <QuoteRow label="卖方追保时限" original={formatHoursFromSeconds(selectedRFQ.sellerMarginCallDeadline || selectedRFQ.marginCallDeadline)} changed={quoteForm.sellerMarginCallHours ? `${quoteForm.sellerMarginCallHours}小时` : ''}>
                    <input className="nst-input h-8 rounded-md px-2 py-1 text-center text-xs" type="number" min="1" max="24" value={quoteForm.sellerMarginCallHours} onChange={(e) => setQuoteForm((p) => ({ ...p, sellerMarginCallHours: e.target.value.replace(/[^\d]/g, '') }))} onBlur={(e) => setQuoteForm((p) => ({ ...p, sellerMarginCallHours: clampHoursInput(e.target.value) }))} />
                  </QuoteRow>
                  <QuoteRow label="卖方单次最低追加保证金率" original={formatRateFromBp(selectedRFQ.sellerAdditionalMarginRate, '0.00%')} changed={formatPercentInput(quoteForm.sellerAdditionalMarginRate)}>
                    <QuoteRateInput value={quoteForm.sellerAdditionalMarginRate} onChange={(e) => setQuoteForm((p) => ({ ...p, sellerAdditionalMarginRate: sanitizePercentInput(e.target.value) }))} placeholder="选填" />
                  </QuoteRow>
                  <QuoteRow label="卖方追保触发线" original={formatRateFromBp(selectedRFQ.sellerMaintenanceMarginRate, '0.00%')} changed={formatPercentInput(quoteForm.sellerMaintenanceMarginRate)}>
                    <QuoteRateInput value={quoteForm.sellerMaintenanceMarginRate} onChange={(e) => setQuoteForm((p) => ({ ...p, sellerMaintenanceMarginRate: sanitizePercentInput(e.target.value) }))} placeholder="选填" />
                  </QuoteRow>
                  <QuoteRow label="卖方强平触发线" original={formatRateFromBp(selectedRFQ.sellerLiquidationMarginRate, '0.00%')} changed={formatPercentInput(quoteForm.sellerLiquidationMarginRate)}>
                    <QuoteRateInput value={quoteForm.sellerLiquidationMarginRate} onChange={(e) => setQuoteForm((p) => ({ ...p, sellerLiquidationMarginRate: sanitizePercentInput(e.target.value) }))} placeholder="选填" />
                  </QuoteRow>
                </QuoteTable>

                <QuoteTable title="4. 双方执行规则">
                  <QuoteRow label="提前行权" original={`T+${Math.min(5, Math.max(0, Number(selectedRFQ.exerciseDelay ?? 1)))}`} locked />
                  <QuoteRow label="喂价规则" original={feedRuleLabel(selectedRFQ.feedRule)} locked />
                  <QuoteRow label="仲裁窗口" original={formatHoursFromSeconds(selectedRFQ.arbitrationWindow, 24)} locked />
                  <QuoteRow label="强平规则" original={Number(selectedRFQ.liquidationRule || 0) === 0 ? '不接受强平' : '接受强平'} locked />
                  {Number(selectedRFQ.liquidationRule || 0) !== 0 ? (
                    <>
                      <QuoteRow label="连续触发天数" original={`${Number(selectedRFQ.consecutiveDays || 1)}天`} locked />
                      <QuoteRow label="连续浮动比例" original={`${Number(selectedRFQ.dailyLimitPercent || 0)}%`} locked />
                    </>
                  ) : null}
                </QuoteTable>

                {submitError ? (
                  <div className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3" role="alert">
                    <div className="text-sm font-semibold text-destructive">报价提交失败</div>
                    <div className="mt-1 break-words text-sm leading-5 text-destructive/90">{submitError}</div>
                  </div>
                ) : null}
              </div>
              {submitError && !quoteConfirmOpen ? (
                <div className="grid shrink-0 grid-cols-3 gap-2 border-t border-border/70 bg-card px-4 py-4 sm:px-6">
                  <ActionButton variant="ghost" onClick={closeQuoteDialog} disabled={submitting}>关闭</ActionButton>
                  {selectedActiveQuote ? (
                    <ActionButton variant="destructive" onClick={() => void cancelCurrentQuote(selectedRFQ)} disabled={submitting || selectedQuoteIsCancelling}>
                      {selectedQuoteIsCancelling ? '取消中...' : '取消当前报价'}
                    </ActionButton>
                  ) : <ActionButton variant="ghost" onClick={() => setSubmitError('')} disabled={submitting}>返回修改</ActionButton>}
                  <ActionButton onClick={() => void submitSelectedQuote()} disabled={submitting}>{submitting ? '重试中...' : '重试'}</ActionButton>
                </div>
              ) : (
                <div className={`grid shrink-0 gap-2 border-t border-border/70 bg-card px-4 py-4 sm:px-6 ${selectedActiveQuote ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  {selectedActiveQuote ? (
                    <ActionButton variant="destructive" onClick={() => void cancelCurrentQuote(selectedRFQ)} disabled={submitting || selectedQuoteIsCancelling}>
                      {selectedQuoteIsCancelling ? '取消中...' : '取消当前报价'}
                    </ActionButton>
                  ) : null}
                  <ActionButton variant="ghost" onClick={closeQuoteDialog} disabled={submitting}>取消</ActionButton>
                  <ActionButton onClick={() => void submitSelectedQuote()} disabled={submitting}>
                    {submitting ? (selectedQuoteIsCancelling ? '取消原报价中...' : '提交中...') : selectedActiveQuote ? '重新报价' : '提交报价'}
                  </ActionButton>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {selectedRFQ ? (
        <QuoteSubmissionConfirmModal
          open={quoteConfirmOpen}
          submitting={submitting}
          error={submitError}
          confirmed={quoteConfirmed}
          onConfirmedChange={setQuoteConfirmed}
          onClose={returnToQuoteForm}
          onCloseAll={closeQuoteDialog}
          onRetry={() => void submitSelectedQuote(true)}
          onConfirm={() => void submitSelectedQuote(true)}
          replaceExistingQuote={Boolean(selectedActiveQuote)}
          submittingLabel={selectedQuoteIsCancelling ? '取消原报价中...' : replacementCancelled ? '提交新报价中...' : undefined}
          structure={structureName(selectedRFQ.contractStructure)}
          underlyingName={selectedRFQ.underlyingName}
          underlyingCode={selectedRFQ.underlyingCode}
          direction={selectedRFQ.direction}
          notionalAmount={usdtToNumber(selectedRFQ.notionalUSDT)}
          settlementCurrency={getSettlementCurrency(selectedRFQ)}
          premiumRate={Number(quoteForm.premiumRate || 0)}
          marginRate={Number(quoteForm.marginRate || 0)}
          overnightRate={selectedStructure === 1 ? Number(quoteForm.overnightRateBp || 0) : 0}
          overnightDays={Math.max(1, Math.ceil((Number(selectedRFQ.expiryTimestamp || 0) - Number(selectedRFQ.createdAt || 0)) / 86400))}
          profitShareRate={selectedStructure === 2 ? Number(quoteForm.profitShareRate || 0) : 0}
        />
      ) : null}

      {detailRFQ ? (
        <OrderDetailModal
          open
          order={detailRFQ}
          onClose={closeDetailDialog}
          actions={<>
            <section className="mb-3 rounded-lg border border-border/70 bg-secondary/15 p-3" aria-label="报价状态与钱包身份">
              <div className="text-sm font-semibold">有效报价容量 {detailQuoteCount === null ? '--' : detailQuoteCount}/{MAX_QUOTES_PER_RFQ}</div>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">仅统计已上链且未失效的报价；未签名、授权中及待上链不占名额。买方尚未接受的有效报价也会显示。</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {detailIsOwnedByAccount ? '当前钱包是订单买方，可查看全部有效报价。'
                  : `当前钱包不是订单买方。订单买方：${detailRFQ.buyer}；当前钱包：${account || '未连接'}。其他卖方的报价仅订单买方可见，报价数量不代表当前钱包已提交。`}
              </p>
              {!detailIsOwnedByAccount ? <ActionButton size="sm" variant="ghost" className="mt-2" onClick={account ? switchAccount : connect}>
                {account ? '切换至订单买方钱包' : '连接订单买方钱包'}
              </ActionButton> : null}
              {detailQuotesError || detailSnapshot?.error ? <p className="mt-2 text-xs text-destructive" role="alert">{detailQuotesError || detailSnapshot?.error}</p> : null}
              <ActionButton className="mt-2 w-full" size="sm" variant="ghost" onClick={() => setDetailQuotesRefreshKey(value => value + 1)} disabled={detailQuotesLoading || acceptingQuoteId !== null}>
                {detailQuotesLoading ? '正在读取链上报价...' : '刷新报价'}
              </ActionButton>
            </section>
            {detailIsOwnedByAccount ? (
            <section className="rounded-lg border border-primary/30 bg-primary/10 p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">卖方报价</h3>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {detailQuotesLoading
                      ? '正在同步报价，询价详情可正常查看。'
                      : detailSnapshot?.error ? '报价读取失败，请重试，当前列表仅供参考。'
                      : detailQuotes.length > 0
                        ? `已收到 ${detailQuotes.length} 个有效报价，可接受报价。`
                        : '当前暂无有效报价。'}
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-primary/30 bg-background/40 px-2 py-1 text-xs font-semibold text-primary">
                  {detailQuoteCount === null ? '--' : detailQuoteCount}/{MAX_QUOTES_PER_RFQ}
                </span>
              </div>

              <QuoteCancellationNotice quotes={detailQuoteRecords.cancelled} stale={Boolean(detailQuotesLoading || detailSnapshot?.error)} />
              {detailQuotesLoading ? (
                <div className="mt-3 rounded-md border border-border/70 bg-background/30 px-3 py-4 text-center text-xs text-muted-foreground">报价同步中...</div>
              ) : detailQuotes.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {detailQuotes.map((quote, index) => {
                    const structure = Number(detailRFQ.contractStructure || 0);
                    const busy = acceptingQuoteId !== null;
                    return (
                      <div key={quote.quoteId} className="rounded-md border border-border/80 bg-background/45 p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-foreground">报价 {index + 1}</div>
                            <div className="mt-1 text-xs text-muted-foreground">
                              {formatShortAddress(quote.seller)} · {Number(detailRFQ.sellerType || quote.sellerType || 0) === 2 ? '指定卖方' : Number(quote.sellerType || 0) === 1 ? '席位卖方' : '开放卖方'}
                            </div>
                          </div>
                          <ActionButton size="sm" onClick={() => void acceptQuoteFromDetail(quote)} disabled={busy || detailQuotesLoading || Boolean(detailSnapshot?.error)}>
                            {acceptingQuoteId === Number(quote.quoteId) ? '确认中...' : '接受报价'}
                          </ActionButton>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                          <DetailQuoteField label="开仓费率" value={formatRateFromBp(quote.premiumRate, '0.00%')} highlight />
                          <DetailQuoteField label="开仓费" value={`${usdtToNumber(quote.premiumAmount ?? 0n).toLocaleString()} ${getSettlementCurrency(detailRFQ)}`} />
                          <DetailQuoteField label="保证金率" value={formatRateFromBp(quote.marginRate, '0.00%')} />
                          <DetailQuoteField label="保证金" value={`${usdtToNumber(quote.marginAmount ?? 0n).toLocaleString()} ${getSettlementCurrency(detailRFQ)}`} />
                          {structure === 1 ? <DetailQuoteField label="隔夜利率" value={formatDailyRateFromBp(quote.overnightRateBp, '0.00%/天')} /> : null}
                          {structure === 2 ? <DetailQuoteField label="盈利分成" value={formatRateFromBp(quote.profitShareRate, '0.00%')} /> : null}
                          <DetailQuoteField label="报价时间" value={formatFullDateTime(quote.createdAt)} />
                          <DetailQuoteField label="有效期至" value={formatFullDateTime(quote.expiresAt)} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
              <QuoteRecordsGroup title="历史报价" count={detailQuoteRecords.history.length} collapsed>
                {detailQuoteRecords.history.map(quote => {
                  const status = inactiveBuyerQuoteStatus(quote, nowTimestamp);
                  return <QuoteConditionRow key={quote.quoteId} title={`报价 #${quote.quoteId} · ${formatShortAddress(quote.seller)}`}
                    timestamp={formatFullDateTime(quote.createdAt)} status={status ?? 0} items={[
                      { label: '开仓费率', value: formatRateFromBp(quote.premiumRate, '0.00%') },
                      { label: '保证金率', value: formatRateFromBp(quote.marginRate, '0.00%') },
                    ]} actions={null}>
                    {status === 4 && Number(quote.cancelledAt || 0) > 0 && <p className="mt-1 text-xs text-rose-300">取消时间：{formatFullDateTime(quote.cancelledAt)}（北京时间）</p>}
                  </QuoteConditionRow>;
                })}
              </QuoteRecordsGroup>
            </section>
          ) : (
            <section className="rounded-lg border border-border/70 bg-secondary/15 p-3">
              <div className="text-sm font-semibold text-foreground">{detailMyActiveQuote ? '我的有效报价' : '提交卖方报价'}</div>
              <div className="mt-1 text-xs leading-5 text-muted-foreground">{detailMyActiveQuote ? '当前钱包已经提交过报价，可以取消或重新报价。' : '其他卖方的报价仅订单买方可见。你可以根据询价条件提交自己的报价。'}</div>
              {detailMyActiveQuote ? <MyActiveQuoteSummary quote={detailMyActiveQuote} rfq={detailRFQ} compact /> : null}
              {isConnected ? (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {detailMyActiveQuote ? (
                    <ActionButton variant="destructive" onClick={() => void cancelCurrentQuote(detailRFQ)} disabled={cancellingQuoteId === Number(detailMyActiveQuote.quoteId)}>
                      {cancellingQuoteId === Number(detailMyActiveQuote.quoteId) ? '取消中...' : '取消报价'}
                    </ActionButton>
                  ) : null}
                  <ActionButton className={detailMyActiveQuote ? '' : 'col-span-2'} onClick={() => quoteFromDetail(detailRFQ)} disabled={Boolean(quoteBlockedReason(detailRFQ))}>
                    {quoteBlockedReason(detailRFQ) || (detailMyActiveQuote ? '重新报价' : '立即报价')}
                  </ActionButton>
                </div>
              ) : (
                <ActionButton className="mt-3 w-full" onClick={connect}>连接钱包后报价</ActionButton>
              )}
            </section>
          )}</>}
        />
      ) : null}
    </div>
  );
}

function MyActiveQuoteSummary({ quote, rfq, compact = false }: { quote: RFQQuote; rfq: RFQOrder; compact?: boolean }) {
  const currency = getSettlementCurrency(rfq);
  const structure = Number(rfq.contractStructure || 0);
  const amount = (value?: bigint) => `${usdtToNumber(value ?? 0n).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;
  return (
    <div className={`${compact ? 'mt-3' : 'mt-4'} rounded-lg border border-primary/30 bg-primary/10 p-3`}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold text-primary">我的有效报价 #{quote.quoteId}</span>
        <span className="text-[11px] text-muted-foreground">有效期至 {formatFullDateTime(quote.expiresAt)}</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
        <DetailQuoteField label="开仓费率" value={formatRateFromBp(quote.premiumRate, '0.00%')} highlight />
        <DetailQuoteField label="开仓费" value={amount(quote.premiumAmount)} />
        <DetailQuoteField label="保证金率" value={formatRateFromBp(quote.marginRate, '0.00%')} />
        <DetailQuoteField label="履约保证金" value={amount(quote.marginAmount)} />
        {structure === 1 ? <DetailQuoteField label="隔夜利率" value={formatDailyRateFromBp(quote.overnightRateBp, '0.00%/天')} /> : null}
        {structure === 2 ? <DetailQuoteField label="盈利分成" value={formatRateFromBp(quote.profitShareRate, '0.00%')} /> : null}
      </div>
    </div>
  );
}


function DetailQuoteField({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-muted-foreground">{label}</div>
      <div className={`mt-1 break-words font-semibold ${highlight ? 'text-emerald-300' : 'text-foreground'}`}>{value}</div>
    </div>
  );
}


function QuoteRateInput({ suffix = '%', className = '', ...props }: InputHTMLAttributes<HTMLInputElement> & { suffix?: string }) {
  return (
    <div className="relative min-w-0">
      <input
        {...props}
        inputMode={props.inputMode ?? 'decimal'}
        className={`nst-input h-8 rounded-md py-1 pl-2 text-center text-xs ${suffix.length > 1 ? 'pr-12' : 'pr-7'} ${className}`}
      />
      <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-muted-foreground">
        {suffix}
      </span>
    </div>
  );
}

function QuoteTopMetric({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="rounded-lg border border-cyan-400/25 bg-sky-500/5 px-3 py-2 text-center">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={`mt-1 text-xs font-semibold sm:text-sm ${highlight ? 'text-emerald-300' : 'text-foreground'}`}>{value}</div>
    </div>
  );
}

function QuoteTable({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-sm font-bold text-foreground">{title}</div>
      <div className="overflow-hidden rounded-lg border border-cyan-400/20">
        <div className="grid grid-cols-[1fr_0.8fr_1fr] border-b border-cyan-400/20 bg-sky-500/10 px-3 py-2 text-center text-[11px] font-medium text-muted-foreground">
          <span>条款</span>
          <span>原值</span>
          <span>修改为</span>
        </div>
        <div className="divide-y divide-cyan-400/15">{children}</div>
      </div>
    </div>
  );
}

function QuoteRow({ label, original, changed, locked = false, children }: { label: string; original: string; changed?: string; locked?: boolean; children?: ReactNode }) {
  const hasChanged = !locked && Boolean(changed && changed.trim() && changed.trim() !== original.trim());
  return (
    <div className="grid min-h-9 grid-cols-[1fr_0.8fr_1fr] items-center px-3 py-1.5 text-xs">
      <div className="pr-2 text-muted-foreground">{label}</div>
      <div className="text-center font-medium text-foreground">{original || '--'}</div>
      <div className="pl-2 text-center">
        {locked ? (
          <span className="text-muted-foreground">不可修改</span>
        ) : children ? (
          children
        ) : (
          <span className={hasChanged ? 'font-semibold text-emerald-300' : 'text-muted-foreground'}>{changed || ''}</span>
        )}
      </div>
    </div>
  );
}

export default BuyerHall;
