import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { usdtToNumber } from '../utils/transformers';
import { useOptions } from '../hooks';
import { useSeatManager } from '../hooks/useSeatManager';
import { useWalletContext } from '../context/WalletContext';
import { ActionButton, EmptyState, FormField, LoadingState, PageHeader, PillTab, SectionCard, StatCard } from '../components/UI';
import { OrderCard } from '../components/OrderCard';
import OrderDetailModal from '../components/OrderDetailModal';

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
  initialMargin?: bigint;
  currentMargin?: bigint;
  maxPremiumRate: number;
  minMarginRate?: number;
  liquidationRule?: number;
  consecutiveDays?: number;
  dailyLimitPercent?: number;
  exerciseDelay?: number;
  sellerType?: number;
  designatedSeller?: string;
  arbitrationWindow?: number;
  marginCallDeadline?: number;
  dividendAdjustment?: boolean;
  feedRule?: number;
  expiryTimestamp: number;
  status: string;
  createdAt: number;
  matchedAt?: number;
  settledAt?: number;
  finalFeedRequestedAt?: number;
  lastFeedPrice?: bigint;
  dividendAmount?: bigint;
}

type SortMode = 'newest' | 'oldest' | 'notional_desc';
const PAGE_SIZE = 10;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

const Icon = ({ path, className = 'h-6 w-6 text-primary' }: { path: string; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);

const sanitizePercentInput = (value: string, decimals = 2) => {
  const normalized = value.replace(/[^\d.]/g, '');
  const [integer = '', ...fractionParts] = normalized.split('.');
  const fraction = fractionParts.join('').slice(0, decimals);
  const cleanInteger = integer.replace(/^0+(?=\d)/, '');

  if (normalized.includes('.')) return `${cleanInteger || '0'}.${fraction}`;
  return cleanInteger;
};

const formatPercentInput = (value: string, fallback = '0.00') => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : fallback;
};

const clampPercentInput = (value: string, minBp: number, maxBp = 10000) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return (minBp / 100).toFixed(2);

  const bp = Math.round(parsed * 100);
  const clampedBp = Math.min(Math.max(bp, minBp), maxBp);
  return (clampedBp / 100).toFixed(2);
};

const getSubmitQuoteErrorMessage = (error: unknown, minMarginRateBp: number, maxPremiumRateBp: number) => {
  const text = error instanceof Error ? error.message : String(error || '');
  if (/premium rate too high/i.test(text)) {
    return `报价费率不能超过买方设置的最高费率 ${(maxPremiumRateBp / 100).toFixed(2)}%。请调低后再提交。`;
  }
  if (/marginRateBelowMinimum|margin rate below minimum/i.test(text)) {
    return `保证金率不能低于买方设置的最低保证金率 ${(minMarginRateBp / 100).toFixed(2)}%。请调高后再提交。`;
  }
  if (/NotSeatSeller|seat seller/i.test(text)) return '该 RFQ 仅允许已激活席位的卖方报价。请先激活席位后再提交。';
  if (/NotDesignatedSeller|designated seller/i.test(text)) return '该 RFQ 仅允许指定卖方地址报价。当前钱包不是指定地址。';
  if (/user rejected|ACTION_REJECTED|4001/i.test(text)) return '钱包已取消交易确认。';
  return '报价提交失败，请检查费率、保证金率和钱包授权后重试。';
};

export function SellerHall() {
  const { account, connect } = useWalletContext();
  const { getAllActiveRFQs, submitQuote, isConnected } = useOptions();
  const { isSeatActive } = useSeatManager();
  const navigate = useNavigate();

  const [marketFilter, setMarketFilter] = useState('ALL');
  const [directionFilter, setDirectionFilter] = useState('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [rfqs, setRfqs] = useState<RFQOrder[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedRFQ, setSelectedRFQ] = useState<RFQOrder | null>(null);
  const [detailRFQ, setDetailRFQ] = useState<RFQOrder | null>(null);
  const [quoteForm, setQuoteForm] = useState({
    premiumRate: '6.5',
    marginRate: '15',
    liquidationRule: 0,
    consecutiveDays: 3,
    dailyLimitPercent: 10,
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [seatActive, setSeatActive] = useState(false);
  const minAllowedMarginRateBp = selectedRFQ ? Math.max(Number(selectedRFQ.minMarginRate || 0), 1000) : 1000;
  const minAllowedMarginRateText = (minAllowedMarginRateBp / 100).toFixed(2);

  const getSellerRequirementLabel = (rfq: RFQOrder) => {
    if (Number(rfq.sellerType || 0) === 1) return '仅席位卖方可报价';
    if (Number(rfq.sellerType || 0) === 2) return '仅指定地址可报价';
    return '开放卖方可报价';
  };

  const getQuoteBlockedReason = (rfq: RFQOrder) => {
    const sellerType = Number(rfq.sellerType || 0);
    if (sellerType === 1 && !seatActive) return '该 RFQ 仅允许已激活席位的卖方报价。';
    if (sellerType === 2) {
      const designatedSeller = String(rfq.designatedSeller || ZERO_ADDRESS).toLowerCase();
      if (!account || designatedSeller !== account.toLowerCase()) return '该 RFQ 仅允许指定卖方地址报价。';
    }
    return '';
  };

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const data = await getAllActiveRFQs();
        setRfqs(data);
      } catch (error) {
        console.error('Failed to load seller hall', error);
      } finally {
        setLoading(false);
      }
    };

    if (isConnected) fetchData();
    else setLoading(false);
  }, [getAllActiveRFQs, isConnected]);

  useEffect(() => {
    let cancelled = false;
    const loadSeatStatus = async () => {
      if (!isConnected || !account) {
        setSeatActive(false);
        return;
      }
      const active = await isSeatActive(account);
      if (!cancelled) setSeatActive(active);
    };
    loadSeatStatus();
    return () => {
      cancelled = true;
    };
  }, [account, isConnected, isSeatActive]);

  const filteredRFQs = useMemo(() => {
    const filtered = rfqs.filter((rfq) => {
      const direction = typeof rfq.direction === 'string' ? rfq.direction.toUpperCase() : Number(rfq.direction) === 0 ? 'CALL' : 'PUT';
      const search = searchQuery.trim().toLowerCase();

      if (marketFilter !== 'ALL') {
        const marketMatch = rfq.market.toUpperCase().includes(marketFilter) || rfq.country.toUpperCase().includes(marketFilter);
        if (!marketMatch) return false;
      }

      if (directionFilter !== 'ALL' && direction !== directionFilter) return false;

      if (getQuoteBlockedReason(rfq)) return false;

      if (!search) return true;
      return rfq.underlyingName.toLowerCase().includes(search) || rfq.underlyingCode.toLowerCase().includes(search);
    });

    return filtered.slice().sort((a, b) => {
      const aCreated = Number(a.createdAt || 0);
      const bCreated = Number(b.createdAt || 0);
      if (sortMode === 'oldest') return aCreated - bCreated || a.orderId - b.orderId;
      if (sortMode === 'notional_desc') return usdtToNumber(b.notionalUSDT) - usdtToNumber(a.notionalUSDT) || b.orderId - a.orderId;
      return bCreated - aCreated || b.orderId - a.orderId;
    });
  }, [account, directionFilter, marketFilter, rfqs, searchQuery, seatActive, sortMode]);

  useEffect(() => {
    setCurrentPage(1);
  }, [directionFilter, marketFilter, searchQuery, sortMode]);

  const totalPages = Math.max(1, Math.ceil(filteredRFQs.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRFQs = filteredRFQs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openQuoteModal = (rfq: RFQOrder) => {
    const blockedReason = getQuoteBlockedReason(rfq);
    if (blockedReason) {
      setSubmitError(blockedReason);
      return;
    }
    setSelectedRFQ(rfq);
    setSubmitError('');
    setQuoteForm({
      premiumRate: (rfq.maxPremiumRate / 100).toFixed(2),
      marginRate: '15',
      liquidationRule: 0,
      consecutiveDays: 3,
      dailyLimitPercent: 10,
    });
  };

  const handleSubmitQuote = async () => {
    if (!selectedRFQ) return;
    setSubmitting(true);
    setSubmitError('');

    try {
      const premiumRateValue = formatPercentInput(quoteForm.premiumRate);
      const marginRateValue = formatPercentInput(quoteForm.marginRate);
      const premiumRateBp = Math.round(Number(premiumRateValue) * 100);
      const marginRateBp = Math.round(Number(marginRateValue) * 100);
      const maxPremiumRate = Number(selectedRFQ.maxPremiumRate || 0);
      const minMarginRate = Math.max(Number(selectedRFQ.minMarginRate || 0), 1000);

      setQuoteForm((prev) => ({
        ...prev,
        premiumRate: premiumRateValue,
        marginRate: marginRateValue,
      }));

      if (!Number.isFinite(premiumRateBp) || premiumRateBp <= 0) {
        setSubmitError('请输入有效的期权费率。');
        return;
      }

      if (maxPremiumRate > 0 && premiumRateBp > maxPremiumRate) {
        setSubmitError(`报价费率不能超过买方设置的最高费率 ${(maxPremiumRate / 100).toFixed(2)}%。请调低后再提交。`);
        return;
      }

      if (!Number.isFinite(marginRateBp) || marginRateBp <= 0) {
        setSubmitError('请输入有效的保证金率。');
        return;
      }

      if (minMarginRate > 0 && marginRateBp < minMarginRate) {
        setQuoteForm((prev) => ({ ...prev, marginRate: (minMarginRate / 100).toFixed(2) }));
        setSubmitError(`保证金率不能低于买方设置的最低保证金率 ${(minMarginRate / 100).toFixed(2)}%。请调高后再提交。`);
        return;
      }

      await submitQuote({
        orderId: selectedRFQ.orderId,
        premiumRate: premiumRateBp,
        marginRate: marginRateBp,
        liquidationRule: quoteForm.liquidationRule,
        consecutiveDays: quoteForm.consecutiveDays,
        dailyLimitPercent: quoteForm.dailyLimitPercent,
        notionalUSDT: selectedRFQ.notionalUSDT,
      });

      setSelectedRFQ(null);
      const nextOrders = await getAllActiveRFQs();
      setRfqs(nextOrders);
    } catch (error: any) {
      setSubmitError(getSubmitQuoteErrorMessage(error, Math.max(Number(selectedRFQ.minMarginRate || 0), 1000), Number(selectedRFQ.maxPremiumRate || 0)));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pb-10">
      <PageHeader
        title="卖方大厅"
        description="扫描网络中的买方 RFQ，为标的提供流动性，并按照自己的费率与保证金偏好进行报价。"
        action={<ActionButton onClick={() => navigate('/create-seller-order')}>创建卖方单</ActionButton>}
      />

      <SectionCard className="mt-6">
        <div className="flex flex-col gap-4">
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="搜索标的名称或代码"
              className="nst-input pl-11"
            />
            <svg className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <PillTab
              className="max-w-full overflow-x-auto hide-scrollbar"
              options={[
                { label: '全部市场', value: 'ALL' },
                { label: '美股', value: 'US' },
                { label: '加密资产', value: 'CRYPTO' },
              ]}
              activeValue={marketFilter}
              onChange={setMarketFilter}
            />

            <PillTab
              className="max-w-full overflow-x-auto hide-scrollbar"
              options={[
                { label: '全部方向', value: 'ALL' },
                { label: '看涨 Call', value: 'CALL' },
                { label: '看跌 Put', value: 'PUT' },
              ]}
              activeValue={directionFilter}
              onChange={setDirectionFilter}
            />
          </div>

          <div className="flex justify-end">
            <PillTab
              className="max-w-full overflow-x-auto hide-scrollbar"
              options={[
                { label: '最新发布', value: 'newest' },
                { label: '最早发布', value: 'oldest' },
                { label: '名义本金高', value: 'notional_desc' },
              ]}
              activeValue={sortMode}
              onChange={(value) => setSortMode(value as SortMode)}
            />
          </div>
        </div>
      </SectionCard>

      <div className="mt-6">
        {!isConnected ? (
          <EmptyState
            title="请先连接钱包"
            message="连接钱包后即可扫描买方 RFQ，并作为卖方在网络中提交报价。"
            action={<ActionButton onClick={() => connect()}>连接钱包</ActionButton>}
          />
        ) : loading ? (
          <LoadingState text="正在同步买方需求..." />
        ) : filteredRFQs.length === 0 ? (
          <EmptyState title="暂无待响应 RFQ" message="当前筛选条件下没有可承接的买方询价，请稍后刷新再试。" />
        ) : (
          <div className="space-y-4">
            {paginatedRFQs.map((rfq) => (
              <OrderCard
                key={rfq.orderId}
                order={{
                  orderId: rfq.orderId,
                  underlyingName: rfq.underlyingName,
                  underlyingCode: rfq.underlyingCode,
                  market: rfq.market,
                  direction: rfq.direction,
                  notionalUSDT: usdtToNumber(rfq.notionalUSDT),
                  premiumRate: rfq.maxPremiumRate,
                  expiryTimestamp: rfq.expiryTimestamp,
                  status: rfq.status,
                  sellerType: getSellerRequirementLabel(rfq),
                  refPrice: rfq.refPrice,
                  createdAt: rfq.createdAt,
                }}
                actionLabel="立即报价"
                onOpenDetail={() => setDetailRFQ(rfq)}
                onAction={() => openQuoteModal(rfq)}
              />
            ))}

            {filteredRFQs.length > PAGE_SIZE ? (
              <SectionCard className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-muted-foreground">
                  共 {filteredRFQs.length} 条，每页 {PAGE_SIZE} 条，第 {safePage} / {totalPages} 页
                </div>
                <div className="flex items-center gap-2">
                  <ActionButton
                    size="sm"
                    variant="ghost"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                  >
                    上一页
                  </ActionButton>
                  <ActionButton
                    size="sm"
                    variant="ghost"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                  >
                    下一页
                  </ActionButton>
                </div>
              </SectionCard>
            ) : null}
          </div>
        )}
      </div>

      <OrderDetailModal
        open={detailRFQ !== null}
        order={
          detailRFQ
            ? {
                ...detailRFQ,
                notionalUSDT: usdtToNumber(detailRFQ.notionalUSDT),
                premiumRate: detailRFQ.maxPremiumRate,
                sellerType: getSellerRequirementLabel(detailRFQ),
              }
            : null
        }
        title="买方 RFQ 详情"
        onClose={() => setDetailRFQ(null)}
        actions={
          detailRFQ ? (
            <ActionButton
              onClick={() => {
                const rfq = detailRFQ;
                setDetailRFQ(null);
                openQuoteModal(rfq);
              }}
            >
              立即报价
            </ActionButton>
          ) : null
        }
      />

      {selectedRFQ && (
        <div className="fixed inset-0 z-[70] bg-background/80 backdrop-blur-sm" onClick={() => setSelectedRFQ(null)}>
          <div className="mx-auto flex min-h-full max-w-3xl items-end justify-center p-4 sm:items-center" onClick={(event) => event.stopPropagation()}>
            <SectionCard className="max-h-[88vh] w-full overflow-y-auto custom-scrollbar">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-lg font-semibold text-foreground">提交卖方报价</div>
                  <div className="mt-1 text-sm text-muted-foreground">
                    {selectedRFQ.underlyingName} · #{selectedRFQ.orderId}
                  </div>
                </div>
                <button type="button" onClick={() => setSelectedRFQ(null)} className="rounded-full border border-border bg-secondary/35 p-2 text-muted-foreground">
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard label="名义本金" value={`$${usdtToNumber(selectedRFQ.notionalUSDT).toLocaleString()}`} icon={<Icon path="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7H14.5a3.5 3.5 0 0 1 0 7H6" />} />
                <StatCard label="参考价格" value={`$${selectedRFQ.refPrice}`} icon={<Icon path="M4 12h16M12 4v16" className="h-6 w-6 text-sky-400" />} />
                <StatCard label="方向" value={selectedRFQ.direction === 'Call' ? '看涨' : '看跌'} icon={<Icon path="M7 7h10M5 12h14M8 17h8" className="h-6 w-6 text-violet-400" />} />
                <StatCard label="费率上限" value={`${(selectedRFQ.maxPremiumRate / 100).toFixed(2)}%`} icon={<Icon path="M12 17.5 5.8 21l1.6-6.9L2 9.3l7.1-.6L12 2l2.9 6.7 7.1.6-5.4 4.8 1.6 6.9z" className="h-6 w-6 text-cyan-400" />} />
              </div>

              <div className="mt-5 space-y-4">
                <FormField label="期权费率 (%)">
                  <input
                    type="text"
                    inputMode="decimal"
                    className="nst-input"
                    value={quoteForm.premiumRate}
                    onChange={(event) => {
                      const nextValue = sanitizePercentInput(event.target.value, 2);
                      setQuoteForm((prev) => ({ ...prev, premiumRate: nextValue }));
                    }}
                    onBlur={() => setQuoteForm((prev) => ({ ...prev, premiumRate: formatPercentInput(prev.premiumRate) }))}
                  />
                </FormField>

                <FormField label="保证金率 (%)">
                  <input
                    type="text"
                    inputMode="decimal"
                    className="nst-input"
                    value={quoteForm.marginRate}
                    onChange={(event) => {
                      const nextValue = sanitizePercentInput(event.target.value, 2);
                      setQuoteForm((prev) => ({ ...prev, marginRate: nextValue }));
                    }}
                    onBlur={() => {
                      setQuoteForm((prev) => ({
                        ...prev,
                        marginRate: clampPercentInput(prev.marginRate, minAllowedMarginRateBp),
                      }));
                    }}
                  />
                  <div className="mt-2 text-xs text-muted-foreground">
                    范围：{minAllowedMarginRateText}% - 100.00%。低于最低保证金率时不会提交到钱包。
                  </div>
                </FormField>

                <FormField label="强平规则">
                  <PillTab
                    options={[
                      { label: '无自动强平', value: '0' },
                      { label: '连续天数', value: '1' },
                      { label: '波动阈值', value: '2' },
                    ]}
                    activeValue={String(quoteForm.liquidationRule)}
                    onChange={(value) => setQuoteForm((prev) => ({ ...prev, liquidationRule: Number(value) }))}
                  />
                </FormField>

                {quoteForm.liquidationRule === 1 ? (
                  <FormField label="连续触发天数">
                    <PillTab
                      options={[2, 3, 4, 5].map((day) => ({ label: `${day} 天`, value: String(day) }))}
                      activeValue={String(quoteForm.consecutiveDays)}
                      onChange={(value) => setQuoteForm((prev) => ({ ...prev, consecutiveDays: Number(value) }))}
                    />
                  </FormField>
                ) : null}

                {quoteForm.liquidationRule === 2 ? (
                  <FormField label="单日波动阈值">
                    <PillTab
                      options={[5, 10, 15, 20].map((day) => ({ label: `${day}%`, value: String(day) }))}
                      activeValue={String(quoteForm.dailyLimitPercent)}
                      onChange={(value) => setQuoteForm((prev) => ({ ...prev, dailyLimitPercent: Number(value) }))}
                    />
                  </FormField>
                ) : null}

                <SectionCard className="bg-secondary/20" title="报价摘要">
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <div className="text-xs text-muted-foreground">锁定保证金额</div>
                      <div className="mt-1 font-medium text-foreground">
                        ${(usdtToNumber(selectedRFQ.notionalUSDT) * Number(quoteForm.marginRate || 0) / 100).toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">目标期权费</div>
                      <div className="mt-1 font-medium text-foreground">
                        ${(usdtToNumber(selectedRFQ.notionalUSDT) * Number(quoteForm.premiumRate || 0) / 100).toLocaleString()}
                      </div>
                    </div>
                  </div>
                </SectionCard>
              </div>

              {submitError ? <div className="mt-4 text-sm text-destructive">{submitError}</div> : null}

              <div className="mt-5 flex justify-end gap-3">
                <ActionButton variant="ghost" onClick={() => setSelectedRFQ(null)}>
                  取消
                </ActionButton>
                <ActionButton onClick={handleSubmitQuote} disabled={submitting}>
                  {submitting ? '提交中...' : '确认报价'}
                </ActionButton>
              </div>
            </SectionCard>
          </div>
        </div>
      )}
    </div>
  );
}

export default SellerHall;
