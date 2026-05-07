import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { usdtToNumber } from '../utils/transformers';
import { useOptions } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { ActionButton, EmptyState, LoadingState, PageHeader, PillTab, SectionCard, StatCard, StatusBadge } from '../components/UI';
import { OrderCard } from '../components/OrderCard';
import OrderDetailModal from '../components/OrderDetailModal';
import { formatCountdownToTimestamp } from '../utils/countdown';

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

interface Quote {
  quoteId: number;
  orderId: number;
  seller: string;
  premiumRate: number;
  premiumAmount: bigint;
  marginRate: number;
  marginAmount: bigint;
  expiresAt: number;
  status: number;
}

const formatAddress = (address: string) => `${address.slice(0, 6)}...${address.slice(-4)}`;

const Icon = ({ path, className = 'h-6 w-6 text-primary' }: { path: string; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);

export function BuyerHall() {
  const { account, connect } = useWalletContext();
  const { getAllActiveRFQs, getQuotesForOrder, acceptQuote, isConnected } = useOptions();
  const navigate = useNavigate();

  const [marketFilter, setMarketFilter] = useState('ALL');
  const [directionFilter, setDirectionFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [rfqs, setRfqs] = useState<RFQOrder[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedRFQ, setSelectedRFQ] = useState<RFQOrder | null>(null);
  const [detailRFQ, setDetailRFQ] = useState<RFQOrder | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  const [acceptError, setAcceptError] = useState('');
  const [acceptingQuoteId, setAcceptingQuoteId] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const data = await getAllActiveRFQs();
        setRfqs(data);
      } catch (error) {
        console.error('Failed to load buyer hall', error);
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

  const openQuotes = async (rfq: RFQOrder) => {
    setSelectedRFQ(rfq);
    setAcceptError('');
    setLoadingQuotes(true);

    try {
      const nextQuotes = await getQuotesForOrder(rfq.orderId);
      setQuotes(nextQuotes.filter((item: Quote) => item.status === 0));
    } catch (error) {
      console.error('Failed to load quotes', error);
      setQuotes([]);
    } finally {
      setLoadingQuotes(false);
    }
  };

  const handleAcceptQuote = async (quote: Quote) => {
    if (!selectedRFQ) return;
    setAcceptingQuoteId(quote.quoteId);
    setAcceptError('');
    try {
      await acceptQuote(quote.quoteId, quote.premiumAmount, selectedRFQ.notionalUSDT);
      setSelectedRFQ(null);
      const nextOrders = await getAllActiveRFQs();
      setRfqs(nextOrders);
    } catch (error: any) {
      setAcceptError(error?.message || '接受报价失败，请检查钱包授权和余额。');
    } finally {
      setAcceptingQuoteId(null);
    }
  };

  return (
    <div className="pb-10">
      <PageHeader
        title="买方大厅"
        description="向网络发布期权 RFQ，筛选标的与方向，并从返回的卖方报价中选择成交。"
        action={<ActionButton onClick={() => navigate('/create-rfq')}>创建询价单</ActionButton>}
      />

      <SectionCard className="mt-6">
        <div className="flex flex-col gap-4">
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="搜索资产名称或代码"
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
            message="连接钱包后即可查看全网 RFQ，并在自己的询价单上查看卖方报价。"
            action={<ActionButton onClick={() => connect()}>连接钱包</ActionButton>}
          />
        ) : loading ? (
          <LoadingState text="正在同步买方询价..." />
        ) : filteredRFQs.length === 0 ? (
          <EmptyState title="暂无符合条件的 RFQ" message="当前筛选条件下没有可展示的买方询价单，请尝试放宽筛选。" />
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
                  sellerType: '开放接单',
                  refPrice: rfq.refPrice,
                  createdAt: rfq.createdAt,
                }}
                actionLabel={rfq.buyer.toLowerCase() === account?.toLowerCase() ? '查看报价' : '查看详情'}
                onOpenDetail={() => setDetailRFQ(rfq)}
                onAction={rfq.buyer.toLowerCase() === account?.toLowerCase() ? () => openQuotes(rfq) : () => setDetailRFQ(rfq)}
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
                sellerType: detailRFQ.sellerType ?? '开放接单',
              }
            : null
        }
        title="买方询价单详情"
        onClose={() => setDetailRFQ(null)}
        actions={
          detailRFQ && detailRFQ.buyer.toLowerCase() === account?.toLowerCase() ? (
            <ActionButton
              onClick={() => {
                const rfq = detailRFQ;
                setDetailRFQ(null);
                openQuotes(rfq);
              }}
            >
              查看卖方报价
            </ActionButton>
          ) : null
        }
      />

      {selectedRFQ && (
        <div className="fixed inset-0 z-[70] bg-background/80 backdrop-blur-sm" onClick={() => setSelectedRFQ(null)}>
          <div className="mx-auto flex min-h-full max-w-3xl items-end justify-center p-4 sm:items-center" onClick={(event) => event.stopPropagation()}>
            <SectionCard className="max-h-[88vh] w-full overflow-hidden">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-lg font-semibold text-foreground">卖方报价列表</div>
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
                <StatCard label="标的方向" value={selectedRFQ.direction === 'Call' ? '看涨' : '看跌'} icon={<Icon path="M7 7h10M5 12h14M8 17h8" />} />
                <StatCard label="名义本金" value={`$${usdtToNumber(selectedRFQ.notionalUSDT).toLocaleString()}`} icon={<Icon path="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7H14.5a3.5 3.5 0 0 1 0 7H6" className="h-6 w-6 text-sky-400" />} />
                <StatCard label="参考价格" value={`$${selectedRFQ.refPrice}`} icon={<Icon path="M4 12h16M12 4v16" className="h-6 w-6 text-violet-400" />} />
                <StatCard label="最高费率" value={`${(selectedRFQ.maxPremiumRate / 100).toFixed(2)}%`} icon={<Icon path="M12 17.5 5.8 21l1.6-6.9L2 9.3l7.1-.6L12 2l2.9 6.7 7.1.6-5.4 4.8 1.6 6.9z" className="h-6 w-6 text-cyan-400" />} />
              </div>

              <div className="mt-5 max-h-[52vh] space-y-3 overflow-y-auto custom-scrollbar pr-1">
                {loadingQuotes ? (
                  <LoadingState text="正在加载卖方报价..." />
                ) : quotes.length === 0 ? (
                  <EmptyState title="暂无可接受报价" message="当前还没有卖方返回有效报价，请稍后刷新再看。" />
                ) : (
                  quotes.map((quote) => {
                    const remaining = Math.max(quote.expiresAt - currentTime, 0);
                    const expiresIn = formatCountdownToTimestamp(quote.expiresAt, currentTime);
                    return (
                      <div key={quote.quoteId} className="rounded-xl border border-border bg-secondary/20 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-foreground">{formatAddress(quote.seller)}</div>
                            <div className="mt-1 text-xs text-muted-foreground">报价单 #{quote.quoteId}</div>
                          </div>
                          <StatusBadge status={remaining > 0 ? 'ACTIVE' : 'EXPIRED'} customLabel={remaining > 0 ? '有效报价' : '已过期'} />
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <div>
                            <div className="text-xs text-muted-foreground">期权费率</div>
                            <div className="mt-1 text-sm font-medium text-foreground">{(quote.premiumRate / 100).toFixed(2)}%</div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground">保证金率</div>
                            <div className="mt-1 text-sm font-medium text-foreground">{(quote.marginRate / 100).toFixed(2)}%</div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground">保证金额</div>
                            <div className="mt-1 text-sm font-medium text-foreground">${usdtToNumber(quote.marginAmount).toLocaleString()}</div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground">剩余时间</div>
                            <div className="mt-1 text-sm font-medium text-foreground">{expiresIn}</div>
                          </div>
                        </div>

                        <div className="mt-4 flex justify-end">
                          <ActionButton
                            size="sm"
                            disabled={remaining <= 0 || acceptingQuoteId === quote.quoteId}
                            onClick={() => handleAcceptQuote(quote)}
                          >
                            {acceptingQuoteId === quote.quoteId ? '确认中...' : '接受报价'}
                          </ActionButton>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {acceptError ? <div className="mt-4 text-sm text-destructive">{acceptError}</div> : null}
            </SectionCard>
          </div>
        </div>
      )}
    </div>
  );
}

export default BuyerHall;
