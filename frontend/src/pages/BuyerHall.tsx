import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { usdtToNumber } from '../utils/transformers';
import { useOptions } from '../hooks';
import { useSeatManager } from '../hooks/useSeatManager';
import { useWalletContext } from '../context/WalletContext';
import { ActionButton, EmptyState, FormField, LoadingState, PageHeader, PillTab, SectionCard } from '../components/UI';
import OrderDetailModal from '../components/OrderDetailModal';
import { getQuoteSubmissionRoute } from '../utils/quoteRouting';
import { orderMatchesAssetPresetSearch } from '../constants/assetPresets';
import { getMarketListingExpiresAt, isMarketListingExpired, MAX_QUOTES_PER_BUYER_RFQ } from '../utils/marketLifecycle';

interface RFQOrder {
  orderId: number;
  buyer: string;
  seller?: string;
  underlyingName: string;
  underlyingCode: string;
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
  buyerMaintenanceMarginRate?: number;
  buyerLiquidationMarginRate?: number;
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
  expiryTimestamp: number;
  status: string;
  createdAt: number;
}

type SortMode = 'newest' | 'oldest' | 'notional_desc';
const PAGE_SIZE = 10;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const MAX_QUOTES_PER_RFQ = MAX_QUOTES_PER_BUYER_RFQ;

const structureName = (value?: number) => {
  if (Number(value) === 1) return '差价结构';
  if (Number(value) === 2) return '共赢结构';
  return '期权结构';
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
const formatDateTime = (timestamp?: number) =>
  timestamp
    ? new Date(timestamp * 1000).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '--';

const formatShortCountdown = (targetTimestamp: number, nowTimestamp: number) => {
  const remaining = Math.max(0, targetTimestamp - nowTimestamp);
  if (remaining <= 0) return '已结束';
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return `${minutes}分 ${seconds.toString().padStart(2, '0')}秒`;
};

const directionName = (value?: string) => {
  const normalized = String(value || '').toUpperCase();
  if (normalized === '1' || normalized === 'PUT') return '看跌 Put';
  return '看涨 Call';
};

const formatAmount = (value: bigint) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(usdtToNumber(value));

export function BuyerHall() {
  const { account, connect } = useWalletContext();
  const { getAllActiveRFQs, getQuotesForOrder, submitQuote, createSellerOrder, isConnected } = useOptions();
  const { isSeatActive, getSeatCapacity } = useSeatManager();
  const navigate = useNavigate();

  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [rfqs, setRfqs] = useState<RFQOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRFQ, setSelectedRFQ] = useState<RFQOrder | null>(null);
  const [detailRFQ, setDetailRFQ] = useState<RFQOrder | null>(null);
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
  const [seatActive, setSeatActive] = useState(false);
  const [seatAvailableLimit, setSeatAvailableLimit] = useState<bigint>(0n);
  const [seatSingleOrderLimit, setSeatSingleOrderLimit] = useState<bigint>(0n);
  const [quoteCounts, setQuoteCounts] = useState<Record<number, number>>({});
  const [nowTimestamp, setNowTimestamp] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = window.setInterval(() => setNowTimestamp(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadRFQs = async () => {
    setLoading(true);
    try {
      const orders = await getAllActiveRFQs();
      const summaries = await Promise.all(
        (orders as RFQOrder[]).map(async (order) => {
          const quotes = await getQuotesForOrder(Number(order.orderId));
          const activeCount = quotes.filter((quote: any) => Number(quote.status || 0) === 0).length;
          return [Number(order.orderId), activeCount] as const;
        })
      );
      const nextQuoteCounts = Object.fromEntries(summaries);
      setRfqs((orders as RFQOrder[]).filter((order) => (nextQuoteCounts[Number(order.orderId)] || 0) < MAX_QUOTES_PER_RFQ && !isMarketListingExpired(order)));
      setQuoteCounts(nextQuoteCounts);
      if (account) {
        setSeatActive(await isSeatActive(account));
        const capacity = await getSeatCapacity(account);
        setSeatAvailableLimit(capacity?.availableNotionalLimit ?? 0n);
        setSeatSingleOrderLimit(capacity?.singleOrderLimit ?? 0n);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRFQs().catch(console.error);
  }, [account]);

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = rfqs.filter((rfq) => {
      if (!query) return true;
      return orderMatchesAssetPresetSearch(rfq, query);
    });
    return list.sort((a, b) => {
      if (sortMode === 'oldest') return Number(a.createdAt || 0) - Number(b.createdAt || 0);
      if (sortMode === 'notional_desc') return usdtToNumber(b.notionalUSDT) - usdtToNumber(a.notionalUSDT);
      return Number(b.createdAt || 0) - Number(a.createdAt || 0);
    });
  }, [rfqs, searchQuery, sortMode]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageOrders = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const minAllowedMarginRateBp = selectedRFQ ? Math.max(Number(selectedRFQ.minMarginRate || 0), 1000) : 1000;

  const quoteBlockedReason = (rfq: RFQOrder) => {
    if ((quoteCounts[Number(rfq.orderId)] || 0) >= MAX_QUOTES_PER_RFQ) return '报价已满';
    const sellerType = Number(rfq.sellerType || 0);
    if (sellerType === 1 && !seatActive) return '该 RFQ 仅允许可接单的席位卖方报价。';
    if (sellerType === 1 && seatSingleOrderLimit > 0n && rfq.notionalUSDT > seatSingleOrderLimit) return '订单名义本金超过席位单笔额度。';
    if (sellerType === 1 && rfq.notionalUSDT > seatAvailableLimit) return '席位可用额度不足，暂不能报价。';
    if (sellerType === 2) {
      const designatedSeller = String(rfq.designatedSeller || ZERO_ADDRESS).toLowerCase();
      if (!account || designatedSeller !== account.toLowerCase()) return '该 RFQ 仅允许指定卖方地址报价。';
    }
    return '';
  };

  const openQuote = (rfq: RFQOrder) => {
    const blocked = quoteBlockedReason(rfq);
    if (blocked) return;
    const maxPremiumRate = Number(rfq.maxPremiumRate || 0);
    setSelectedRFQ(rfq);
    setSubmitError('');
    setQuoteForm({
      premiumRate: maxPremiumRate > 0 ? (maxPremiumRate / 100).toFixed(2) : '5.00',
      marginRate: (Math.max(Number(rfq.minMarginRate || 0), 1000) / 100).toFixed(2),
      liquidationRule: 0,
      consecutiveDays: 3,
      dailyLimitPercent: 10,
      overnightRateBp: '0',
      profitShareRate: '20.00',
      sellerAdditionalMarginRate: Number(rfq.sellerAdditionalMarginRate || 0) ? (Number(rfq.sellerAdditionalMarginRate) / 100).toFixed(2) : '',
      sellerMarginCallHours: String(Math.max(1, Math.round(Number(rfq.sellerMarginCallDeadline || rfq.marginCallDeadline || 12 * 3600) / 3600))),
      sellerMaintenanceMarginRate: Number(rfq.sellerMaintenanceMarginRate || 0) ? (Number(rfq.sellerMaintenanceMarginRate) / 100).toFixed(2) : '',
      sellerLiquidationMarginRate: Number(rfq.sellerLiquidationMarginRate || 0) ? (Number(rfq.sellerLiquidationMarginRate) / 100).toFixed(2) : '',
      sellerWithdrawableMarginRate: Number(rfq.sellerWithdrawableMarginRate || 0) ? (Number(rfq.sellerWithdrawableMarginRate) / 100).toFixed(2) : '',
    });
  };

  const submitSelectedQuote = async () => {
    if (!selectedRFQ) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const premiumRateBp = Math.round(Number(quoteForm.premiumRate || 0) * 100);
      const marginRateBp = Math.round(Number(quoteForm.marginRate || 0) * 100);
      const maxPremiumRate = Number(selectedRFQ.maxPremiumRate || 0);
      if (isMarketListingExpired(selectedRFQ, nowTimestamp)) throw new Error('该买方询价已过期，不可继续报价。');
      if (!Number.isFinite(premiumRateBp) || premiumRateBp <= 0) throw new Error('请输入有效的期权费率。');
      if (marginRateBp < minAllowedMarginRateBp) throw new Error(`保证金率不能低于 ${(minAllowedMarginRateBp / 100).toFixed(2)}%。`);
      const contractStructure = Number(selectedRFQ.contractStructure || 0);
      const profitShareRate = contractStructure === 2 ? Math.round(Number(quoteForm.profitShareRate || 0) * 100) : 0;
      const overnightRateBp = contractStructure === 0 ? 0 : Number(quoteForm.overnightRateBp || 0);
      const maxOvernightRateBp = Number(selectedRFQ.buyerMaxOvernightRateBp || 0);
      if (profitShareRate > 10000) throw new Error('盈利分成不能超过 100%。');
      const sellerMaintenance = Number(quoteForm.sellerMaintenanceMarginRate || 0);
      const sellerLiquidation = Number(quoteForm.sellerLiquidationMarginRate || 0);
      const sellerWithdrawable = Number(quoteForm.sellerWithdrawableMarginRate || 0);
      if (sellerMaintenance > 0 && sellerMaintenance > Number(quoteForm.marginRate || 0)) throw new Error('卖方补足目标线不能高于本次报价保证金率。');
      if (sellerLiquidation > 0 && sellerMaintenance > 0 && sellerLiquidation >= sellerMaintenance) throw new Error('卖方追保燃烧线必须低于补足目标线。');
      if (sellerWithdrawable > 0 && sellerWithdrawable > Number(quoteForm.marginRate || 0)) throw new Error('卖方可提取保证金比例不能高于本次报价保证金率。');
      const consecutiveDays = Math.max(1, Math.round(Number(quoteForm.consecutiveDays || 1)));
      const dailyLimitPercent = Math.max(0, Math.min(100, Math.round(Number(quoteForm.dailyLimitPercent || 0))));
      const route = getQuoteSubmissionRoute(premiumRateBp, maxPremiumRate);

      if (route.kind === 'seller-order') {
        const confirmed = window.confirm(`${route.confirmTitle}\n\n${route.confirmMessage}`);
        if (!confirmed) return;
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
          sellerWithdrawableMarginRate: Math.round(Number(quoteForm.sellerWithdrawableMarginRate || 0) * 100),
          buyerMarginRate: Number(selectedRFQ.buyerMarginRate || 0),
          buyerMaintenanceMarginRate: Number(selectedRFQ.buyerMaintenanceMarginRate || 0),
          buyerLiquidationMarginRate: Number(selectedRFQ.buyerLiquidationMarginRate || 0),
          overnightRateBp,
          profitShareRate,
          contractStructure,
          liquidationRule: quoteForm.liquidationRule,
          consecutiveDays,
          dailyLimitPercent,
          exerciseDelay: Math.max(1, Number(selectedRFQ.exerciseDelay || 1)),
          feedRule: Number(selectedRFQ.feedRule || 0),
          arbitrationWindow: Number(selectedRFQ.arbitrationWindow || 24 * 3600),
          marginCallDeadline: Number(clampHoursInput(quoteForm.sellerMarginCallHours)) * 3600,
          dividendAdjustment: Boolean(selectedRFQ.dividendAdjustment),
        });
        setSelectedRFQ(null);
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
        sellerAdditionalMarginRate: Math.round(Number(quoteForm.sellerAdditionalMarginRate || 0) * 100),
        sellerMarginCallDeadline: Number(clampHoursInput(quoteForm.sellerMarginCallHours)) * 3600,
        sellerMaintenanceMarginRate: Math.round(Number(quoteForm.sellerMaintenanceMarginRate || 0) * 100),
        sellerLiquidationMarginRate: Math.round(Number(quoteForm.sellerLiquidationMarginRate || 0) * 100),
        sellerWithdrawableMarginRate: Math.round(Number(quoteForm.sellerWithdrawableMarginRate || 0) * 100),
        liquidationRule: quoteForm.liquidationRule,
        consecutiveDays,
        dailyLimitPercent,
        notionalUSDT: selectedRFQ.notionalUSDT,
      });
      setSelectedRFQ(null);
      await loadRFQs();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '报价提交失败，请检查参数和钱包授权后重试。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="买方大厅"
        description="展示买方发布的 RFQ，卖方可以按自己的费率和保证金条件提交报价。"
        action={<ActionButton onClick={() => navigate('/create-rfq')}>创建询价单</ActionButton>}
      />

      <SectionCard>
        <div className="space-y-4">
          <input className="nst-input" placeholder="搜索资产名称、代码、市场或国家" value={searchQuery} onChange={(event) => { setSearchQuery(event.target.value); setCurrentPage(1); }} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PillTab options={[{ label: '最新发布', value: 'newest' }, { label: '最早发布', value: 'oldest' }, { label: '名义本金高', value: 'notional_desc' }]} activeValue={sortMode} onChange={(value) => setSortMode(value as SortMode)} />
            <ActionButton variant="ghost" onClick={() => loadRFQs()} disabled={loading}>刷新订单</ActionButton>
          </div>
        </div>
      </SectionCard>

      {!isConnected ? (
        <SectionCard><div className="flex items-center justify-between gap-4"><span className="text-sm text-muted-foreground">连接钱包后可以提交卖方报价。</span><ActionButton onClick={connect}>连接钱包</ActionButton></div></SectionCard>
      ) : null}

      {loading ? <LoadingState text="正在加载买方询价单..." /> : pageOrders.length === 0 ? <EmptyState title="暂无买方询价单" message="当前没有匹配的买方询价单。" /> : (
        <div className="space-y-4">
          {pageOrders.map((rfq) => {
            const blocked = quoteBlockedReason(rfq);
            const quoteCount = quoteCounts[Number(rfq.orderId)] || 0;
            const quoteDeadline = getMarketListingExpiresAt(rfq);
            const quoteWindowText = Number(rfq.createdAt || 0) ? formatShortCountdown(quoteDeadline, nowTimestamp) : '--';
            return (
              <SectionCard key={rfq.orderId}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-lg font-semibold text-foreground">{rfq.underlyingName}</h3>
                      <span className="rounded-full border border-sky-400/25 bg-sky-400/10 px-2 py-0.5 text-xs font-medium text-sky-300">
                        {structureName(rfq.contractStructure)}
                      </span>
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">
                      {rfq.underlyingCode} · {rfq.market} · {rfq.country} · #{rfq.orderId}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <ActionButton size="sm" variant="ghost" onClick={() => setDetailRFQ(rfq)}>查看详情</ActionButton>
                    <ActionButton size="sm" onClick={() => openQuote(rfq)} disabled={Boolean(blocked) || !isConnected}>{blocked || '立即报价'}</ActionButton>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-6">
                  <Metric label="方向" value={directionName(rfq.direction)} />
                  <Metric label="名义本金" value={formatAmount(rfq.notionalUSDT)} />
                  <Metric label="最高期权费率" value={`${(Number(rfq.maxPremiumRate || 0) / 100).toFixed(2)}%`} />
                  <Metric label="最高隔夜利息" value={Number(rfq.buyerMaxOvernightRateBp || 0) > 0 ? `${(Number(rfq.buyerMaxOvernightRateBp) / 100).toFixed(2)}%/天` : '--'} />
                  <Metric label="最低保证金率" value={`${(Number(rfq.minMarginRate || 0) / 100).toFixed(2)}%`} />
                  <Metric label="报价容量" value={`${quoteCount}/${MAX_QUOTES_PER_RFQ}`} />
                  <Metric label="报价窗口" value={quoteWindowText} />
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-4">
                  <Metric label="标的当前价格" value={rfq.refPrice || '--'} />
                  <Metric label="合约到期" value={formatDateTime(rfq.expiryTimestamp)} />
                  <Metric label="卖方要求" value={Number(rfq.sellerType || 0) === 1 ? '仅席位卖方' : Number(rfq.sellerType || 0) === 2 ? '仅指定地址' : '开放卖方'} />
                  <Metric label="隔夜利息" value={Number(rfq.contractStructure || 0) === 0 ? '--' : `${Number(rfq.overnightRateBp || 0)} BP/天`} />
                  <Metric label="盈利分成" value={Number(rfq.contractStructure || 0) === 2 ? `${(Number(rfq.profitShareRate || 0) / 100).toFixed(2)}%` : '--'} />
                </div>
              </SectionCard>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <SectionCard className="w-full max-w-2xl" title={`提交卖方报价 - #${selectedRFQ.orderId}`} action={<button className="text-muted-foreground hover:text-foreground" onClick={() => setSelectedRFQ(null)}>×</button>}>
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-4">
	                <Metric label="名义本金" value={`$${usdtToNumber(selectedRFQ.notionalUSDT).toLocaleString()}`} />
	                <Metric label="参考价格" value={selectedRFQ.refPrice || '--'} />
	                <Metric label="方向" value={selectedRFQ.direction === 'Call' ? '看涨' : '看跌'} />
	                <Metric label="费率上限" value={`${(Number(selectedRFQ.maxPremiumRate || 0) / 100).toFixed(2)}%`} />
	              </div>
	              <div className="rounded-xl border border-border bg-secondary/20 px-4 py-3 text-sm text-muted-foreground">
	                合约结构：<span className="font-semibold text-foreground">{structureName(selectedRFQ.contractStructure)}</span>
	              </div>
	              <div className="grid gap-4 sm:grid-cols-2">
	                <FormField label="费率 (%)"><input className="nst-input" value={quoteForm.premiumRate} onChange={(e) => setQuoteForm((p) => ({ ...p, premiumRate: sanitizePercentInput(e.target.value) }))} onBlur={() => setQuoteForm((p) => ({ ...p, premiumRate: clampPercentInput(p.premiumRate, 0) }))} /></FormField>
	                <FormField label="保证金率 (%)"><input className="nst-input" value={quoteForm.marginRate} onChange={(e) => setQuoteForm((p) => ({ ...p, marginRate: sanitizePercentInput(e.target.value) }))} onBlur={() => setQuoteForm((p) => ({ ...p, marginRate: clampPercentInput(p.marginRate, minAllowedMarginRateBp) }))} /></FormField>
	              </div>
	              <div className="grid gap-4 sm:grid-cols-2">
	                <FormField label="仓息 (BP/天)"><input className="nst-input" type="number" min="0" value={quoteForm.overnightRateBp} onChange={(e) => setQuoteForm((p) => ({ ...p, overnightRateBp: e.target.value.replace(/[^\d]/g, '') }))} /></FormField>
	                {Number(selectedRFQ.contractStructure || 0) === 2 ? <FormField label="盈利分成 (%)"><input className="nst-input" type="number" min="0" max="100" step="0.01" value={quoteForm.profitShareRate} onChange={(e) => setQuoteForm((p) => ({ ...p, profitShareRate: e.target.value }))} /></FormField> : null}
	              </div>
	              <FormField label="强平规则"><PillTab options={[{ label: '无自动强平', value: '0' }, { label: '连续触发', value: '1' }, { label: '波动阈值', value: '2' }]} activeValue={String(quoteForm.liquidationRule)} onChange={(value) => setQuoteForm((p) => ({ ...p, liquidationRule: Number(value) }))} /></FormField>
	              <div className="grid gap-4 sm:grid-cols-2">
	                <FormField label="连续触发天数"><input className="nst-input" type="number" min="1" step="1" value={quoteForm.consecutiveDays} onChange={(e) => setQuoteForm((p) => ({ ...p, consecutiveDays: Number(e.target.value.replace(/[^\d]/g, '') || 1) }))} /></FormField>
	                <FormField label="单日波动阈值 (%)"><input className="nst-input" type="number" min="0" step="0.01" value={quoteForm.dailyLimitPercent} onChange={(e) => setQuoteForm((p) => ({ ...p, dailyLimitPercent: Number(sanitizePercentInput(e.target.value) || 0) }))} /></FormField>
	              </div>
	              <div className="grid gap-4 sm:grid-cols-2">
	                <FormField label="卖方追保时限 (小时)"><input className="nst-input" type="number" min="1" max="24" value={quoteForm.sellerMarginCallHours} onChange={(e) => setQuoteForm((p) => ({ ...p, sellerMarginCallHours: e.target.value.replace(/[^\d]/g, '') }))} onBlur={(e) => setQuoteForm((p) => ({ ...p, sellerMarginCallHours: clampHoursInput(e.target.value) }))} /></FormField>
	                <FormField label="卖方追加保证金率 (%)"><input className="nst-input" value={quoteForm.sellerAdditionalMarginRate} onChange={(e) => setQuoteForm((p) => ({ ...p, sellerAdditionalMarginRate: sanitizePercentInput(e.target.value) }))} onBlur={(e) => setQuoteForm((p) => ({ ...p, sellerAdditionalMarginRate: e.target.value ? clampPercentInput(e.target.value, 0) : '' }))} placeholder="选填" /></FormField>
	                <FormField label="卖方补足目标线 (%)"><input className="nst-input" value={quoteForm.sellerMaintenanceMarginRate} onChange={(e) => setQuoteForm((p) => ({ ...p, sellerMaintenanceMarginRate: sanitizePercentInput(e.target.value) }))} onBlur={(e) => setQuoteForm((p) => ({ ...p, sellerMaintenanceMarginRate: e.target.value ? clampPercentInput(e.target.value, 0) : '' }))} placeholder="默认按保证金率" /></FormField>
	                <FormField label="卖方追保燃烧线 (%)"><input className="nst-input" value={quoteForm.sellerLiquidationMarginRate} onChange={(e) => setQuoteForm((p) => ({ ...p, sellerLiquidationMarginRate: sanitizePercentInput(e.target.value) }))} onBlur={(e) => setQuoteForm((p) => ({ ...p, sellerLiquidationMarginRate: e.target.value ? clampPercentInput(e.target.value, 0) : '' }))} placeholder="选填" /></FormField>
	                <FormField label="卖方可提取保证金比例 (%)"><input className="nst-input" value={quoteForm.sellerWithdrawableMarginRate} onChange={(e) => setQuoteForm((p) => ({ ...p, sellerWithdrawableMarginRate: sanitizePercentInput(e.target.value) }))} onBlur={(e) => setQuoteForm((p) => ({ ...p, sellerWithdrawableMarginRate: e.target.value ? clampPercentInput(e.target.value, 0) : '' }))} placeholder="默认初始保证金" /></FormField>
	              </div>
	              <SectionCard className="bg-secondary/20" title="报价摘要">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <Metric label="锁定保证金" value={`$${(usdtToNumber(selectedRFQ.notionalUSDT) * Number(quoteForm.marginRate || 0) / 100).toLocaleString()}`} />
                  <Metric label="目标期权费" value={`$${(usdtToNumber(selectedRFQ.notionalUSDT) * Number(quoteForm.premiumRate || 0) / 100).toLocaleString()}`} />
                </div>
              </SectionCard>
              {submitError ? <div className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm text-destructive">{submitError}</div> : null}
              <div className="flex justify-end gap-3"><ActionButton variant="ghost" onClick={() => setSelectedRFQ(null)}>取消</ActionButton><ActionButton onClick={submitSelectedQuote} disabled={submitting}>{submitting ? '提交中...' : '确认报价'}</ActionButton></div>
            </div>
          </SectionCard>
        </div>
      ) : null}

      {detailRFQ ? <OrderDetailModal open order={detailRFQ as any} onClose={() => setDetailRFQ(null)} /> : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-border bg-secondary/20 p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-sm font-semibold text-foreground">{value}</div></div>;
}

export default BuyerHall;
