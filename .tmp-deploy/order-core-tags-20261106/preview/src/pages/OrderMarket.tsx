import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatUnits } from 'ethers';

import { useOptions } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { ActionButton, EmptyState, LoadingState, PageHeader, SectionCard, StatCard, StatusBadge } from '../components/UI';
import { getMarketListingExpiresAt, isMarketListingExpired, MAX_QUOTES_PER_BUYER_RFQ } from '../utils/marketLifecycle';

type LiveOrder = {
  orderId: number;
  underlyingName: string;
  underlyingCode: string;
  market: string;
  country?: string;
  refPrice?: string;
  direction: string;
  notionalUSDT: bigint;
  maxPremiumRate?: number;
  minMarginRate?: number;
  premiumRate?: number;
  contractStructure?: number;
  expiryTimestamp?: number;
  createdAt?: number;
  buyer?: string;
  status?: string;
  flowType: 'RFQ' | 'SELLER';
};

type QuoteSummary = {
  count: number;
  bestPremiumRate?: number;
  bestPremiumAmount?: bigint;
};

const MAX_QUOTES_PER_RFQ = MAX_QUOTES_PER_BUYER_RFQ;

const Icon = ({ path, className = 'h-6 w-6 text-primary' }: { path: string; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);

export default function OrderMarket() {
  const { getAllActiveRFQs, getAllActiveSellerOrders, getQuotesForOrder } = useOptions();
  const { account } = useWalletContext();
  const navigate = useNavigate();
  const [rfqs, setRfqs] = useState<any[]>([]);
  const [sellerOrders, setSellerOrders] = useState<any[]>([]);
  const [quoteSummaries, setQuoteSummaries] = useState<Record<number, QuoteSummary>>({});
  const [loading, setLoading] = useState(true);
  const [nowTimestamp, setNowTimestamp] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = window.setInterval(() => setNowTimestamp(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;

    const fetchData = async () => {
      setLoading(true);
      try {
        const [buyerOrders, sellOrders] = await Promise.all([getAllActiveRFQs(), getAllActiveSellerOrders()]);
        const nextRfqs = buyerOrders || [];
        const summaries = await Promise.all(
          nextRfqs.map(async (order: any) => {
            const quotes = await getQuotesForOrder(Number(order.orderId));
            const activeQuotes = quotes.filter((quote: any) => Number(quote.status) === 0);
            const bestQuote = activeQuotes
              .slice()
              .sort((a: any, b: any) => Number(a.premiumRate || 0) - Number(b.premiumRate || 0))[0];
            return [
              Number(order.orderId),
              {
                count: activeQuotes.length,
                bestPremiumRate: bestQuote ? Number(bestQuote.premiumRate) : undefined,
                bestPremiumAmount: bestQuote?.premiumAmount,
              },
            ] as const;
          }),
        );
        const nextQuoteSummaries = Object.fromEntries(summaries);
        if (!active) return;
        setRfqs(nextRfqs.filter((order: any) => !isMarketListingExpired(order)));
        setSellerOrders((sellOrders || []).filter((order: any) => !isMarketListingExpired(order)));
        setQuoteSummaries(nextQuoteSummaries);
      } catch (error) {
        console.error('Failed to load market overview', error);
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchData();
    const timer = setInterval(fetchData, 15000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [getAllActiveRFQs, getAllActiveSellerOrders, getQuotesForOrder]);

  const combinedOrders = useMemo<LiveOrder[]>(() => {
    const buyerSide = rfqs.map((item) => ({ ...item, flowType: 'RFQ' as const }));
    const sellerSide = sellerOrders.map((item) => ({ ...item, flowType: 'SELLER' as const }));
    return [...buyerSide, ...sellerSide].sort((a, b) => Number(b.orderId) - Number(a.orderId));
  }, [rfqs, sellerOrders]);

  const totalNotional = useMemo(() => {
    return combinedOrders.reduce((sum, item) => sum + Number(formatUnits(item.notionalUSDT || 0n, 18)), 0);
  }, [combinedOrders]);

  const formatAmount = (value?: bigint) => {
    if (!value) return '$0';
    return `$${Math.round(Number(formatUnits(value, 18))).toLocaleString()}`;
  };

  const formatRate = (rate?: number) => {
    if (!rate) return '--';
    return `${(rate / 100).toFixed(2)}%`;
  };

  const structureName = (value?: number) => {
    if (Number(value) === 1) return '差价结构';
    if (Number(value) === 2) return '共赢结构';
    return '期权结构';
  };

  const formatDate = (timestamp?: number) => {
    if (!timestamp) return '--';
    return new Date(timestamp * 1000).toLocaleDateString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' });
  };

  const formatPeriod = (item: LiveOrder) => {
    const createdAt = Number(item.createdAt || 0);
    const expiryTimestamp = Number(item.expiryTimestamp || 0);
    if (!createdAt || !expiryTimestamp || expiryTimestamp <= createdAt) return '--';
    return `${Math.ceil((expiryTimestamp - createdAt) / 86400)} 天`;
  };

  const formatRemaining = (timestamp?: number) => {
    const remaining = Math.max(0, Number(timestamp || 0) - nowTimestamp);
    if (!timestamp || remaining <= 0) return '已到期';
    const displayRemaining = Math.min(remaining, 3600);
    const minutes = Math.floor(displayRemaining / 60);
    const seconds = displayRemaining % 60;
    return `${String(minutes).padStart(2, '0')}分${String(seconds).padStart(2, '0')}秒`;
  };

  const formatQuoteSummary = (summary?: QuoteSummary) => {
    if (!summary?.count) return '暂无报价';
    return `${formatRate(summary.bestPremiumRate)} / ${formatAmount(summary.bestPremiumAmount)}`;
  };

  const formatDirection = (direction: string) => {
    return direction === 'Call' ? '看涨 Call' : direction === 'Put' ? '看跌 Put' : direction;
  };

  return (
    <div className="pb-10">
      <PageHeader
        title="期权市场"
        description="浏览 NST 网络中的买方询价与卖方挂单，在移动端快速进入买方建仓或做市流动性流程。"
        action={<StatusBadge status="ACTIVE" customLabel="市场在线" />}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="买方询价单"
          value={rfqs.length}
          description="活跃买方询价"
          floatDelay="0s"
          icon={<Icon path="M4 7h16M4 12h16M4 17h16" />}
        />
        <StatCard
          label="卖方挂单"
          value={sellerOrders.length}
          description="流动性挂单供给"
          floatDelay="0.8s"
          icon={<Icon path="M6 7h12v10H6zM9 7V5h6v2" className="h-6 w-6 text-violet-400" />}
        />
        <StatCard
          label="名义本金"
          value={`$${Math.round(totalNotional).toLocaleString()}`}
          description="链上名义资产规模"
          floatDelay="1.6s"
          icon={<Icon path="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7H14.5a3.5 3.5 0 0 1 0 7H6" />}
        />
        <StatCard
          label="活跃节点"
          value="24"
          description="BSC Feed Engine在线"
          floatDelay="2.4s"
          icon={<Icon path="M12 3 4 7v10l8 4 8-4V7l-8-4Z" className="h-6 w-6 text-sky-400" />}
        />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-secondary/50 text-primary">
                <Icon path="M12 5v14M5 12h14" className="h-5 w-5 text-primary" />
              </div>
              <h2 className="text-xl font-bold leading-tight text-foreground sm:text-2xl">买方大厅</h2>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">发布 RFQ 询价单，设置标的、方向与风控参数，并从做市商返回的报价中选择成交。</p>
            </div>
            <StatusBadge status="ACTIVE" customLabel="买方挂单" />
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <ActionButton onClick={() => navigate('/create-rfq')} className="w-full sm:w-auto">
              创建询价单
            </ActionButton>
            <ActionButton variant="ghost" onClick={() => navigate('/buyer-hall')} className="w-full sm:w-auto">
              进入买方大厅
            </ActionButton>
          </div>
        </SectionCard>

        <SectionCard>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-secondary/50 text-primary">
                <Icon path="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3Z" className="h-5 w-5 text-primary" />
              </div>
              <h2 className="text-xl font-bold leading-tight text-foreground sm:text-2xl">卖方大厅</h2>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">存入保证金并发布卖方挂单，为市场提供期权流动性，或直接响应买方 RFQ 报价。</p>
            </div>
            <StatusBadge status="ACTIVE" customLabel="做市供给" />
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <ActionButton onClick={() => navigate('/create-seller-order')} className="w-full sm:w-auto">
              创建卖方单
            </ActionButton>
            <ActionButton variant="ghost" onClick={() => navigate('/seller-hall')} className="w-full sm:w-auto">
              进入卖方大厅
            </ActionButton>
          </div>
        </SectionCard>
      </div>

      <div className="mt-8">
        <SectionCard title="实时交易流">
          {loading ? (
            <LoadingState text="正在同步市场订单..." />
          ) : combinedOrders.length === 0 ? (
            <EmptyState title="暂无活跃订单" message="当前市场中还没有进行中的买方询价或卖方挂单。" />
          ) : (
            <div className="space-y-3">
              {combinedOrders.map((item) => {
                const isBuyerFlow = item.flowType === 'RFQ';
                const quoteSummary = isBuyerFlow ? quoteSummaries[item.orderId] : undefined;
                const quoteCapacityFull = isBuyerFlow && Number(quoteSummary?.count || 0) >= MAX_QUOTES_PER_RFQ;
                const isOwnBuyerRfq = isBuyerFlow && !!account && item.buyer?.toLowerCase() === account.toLowerCase();
                const actionLabel = isBuyerFlow
                  ? isOwnBuyerRfq
                    ? quoteSummary?.count
                      ? '选择成交'
                      : '查看报价'
                    : quoteCapacityFull ? '查看详情' : '提交报价'
                  : '查看订单';
                const actionPath = isBuyerFlow && !isOwnBuyerRfq && !quoteCapacityFull ? `/quote/${item.orderId}` : `/order/${item.orderId}`;
                return (
                  <div key={`${item.flowType}-${item.orderId}`} className="rounded-lg border border-border/80 bg-secondary/30 p-4 transition-colors hover:bg-secondary/40">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`inline-flex h-2.5 w-2.5 rounded-full ${isBuyerFlow ? 'bg-sky-400' : 'bg-primary'}`} />
                          <span className="text-xs font-medium text-muted-foreground">#{item.orderId}</span>
                          <StatusBadge status="ACTIVE" customLabel={isBuyerFlow ? 'RFQ' : 'SELLER'} />
                        </div>
                        <div className="mt-3 text-sm font-semibold text-foreground sm:text-base">{item.underlyingName}</div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {item.underlyingCode} / {item.market}
                        </div>
                      </div>

                      <ActionButton size="sm" variant="ghost" onClick={() => navigate(actionPath)}>
                        {actionLabel}
                      </ActionButton>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(120px,1fr))]">
                      <div>
                        <div className="text-xs text-muted-foreground">方向</div>
                        <div className="mt-1 text-sm font-medium text-foreground">{formatDirection(item.direction)}</div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">名义本金</div>
                        <div className="mt-1 text-sm font-medium text-foreground">{formatAmount(item.notionalUSDT)}</div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">{isBuyerFlow ? '最高费率' : '挂牌费率'}</div>
                        <div className="mt-1 text-sm font-medium text-foreground">{formatRate(isBuyerFlow ? item.maxPremiumRate : item.premiumRate)}</div>
                      </div>
                      {isBuyerFlow ? (
                        <>
                          <div>
                            <div className="text-xs text-muted-foreground">合约结构</div>
                            <div className="mt-1 text-sm font-medium text-foreground">{structureName(item.contractStructure)}</div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground">周期</div>
                            <div className="mt-1 text-sm font-medium text-foreground">{formatPeriod(item)}</div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground">到期日期</div>
                            <div className="mt-1 text-sm font-medium text-foreground">{formatDate(item.expiryTimestamp)}</div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground">剩余时间</div>
                            <div className="mt-1 text-sm font-medium text-primary">{formatRemaining(getMarketListingExpiresAt(item))}</div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground">最低保证金率</div>
                            <div className="mt-1 text-sm font-medium text-foreground">{formatRate(item.minMarginRate)}</div>
                          </div>
                        </>
                      ) : null}
                      {isBuyerFlow ? (
                        <div>
                          <div className="text-xs text-muted-foreground">当前卖方报价</div>
                          <div className="mt-1 text-sm font-medium text-foreground">{formatQuoteSummary(quoteSummary)}</div>
                           {quoteSummary?.count ? <div className="mt-0.5 text-[11px] text-muted-foreground">{quoteSummary.count}/{MAX_QUOTES_PER_RFQ} 个有效报价{quoteCapacityFull ? '，已满只读' : ''}</div> : null}
                        </div>
                      ) : null}
                      <div>
                        <div className="text-xs text-muted-foreground">状态</div>
                        <div className="mt-1">
                          <StatusBadge status={item.status || 'ACTIVE'} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="pt-2 text-right">
                <Link to="/orders" className="inline-flex items-center gap-1 text-sm font-medium text-primary transition-opacity hover:opacity-85">
                  查看全部订单
                  <Icon path="M5 12h14M13 5l7 7-7 7" className="h-4 w-4 text-primary" />
                </Link>
              </div>
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
