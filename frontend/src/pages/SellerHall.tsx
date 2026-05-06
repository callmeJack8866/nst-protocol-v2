import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { usdtToNumber } from '../utils/transformers';
import { useOptions } from '../hooks';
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

const Icon = ({ path, className = 'h-6 w-6 text-primary' }: { path: string; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);

export function SellerHall() {
  const { connect } = useWalletContext();
  const { getAllActiveRFQs, submitQuote, isConnected } = useOptions();
  const navigate = useNavigate();

  const [marketFilter, setMarketFilter] = useState('ALL');
  const [directionFilter, setDirectionFilter] = useState('ALL');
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

  const filteredRFQs = useMemo(() => {
    return rfqs.filter((rfq) => {
      const direction = typeof rfq.direction === 'string' ? rfq.direction.toUpperCase() : Number(rfq.direction) === 0 ? 'CALL' : 'PUT';
      const search = searchQuery.trim().toLowerCase();

      if (marketFilter !== 'ALL') {
        const marketMatch = rfq.market.toUpperCase().includes(marketFilter) || rfq.country.toUpperCase().includes(marketFilter);
        if (!marketMatch) return false;
      }

      if (directionFilter !== 'ALL' && direction !== directionFilter) return false;

      if (!search) return true;
      return rfq.underlyingName.toLowerCase().includes(search) || rfq.underlyingCode.toLowerCase().includes(search);
    });
  }, [directionFilter, marketFilter, rfqs, searchQuery]);

  const openQuoteModal = (rfq: RFQOrder) => {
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
      await submitQuote({
        orderId: selectedRFQ.orderId,
        premiumRate: Math.floor(parseFloat(quoteForm.premiumRate) * 100),
        marginRate: Math.floor(parseFloat(quoteForm.marginRate) * 100),
        liquidationRule: quoteForm.liquidationRule,
        consecutiveDays: quoteForm.consecutiveDays,
        dailyLimitPercent: quoteForm.dailyLimitPercent,
        notionalUSDT: selectedRFQ.notionalUSDT,
      });

      setSelectedRFQ(null);
      const nextOrders = await getAllActiveRFQs();
      setRfqs(nextOrders);
    } catch (error: any) {
      setSubmitError(error?.message || '报价提交失败，请检查参数和钱包授权。');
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
            {filteredRFQs.map((rfq) => (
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
                  sellerType: '待卖方报价',
                  refPrice: rfq.refPrice,
                  createdAt: rfq.createdAt,
                }}
                actionLabel="立即报价"
                onOpenDetail={() => setDetailRFQ(rfq)}
                onAction={() => openQuoteModal(rfq)}
              />
            ))}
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
                sellerType: detailRFQ.sellerType ?? '待卖方报价',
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
                    className="nst-input"
                    value={quoteForm.premiumRate}
                    onChange={(event) => setQuoteForm((prev) => ({ ...prev, premiumRate: event.target.value }))}
                  />
                </FormField>

                <FormField label="保证金率 (%)">
                  <input
                    className="nst-input"
                    value={quoteForm.marginRate}
                    onChange={(event) => setQuoteForm((prev) => ({ ...prev, marginRate: event.target.value }))}
                  />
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
