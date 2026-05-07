import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatUnits } from 'ethers';

import { useFeedProtocol, useOptions, useVolumeBasedFeed } from '../hooks';
import { useToast } from '../components/Toast';
import { usePerspective } from '../context/PerspectiveContext';
import { useWalletContext } from '../context/WalletContext';
import { FEED_TIER, FEED_TYPE, ORDER_STATUS } from '../constants/orderStatus';
import { ActionButton, EmptyState, PillTab, SectionCard, StatCard, StatusBadge } from '../components/UI';
import OrderDetailModal from '../components/OrderDetailModal';
import { registerNstArbitrationCase } from '../services/feedEngineArbitration';
import { formatCountdownToTimestamp } from '../utils/countdown';

type StatusFilter = 'all' | 'rfq' | 'pending_feed' | 'live' | 'settlement' | 'history';

const statusFilterOptions: { label: string; value: StatusFilter }[] = [
  { label: '全部', value: 'all' },
  { label: '询价中', value: 'rfq' },
  { label: '待喂价', value: 'pending_feed' },
  { label: '持仓中', value: 'live' },
  { label: '待结算', value: 'settlement' },
  { label: '历史', value: 'history' },
];

const Icon = ({ path, className = 'h-6 w-6 text-primary' }: { path: string; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);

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

function normalizeOrderForDetail(order: any) {
  return Object.fromEntries(
    Object.entries(order).map(([key, value]) => {
      if (typeof value !== 'bigint') return [key, value];
      if (MONEY_FIELDS.has(key)) return [key, toNumber(value)];
      return [key, Number(value)];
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

function getStatusValue(order: any) {
  return typeof order.status === 'bigint' ? Number(order.status) : Number(order.status || 0);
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
  return Number(order.direction || 0) === 0 ? '看涨 Call' : '看跌 Put';
}

function getExerciseReady(order: any, nowTimestamp = Math.floor(Date.now() / 1000)) {
  const matchedAt = Number(order.matchedAt || 0);
  const exerciseDelay = Number(order.exerciseDelay || 0);
  if (!matchedAt) return false;
  const enableAt = matchedAt + exerciseDelay * 24 * 60 * 60;
  return nowTimestamp >= enableAt;
}

function getExerciseText(order: any, nowTimestamp = Math.floor(Date.now() / 1000)) {
  const matchedAt = Number(order.matchedAt || 0);
  const exerciseDelay = Number(order.exerciseDelay || 0);
  if (!matchedAt) return '--';
  const enableAt = matchedAt + exerciseDelay * 24 * 60 * 60;
  if (nowTimestamp >= enableAt) return '已满足 T+X 条件';
  return `T+${exerciseDelay}，剩余 ${formatCountdownToTimestamp(enableAt, nowTimestamp)}`;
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

function filterOrders(orders: any[], filter: StatusFilter) {
  return orders.filter((order) => {
    const status = getStatusValue(order);
    if (filter === 'all') return true;
    if (filter === 'rfq') return status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING;
    if (filter === 'pending_feed') return status === ORDER_STATUS.MATCHED || status === ORDER_STATUS.WAITING_INITIAL_FEED;
    if (filter === 'live') return status === ORDER_STATUS.LIVE || status === ORDER_STATUS.WAITING_FINAL_FEED;
    if (filter === 'settlement') return status === ORDER_STATUS.PENDING_SETTLEMENT || status === ORDER_STATUS.ARBITRATION;
    if (filter === 'history') return status === ORDER_STATUS.SETTLED || status === ORDER_STATUS.LIQUIDATED || status === ORDER_STATUS.CANCELLED;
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
            关闭
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function MyOrders() {
  const { isConnected, account } = useWalletContext();
  const { perspective, setPerspective } = usePerspective();
  const { showToast } = useToast();

  const {
    getBuyerOrders,
    getSellerOrders,
    getOrder,
    earlyExercise,
    settleOrder,
    initiateArbitration,
    addMargin,
    withdrawExcessMargin,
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

  const [marginModalOpen, setMarginModalOpen] = useState(false);
  const [marginAction, setMarginAction] = useState<'add' | 'withdraw'>('add');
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

      const sourceOrders = perspective === 'buyer' ? buyerOrders : sellerOrders;
      const activeOrderIds = sourceOrders.filter(shouldRefreshPnlSnapshot).map((order) => Number(order.orderId));
      if (activeOrderIds.length === 0) return;

      pnlRefreshInFlightRef.current = true;
      try {
        const updatedOrders = await Promise.all(activeOrderIds.map((orderId) => getOrder(orderId)));
        const updatedById = new Map(updatedOrders.map((order) => [Number(order.orderId), order]));

        if (perspective === 'buyer') {
          setBuyerOrders((prev) => prev.map((order) => updatedById.get(Number(order.orderId)) ?? order));
        } else {
          setSellerOrders((prev) => prev.map((order) => updatedById.get(Number(order.orderId)) ?? order));
        }
      } catch (err) {
        console.error('Failed to refresh order PnL snapshots:', err);
      } finally {
        pnlRefreshInFlightRef.current = false;
      }
    };

    const timer = setInterval(refreshPnlSnapshots, 1000);
    return () => clearInterval(timer);
  }, [account, buyerOrders, getOrder, isConnected, perspective, sellerOrders]);

  useEffect(() => {
    const load = async () => {
      if (!isConnected || !account) return;
      setLoading(true);
      try {
        const buyerIds = await getBuyerOrders();
        const sellerIds = await getSellerOrders();
        const [buyerData, sellerData] = await Promise.all([
          Promise.all(buyerIds.map((id: number) => getOrder(Number(id)))),
          Promise.all(sellerIds.map((id: number) => getOrder(Number(id)))),
        ]);
        setBuyerOrders(buyerData);
        setSellerOrders(sellerData);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [account, getBuyerOrders, getOrder, getSellerOrders, isConnected, refreshKey]);

  const sourceOrders = perspective === 'buyer' ? buyerOrders : sellerOrders;
  const orders = useMemo(
    () => filterOrders(sourceOrders, statusFilter).slice().sort((a, b) => Number(b.orderId) - Number(a.orderId)),
    [sourceOrders, statusFilter]
  );

  const detailOrder = useMemo(() => {
    if (detailOrderId === null) return null;
    const rawOrder = [...buyerOrders, ...sellerOrders].find((order) => Number(order.orderId) === detailOrderId);
    return rawOrder ? normalizeOrderForDetail(rawOrder) : null;
  }, [buyerOrders, detailOrderId, sellerOrders]);

  const summary = useMemo(() => {
    const totalNotional = sourceOrders.reduce((sum, order) => sum + toNumber(order.notionalUSDT), 0);
    const liveCount = sourceOrders.filter((order) => getStatusValue(order) === ORDER_STATUS.LIVE).length;
    const pendingCount = sourceOrders.filter((order) => {
      const status = getStatusValue(order);
      return status === ORDER_STATUS.MATCHED || status === ORDER_STATUS.WAITING_INITIAL_FEED;
    }).length;
    const pnl = sourceOrders.reduce((sum, order) => sum + calculatePnL(order, perspective).value, 0);

    return { totalNotional, liveCount, pendingCount, pnl };
  }, [sourceOrders, perspective]);

  const refreshOrders = () => setRefreshKey((prev) => prev + 1);

  const handleStandardFeed = async (orderId: number, feedType: number, successText: string) => {
    try {
      setWorkingOrderId(orderId);
      await requestFeed(orderId, feedType, FEED_TIER.TIER_5_3);
      showToast('success', successText);
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '喂价请求失败');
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
      showToast('error', err?.reason || err?.message || '提前行权失败');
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
      showToast('error', err?.reason || err?.message || '结算失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const handleCancelOrder = async (order: any, isSellerOrder: boolean) => {
    const orderId = Number(order.orderId);
    const confirmed = window.confirm(isSellerOrder ? '确认取消这个卖方挂单？取消后会退还当前保证金。' : '确认取消这个买方询价单？');
    if (!confirmed) return;

    try {
      setWorkingOrderId(orderId);
      if (isSellerOrder) {
        await cancelSellerOrder(orderId);
      } else {
        await cancelBuyerRFQ(orderId);
      }
      showToast('success', '订单已取消');
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '取消订单失败');
    } finally {
      setWorkingOrderId(null);
    }
  };

  const openMarginModal = (orderId: number, action: 'add' | 'withdraw') => {
    setMarginOrderId(orderId);
    setMarginAction(action);
    setMarginAmount('');
    setMarginModalOpen(true);
  };

  const handleMarginSubmit = async () => {
    if (!marginOrderId || !marginAmount || Number(marginAmount) <= 0) return;
    try {
      setWorkingOrderId(marginOrderId);
      if (marginAction === 'add') {
        await addMargin(marginOrderId, marginAmount);
        showToast('success', '保证金已追加');
      } else {
        await withdrawExcessMargin(marginOrderId, marginAmount);
        showToast('success', '超额保证金已提取');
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
    if (!vbfOrderId || !vbfSuggestedPrice || !vbfEvidence.trim()) return;
    try {
      setWorkingOrderId(vbfOrderId);
      await submitSuggestedPrice(vbfOrderId, vbfSuggestedPrice, vbfEvidence, vbfFeedType, vbfFeedType === FEED_TYPE.INITIAL);
      showToast('success', '建议价格已提交至跟量成交喂价流程');
      setVbfModalOpen(false);
      refreshOrders();
    } catch (err: any) {
      showToast('error', err?.reason || err?.message || '提交建议价格失败');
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
        title={perspective === 'buyer' ? '买方订单详情' : '卖方订单详情'}
        onClose={() => setDetailOrderId(null)}
      />

      <div className="sticky top-0 z-40 -mx-1 -mt-4 rounded-2xl border border-border/80 bg-background/95 px-3 py-3 shadow-[0_14px_32px_rgba(0,0,0,0.28)] backdrop-blur sm:px-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight text-foreground sm:text-3xl">
              {perspective === 'buyer' ? '买方视角' : '卖方视角'}
            </h1>
          </div>
          <PillTab
            options={[
              { label: '买方视角', value: 'buyer' },
              { label: '卖方视角', value: 'seller' },
            ]}
            activeValue={perspective}
            onChange={(value) => setPerspective(value as 'buyer' | 'seller')}
            className="shrink-0"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="订单总数" value={sourceOrders.length} icon={<Icon path="M4 5h16v14H4zM8 9h8M8 13h5" />} />
        <StatCard label="持仓中订单" value={summary.liveCount} highlight icon={<Icon path="M12 3 4 7v10l8 4 8-4V7l-8-4Z" className="h-6 w-6 text-sky-400" />} />
        <StatCard label="待喂价订单" value={summary.pendingCount} icon={<Icon path="M12 8v5l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" className="h-6 w-6 text-violet-400" />} />
        <StatCard
          label="当前名义本金"
          value={`$${summary.totalNotional.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
          trend={summary.pnl >= 0 ? `PnL +$${summary.pnl.toFixed(2)}` : `PnL -$${Math.abs(summary.pnl).toFixed(2)}`}
          highlight
          icon={<Icon path="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7H14.5a3.5 3.5 0 0 1 0 7H6" className="h-6 w-6 text-cyan-400" />}
        />
      </div>

      <SectionCard>
        <div className="mb-4 space-y-3 border-b border-border/70 pb-4">
          {perspective === 'seller' && sellerOrders.length === 0 ? (
            <div className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-200">
              当前钱包没有卖方订单。要验收“卖方追加保证金”，请切到卖方钱包，或先创建/接入一个卖方持仓订单。
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <PillTab
            options={statusFilterOptions}
            activeValue={statusFilter}
            onChange={(value) => setStatusFilter(value as StatusFilter)}
            className="w-full overflow-x-auto sm:w-auto"
          />
          <ActionButton variant="ghost" onClick={refreshOrders}>
            刷新订单
          </ActionButton>
        </div>
      </SectionCard>

      {loading ? (
        <SectionCard>
          <div className="py-10 text-center text-sm text-muted-foreground">正在同步链上订单...</div>
        </SectionCard>
      ) : orders.length === 0 ? (
        <EmptyState
          title="当前筛选下暂无订单"
          message="您可以先前往买方大厅或卖方大厅创建订单，返回这里统一处理后续生命周期。"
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
        <div className="space-y-4">
          {orders.map((order) => {
            const orderId = Number(order.orderId);
            const status = getStatusValue(order);
            const pnl = calculatePnL(order, perspective);
            const isSellerOrder = perspective === 'seller';
            const canCancelOrder = isSellerOrder
              ? status === ORDER_STATUS.RFQ_CREATED
              : status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING;
            const busy = workingOrderId === orderId || feedLoading || vbfLoading;

            return (
              <SectionCard
                key={orderId}
                className="overflow-hidden"
                title={
                  <div className="flex items-center gap-3">
                    <div>
                      <div className="text-sm font-semibold text-foreground">
                        {order.underlyingName} ({order.underlyingCode})
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">订单 #{orderId}</div>
                    </div>
                    <StatusBadge status={getStatusLabel(status)} />
                  </div>
                }
                action={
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
                    查看详情
                  </button>
                }
              >
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">方向</div>
                      <div className="mt-2 text-base font-semibold text-foreground">{getDirectionLabel(order)}</div>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">名义本金</div>
                      <div className="mt-2 text-base font-semibold text-foreground">{formatMoney(order.notionalUSDT)}</div>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">最新盈亏</div>
                      <div className={`mt-2 text-base font-semibold ${pnl.positive ? 'text-primary' : 'text-rose-400'}`}>
                        {pnl.positive ? '+' : '-'}${Math.abs(pnl.value).toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">开始日期</div>
                      <div className="mt-2 text-sm font-semibold text-foreground">{formatDate(order.createdAt)}</div>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs text-muted-foreground">到期时间</div>
                      <div className="mt-2 text-sm font-semibold text-foreground">{formatDate(order.expiryTimestamp)}</div>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-border bg-secondary/20 p-4 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">期初价格</span>
                        <span className="font-medium text-foreground">{formatMoney(order.strikePrice || order.refPrice)}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-muted-foreground">最新喂价</span>
                        <span className="font-medium text-foreground">{formatMoney(order.lastFeedPrice)}</span>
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
                        <span className="font-medium text-foreground">{formatCurrentMarginRatio(order)}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-muted-foreground">T+X 条件</span>
                        <span className="font-medium text-foreground">{getExerciseText(order, currentTime)}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-muted-foreground">喂价规则</span>
                        <span className="font-medium text-foreground">{Number(order.feedRule || 0) === 1 ? '跟量成交' : '标准喂价'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {canCancelOrder ? (
                      <ActionButton variant="ghost" onClick={() => handleCancelOrder(order, isSellerOrder)} disabled={busy}>
                        {busy ? '处理中...' : '取消订单'}
                      </ActionButton>
                    ) : null}

                    {!isSellerOrder && status === ORDER_STATUS.MATCHED ? (
                      <ActionButton onClick={() => handleInitialFeed(order)} disabled={busy}>
                        {busy ? '处理中...' : '发起初始喂价'}
                      </ActionButton>
                    ) : null}

                    {isSellerOrder && status === ORDER_STATUS.MATCHED ? (
                      <div className="col-span-full rounded-xl border border-border bg-secondary/20 px-4 py-3 text-sm text-muted-foreground">
                        ⏳ 等待买方发起初始喂价...
                      </div>
                    ) : null}

                    {status === ORDER_STATUS.LIVE ? (
                      <ActionButton variant="ghost" onClick={() => handleDynamicFeed(order)} disabled={busy}>
                        {busy ? '处理中...' : '发起动态喂价'}
                      </ActionButton>
                    ) : null}

                    {!isSellerOrder && status === ORDER_STATUS.LIVE ? (
                      <ActionButton onClick={() => handleExercise(order)} disabled={busy || !getExerciseReady(order, currentTime)}>
                        {getExerciseReady(order, currentTime) ? '提前行权' : '未满足 T+X'}
                      </ActionButton>
                    ) : null}

                    {isSellerOrder && (status === ORDER_STATUS.LIVE || status === ORDER_STATUS.WAITING_FINAL_FEED) ? (
                      <>
                        <ActionButton onClick={() => openMarginModal(orderId, 'add')} disabled={busy}>
                          追加保证金
                        </ActionButton>
                        <ActionButton variant="ghost" onClick={() => openMarginModal(orderId, 'withdraw')} disabled={busy}>
                          提取超额保证金
                        </ActionButton>
                      </>
                    ) : null}

                    {status === ORDER_STATUS.PENDING_SETTLEMENT ? (
                      <>
                        <ActionButton onClick={() => handleSettle(orderId)} disabled={busy}>
                          执行结算
                        </ActionButton>
                        <ActionButton variant="ghost" onClick={() => setArbitrationOrderId(orderId)} disabled={busy}>
                          发起仲裁
                        </ActionButton>
                      </>
                    ) : null}

                    {status === ORDER_STATUS.ARBITRATION ? (
                      <ActionButton variant="ghost" onClick={() => setArbitrationOrderId(orderId)} disabled={busy}>
                        重试 FeedEngine 登记
                      </ActionButton>
                    ) : null}
                  </div>
                </div>
              </SectionCard>
            );
          })}
        </div>
      )}

      <Modal open={marginModalOpen} title={marginAction === 'add' ? '追加保证金' : '提取超额保证金'} onClose={() => setMarginModalOpen(false)}>
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">
            {marginAction === 'add' ? '输入本次需要追加的保证金额度。' : '仅可提取超出初始保证金的余额。'}
          </div>
          <input className="nst-input" value={marginAmount} onChange={(e) => setMarginAmount(e.target.value)} placeholder="输入 USDT 金额" />
          <div className="grid grid-cols-2 gap-3">
            <ActionButton variant="ghost" onClick={() => setMarginModalOpen(false)}>
              取消
            </ActionButton>
            <ActionButton onClick={handleMarginSubmit} disabled={!marginAmount || Number(marginAmount) <= 0}>
              确认提交
            </ActionButton>
          </div>
        </div>
      </Modal>

      <Modal
        open={arbitrationOrderId !== null}
        title={
          [...buyerOrders, ...sellerOrders].some((item) => Number(item.orderId) === arbitrationOrderId && getStatusValue(item) === ORDER_STATUS.ARBITRATION)
            ? '登记 FeedEngine 仲裁'
            : '发起仲裁'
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
              取消
            </ActionButton>
            <ActionButton onClick={handleArbitration}>确认发起</ActionButton>
          </div>
        </div>
      </Modal>

      <Modal open={vbfModalOpen} title="提交跟量成交价格" onClose={() => setVbfModalOpen(false)}>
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
            <ActionButton onClick={handleVbfSubmit} disabled={!vbfSuggestedPrice || !vbfEvidence.trim()}>
              提交建议价格
            </ActionButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default MyOrders;
