import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatUnits } from 'ethers';

import { ActionButton, EmptyState, PageHeader, SectionCard, StatusBadge } from '../components/UI';
import { useOptions, useWallet } from '../hooks';
import { ORDER_STATUS } from '../constants/orderStatus';
import { registerNstArbitrationCase } from '../services/feedEngineArbitration';
import { getSellerQuoteLifecycle } from '../../../shared/sellerQuoteLifecycle.mts';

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

function formatMoney(value: any) {
  const amount = typeof value === 'bigint' ? Number(formatUnits(value, 18)) : Number(value || 0);
  return `$${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function formatAddress(address?: string) {
  if (!address) return '--';
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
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

function formatRate(value: any) {
  const amount = Number(value || 0);
  if (!amount) return '--';
  return `${(amount / 100).toFixed(2)}%`;
}

function formatRatePerDay(value: any) {
  const amount = Number(value || 0);
  if (!amount) return '--';
  return `${(amount / 100).toFixed(2)}%/天`;
}

function formatHours(value: any) {
  const seconds = Number(value || 0);
  if (!seconds) return '--';
  return `${Math.round(seconds / 3600)} 小时`;
}

function getExerciseEnableAt(order: any) {
  const matchedAt = Number(order?.matchedAt || 0);
  const exerciseDelay = Number(order?.exerciseDelay || 0);
  if (!matchedAt) return 0;
  return matchedAt + exerciseDelay * 24 * 60 * 60;
}

function statusLabel(status: number) {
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

export function OrderDetail() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { isConnected, account } = useWallet();
  const {
    getOrder,
    getQuotesForOrder,
    acceptQuote,
    confirmTradeAfterInitialFeed,
    rejectTradeAfterInitialFeed,
    settleOrder,
    withdrawExcessMargin,
    earlyExercise,
    initiateArbitration,
    loading,
  } =
    useOptions();

  const [order, setOrder] = useState<any>(null);
  const [quotes, setQuotes] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [acceptingQuoteId, setAcceptingQuoteId] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(() => Math.floor(Date.now() / 1000));

  const load = async () => {
    if (!orderId) return;
    try {
      const [orderData, quoteData] = await Promise.all([getOrder(Number(orderId)), getQuotesForOrder(Number(orderId))]);
      setOrder(orderData);
      setQuotes(quoteData);
    } catch (err: any) {
      setError(err?.message || '读取订单详情失败');
    }
  };

  useEffect(() => {
    load();
  }, [orderId]);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const status = Number(order?.status || 0);
  const isBuyer = account?.toLowerCase() === order?.buyer?.toLowerCase();
  const ownQuote = useMemo(
    () => quotes.find((quote: any) => account && quote?.seller?.toLowerCase() === account.toLowerCase()),
    [account, quotes],
  );
  const acceptedQuote = useMemo(
    () => quotes.find((quote: any) => Number(quote?.status || 0) === 1),
    [quotes],
  );
  const isSelectedSeller = account?.toLowerCase() === order?.seller?.toLowerCase();
  const isSeller = Boolean(isSelectedSeller || ownQuote);
  const isPreTrade = status === ORDER_STATUS.WAITING_INITIAL_FEED || status === ORDER_STATUS.MATCHED;
  const lifecycleQuote = ownQuote || (isBuyer ? acceptedQuote : null);
  const effectiveQuoteStatus = lifecycleQuote
    ? Number(lifecycleQuote.status || 0)
    : isPreTrade && (isBuyer || isSelectedSeller)
      ? 1
      : 0;
  const sellerQuoteLifecycle = getSellerQuoteLifecycle({
    ...(order || {}),
    quoteStatus: effectiveQuoteStatus,
  });
  const initialAnchorPrice = order?.lastFeedPrice || order?.strikePrice || 0;
  const initialAnchorPriceReady = sellerQuoteLifecycle.initialPriceReady;
  const showPreTradeLifecycle = Boolean(isPreTrade || ownQuote);

  useEffect(() => {
    if (!isPreTrade) return;
    const timer = window.setInterval(() => {
      void load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isPreTrade, orderId]);

  const quoteRows = useMemo(
    () =>
      quotes.map((quote: any) => ({
        ...quote,
        premiumRate: Number(quote.premiumRate || 0) / 100,
        marginRate: Number(quote.marginRate || 0) / 100,
      })),
    [quotes],
  );
  const exerciseEnableAt = getExerciseEnableAt(order);
  const exerciseReady = Boolean(exerciseEnableAt && currentTime >= exerciseEnableAt);

  const handleAcceptQuote = async (quote: any) => {
    if (!order) return;
    setError('');
    setAcceptingQuoteId(Number(quote.quoteId));
    try {
      await acceptQuote(Number(quote.quoteId), quote.premiumAmount, order.notionalUSDT, order.buyerPremiumReserve, undefined, Number(order.orderId));
      setNotice('报价已接受，系统正在自动发起初始喂价。');
      await load();
    } catch (err: any) {
      setError(err?.reason || err?.shortMessage || err?.message || '选择报价失败');
    } finally {
      setAcceptingQuoteId(null);
    }
  };

  const handleConfirmTrade = async () => {
    if (!orderId || !initialAnchorPriceReady) return;
    setError('');
    try {
      await confirmTradeAfterInitialFeed(Number(orderId));
      setNotice('已确认锚定价格，订单正式成交并进入持仓。');
      await load();
    } catch (err: any) {
      setError(err?.reason || err?.shortMessage || err?.message || '确认成交失败');
    }
  };

  const handleRejectTrade = async () => {
    if (!orderId || !initialAnchorPriceReady) return;
    if (!window.confirm('确认拒绝本次成交？订单将立即结束，双方锁定保证金将原路退回。')) return;
    setError('');
    try {
      await rejectTradeAfterInitialFeed(Number(orderId));
      setNotice('已拒绝成交，订单已结束，双方锁定保证金已退回。');
      await load();
    } catch (err: any) {
      setError(err?.reason || err?.shortMessage || err?.message || '拒绝成交失败');
    }
  };

  const handleEarlyExercise = async () => {
    if (!orderId || !order) return;
    const enableAt = getExerciseEnableAt(order);
    if (!enableAt || currentTime < enableAt) {
      setError(`未到提前行权时间，${formatDate(enableAt)} 后才可行权。`);
      return;
    }
    setError('');
    try {
      await earlyExercise(Number(orderId));
      await load();
    } catch (err: any) {
      setError(err?.reason || err?.shortMessage || err?.message || '提前行权失败');
    }
  };

  const handleArbitration = async () => {
    if (!orderId || !order) return;
    setError('');
    setNotice('');
    try {
      if (status === ORDER_STATUS.ARBITRATION) {
        await registerNstArbitrationCase({ order });
        setNotice('FeedEngine 仲裁案件已登记。');
        await load();
        return;
      }
      const receipt = await initiateArbitration(Number(orderId));
      try {
        await registerNstArbitrationCase({
          order,
          txHash: receipt?.hash || '',
        });
        setNotice('仲裁申请已提交，FeedEngine 仲裁案件已登记。');
      } catch (registerError: any) {
        setNotice(
          registerError?.message
            ? `链上仲裁已成功，订单已进入仲裁中；但 FeedEngine 登记失败：${registerError.message}`
            : '链上仲裁已成功，订单已进入仲裁中；但 FeedEngine 登记失败',
        );
      }
      await load();
    } catch (err: any) {
      setError(err?.reason || err?.message || '仲裁申请失败');
    }
  };

  if (!isConnected) {
    return (
      <div className="mx-auto max-w-3xl">
        <SectionCard>
          <div className="space-y-4 text-center">
            <div className="text-lg font-semibold text-foreground">请先连接钱包</div>
            <div className="text-sm text-muted-foreground">连接钱包后即可查看订单详情并执行链上操作。</div>
          </div>
        </SectionCard>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-3xl">
        <SectionCard>
          <div className="py-10 text-center text-sm text-muted-foreground">正在加载订单详情...</div>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title={`订单详情 #${orderId}`}
        description="查看订单参数、报价记录、资金状态与当前可执行动作。"
        action={<StatusBadge status={statusLabel(status)} />}
      />

      {error ? <div className="rounded-2xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div> : null}
      {notice ? <div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">{notice}</div> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <SectionCard title="订单概览">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-border bg-secondary/20 p-4">
                <div className="text-xs text-muted-foreground">标的</div>
                <div className="mt-2 text-base font-semibold text-foreground">
                  {order.underlyingName} ({order.underlyingCode})
                </div>
              </div>
              <div className="rounded-xl border border-border bg-secondary/20 p-4">
                <div className="text-xs text-muted-foreground">方向</div>
                <div className="mt-2 text-base font-semibold text-foreground">{Number(order.direction) === 0 ? '看涨 Call' : '看跌 Put'}</div>
              </div>
              <div className="rounded-xl border border-border bg-secondary/20 p-4">
                <div className="text-xs text-muted-foreground">参考价格</div>
                <div className="mt-2 text-base font-semibold text-foreground">{formatReferencePrice(order.refPrice)}</div>
              </div>
              <div className="rounded-xl border border-border bg-secondary/20 p-4">
                <div className="text-xs text-muted-foreground">名义本金</div>
                <div className="mt-2 text-base font-semibold text-foreground">{formatMoney(order.notionalUSDT)}</div>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="链上参数">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-secondary/20 p-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">买方地址</span>
                  <span className="font-mono text-foreground">{formatAddress(order.buyer)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-muted-foreground">卖方地址</span>
                  <span className="font-mono text-foreground">{formatAddress(order.seller)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-muted-foreground">期权费</span>
                  <span className="font-medium text-foreground">{formatMoney(order.premiumAmount)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-muted-foreground">最高隔夜利息</span>
                  <span className="font-medium text-foreground">{formatRatePerDay(order.buyerMaxOvernightRateBp)}</span>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-secondary/20 p-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">当前保证金</span>
                  <span className="font-medium text-foreground">{formatMoney(order.currentMargin || order.marginAmount)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-muted-foreground">最新喂价</span>
                  <span className="font-medium text-foreground">{formatMoney(order.lastFeedPrice)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-muted-foreground">执行价格</span>
                  <span className="font-medium text-foreground">{formatMoney(order.strikePrice || order.refPrice)}</span>
                </div>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="履约责任与协商规则">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-border bg-secondary/20 p-4 text-sm">
                <div className="font-semibold text-foreground">买方资金责任</div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-muted-foreground">买方单次最低追加保证金率</span>
                  <span className="font-medium text-foreground">{formatRate(order.buyerAdditionalMarginRate)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-muted-foreground">买方追保时限</span>
                  <span className="font-medium text-foreground">{formatHours(order.buyerMarginCallDeadline)}</span>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-secondary/20 p-4 text-sm">
                <div className="font-semibold text-foreground">卖方履约要求</div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-muted-foreground">卖方单次最低追加保证金率</span>
                  <span className="font-medium text-foreground">{formatRate(order.sellerAdditionalMarginRate)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-muted-foreground">卖方追保触发线</span>
                  <span className="font-medium text-foreground">{formatRate(order.sellerMaintenanceMarginRate)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-muted-foreground">卖方强平触发线</span>
                  <span className="font-medium text-foreground">{formatRate(order.sellerLiquidationMarginRate)}</span>
                </div>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="报价记录">
            {quoteRows.length === 0 ? (
              <EmptyState title="暂无报价记录" message="当前订单还没有卖方报价，或报价列表尚未同步到前端。" />
            ) : (
              <div className="space-y-3">
                {quoteRows.map((quote) => (
                  <div key={Number(quote.quoteId)} className="rounded-xl border border-border bg-secondary/20 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-foreground">报价 #{Number(quote.quoteId)}</div>
                        <div className="mt-1 text-xs text-muted-foreground">{formatAddress(quote.seller)}</div>
                      </div>
                      <StatusBadge status={String(quote.status)} customLabel={`状态 ${Number(quote.status || 0)}`} />
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <div className="text-sm text-muted-foreground">
                        期权费率
                        <div className="mt-1 font-semibold text-foreground">{quote.premiumRate.toFixed(2)}%</div>
                      </div>
                      <div className="text-sm text-muted-foreground">
                        期权费
                        <div className="mt-1 font-semibold text-foreground">{formatMoney(quote.premiumAmount)}</div>
                      </div>
                      <div className="text-sm text-muted-foreground">
                        保证金率
                        <div className="mt-1 font-semibold text-foreground">{quote.marginRate.toFixed(2)}%</div>
                      </div>
                    </div>
                    {isBuyer && status === ORDER_STATUS.QUOTING && Number(quote.status || 0) === 0 ? (
                      <div className="mt-4">
                        <ActionButton onClick={() => handleAcceptQuote(quote)} disabled={loading || acceptingQuoteId === Number(quote.quoteId)}>
                          {acceptingQuoteId === Number(quote.quoteId) ? '确认中...' : '选择该报价成交'}
                        </ActionButton>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>

        <div className="space-y-6 lg:sticky lg:top-24 lg:self-start">
          <SectionCard title="快捷操作">
            <div className="grid grid-cols-1 gap-3">
              {showPreTradeLifecycle ? (
                <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4 text-sm">
                  <div className="font-semibold text-foreground">交易与初始喂价</div>
                  <div className="overflow-hidden rounded-lg border border-border/70 bg-background/45">
                    <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] items-center gap-3 border-b border-border/60 px-3 py-2.5">
                      <span className="text-muted-foreground">交易状态</span>
                      <span className="flex items-center justify-end gap-2 text-right font-semibold text-foreground">
                        {sellerQuoteLifecycle.tradeStatus}
                        <span className={`h-2 w-2 rounded-full ${sellerQuoteLifecycle.tradeStatus === '买方已选择成交' ? 'bg-emerald-400' : sellerQuoteLifecycle.tradeStatus === '待买方处理' ? 'bg-amber-400' : 'bg-rose-400'}`} />
                      </span>
                    </div>
                    <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] items-center gap-3 border-b border-border/60 px-3 py-2.5">
                      <span className="text-muted-foreground">喂价状态</span>
                      <span className="flex items-center justify-end gap-2 text-right font-semibold text-foreground">
                        {sellerQuoteLifecycle.feedStatus}
                        <span className={`h-2 w-2 rounded-full ${sellerQuoteLifecycle.feedStatus === '喂价已完成' ? 'bg-emerald-400' : sellerQuoteLifecycle.feedStatus === '等待喂价' ? 'bg-amber-400' : 'bg-muted-foreground'}`} />
                      </span>
                    </div>
                    <div className="grid min-h-11 grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] items-center gap-3 border-b border-border/60 px-3 py-2.5">
                      <span className="text-muted-foreground">初始成交价格</span>
                      <span className="min-h-5 text-right font-semibold text-emerald-300">
                        {initialAnchorPriceReady ? formatMoney(initialAnchorPrice) : '\u00A0'}
                      </span>
                    </div>
                    <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] items-center gap-3 border-b border-border/60 px-3 py-2.5">
                      <span className="text-muted-foreground">卖方报价开仓费率</span>
                      <span className="text-right font-semibold text-foreground">{formatRate(lifecycleQuote?.premiumRate ?? order?.premiumRate)}</span>
                    </div>
                    <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] items-center gap-3 px-3 py-2.5">
                      <span className="text-muted-foreground">卖方初始保证金率</span>
                      <span className="text-right font-semibold text-foreground">{formatRate(lifecycleQuote?.marginRate ?? order?.marginRate)}</span>
                    </div>
                  </div>
                  {isSeller ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <ActionButton onClick={handleConfirmTrade} disabled={loading || !initialAnchorPriceReady}>
                        接受这个价格成交
                      </ActionButton>
                      <ActionButton variant="ghost" onClick={handleRejectTrade} disabled={loading || !initialAnchorPriceReady}>
                        拒绝这个价格成交
                      </ActionButton>
                    </div>
                  ) : (
                    <div className="text-xs text-muted-foreground">
                      {initialAnchorPriceReady ? '初始价格已写入，等待卖方处理。' : '买方选择成交后，买卖双方共同等待 Feed 回传初始成交价格。'}
                    </div>
                  )}
                </div>
              ) : null}

              {!isBuyer && (status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING) ? (
                <ActionButton onClick={() => navigate(`/quote/${orderId}`)}>提交卖方报价</ActionButton>
              ) : null}

              {isBuyer && status === ORDER_STATUS.QUOTING && quoteRows.some((quote) => Number(quote.status || 0) === 0) ? (
                <div className="rounded-xl border border-primary/20 bg-primary/10 px-4 py-3 text-sm leading-6 text-primary">
                  请选择左侧报价记录中的某个卖方报价成交。
                </div>
              ) : null}

              {isBuyer && status === ORDER_STATUS.LIVE ? (
                <ActionButton onClick={handleEarlyExercise} disabled={loading || !exerciseReady}>
                  {exerciseReady ? '提前行权' : '未到提前行权日'}
                </ActionButton>
              ) : null}

              {status === ORDER_STATUS.PENDING_SETTLEMENT ? (
                <ActionButton onClick={() => settleOrder(Number(orderId)).then(load)} disabled={loading}>
                  执行结算
                </ActionButton>
              ) : null}

              {status === ORDER_STATUS.PENDING_SETTLEMENT ? (
                <ActionButton variant="ghost" onClick={handleArbitration} disabled={loading}>
                  发起仲裁
                </ActionButton>
              ) : null}

              {status === ORDER_STATUS.ARBITRATION ? (
                <ActionButton variant="ghost" onClick={handleArbitration} disabled={loading}>
                  重试 FeedEngine 登记
                </ActionButton>
              ) : null}

              {isSeller && status === ORDER_STATUS.LIVE ? (
                <ActionButton variant="ghost" onClick={() => withdrawExcessMargin(Number(orderId), '100').then(load)} disabled={loading}>
                  提取超额保证金
                </ActionButton>
              ) : null}

              <Link to="/orders">
                <ActionButton className="w-full" variant="ghost">
                  返回订单工作台
                </ActionButton>
              </Link>
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}

export default OrderDetail;
