import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { usdtToNumber } from '../utils/transformers';
import { useOptions } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { ActionButton, EmptyState, LoadingState, PageHeader, PillTab, SectionCard } from '../components/UI';
import { OrderCard } from '../components/OrderCard';
import OrderDetailModal from '../components/OrderDetailModal';
import { orderMatchesAssetPresetSearch } from '../constants/assetPresets';
import { getMarketListingExpiresAt, isMarketListingExpired } from '../utils/marketLifecycle';

interface SellerOrder {
  orderId: number;
  seller: string;
  underlyingName: string;
  underlyingCode: string;
  market: string;
  country: string;
  refPrice: string;
  direction: string;
  notionalUSDT: bigint;
  premiumRate: number;
  premiumAmount?: bigint;
  marginAmount?: bigint;
  initialMargin?: bigint;
  currentMargin?: bigint;
  maxPremiumRate?: number;
  minMarginRate?: number;
  liquidationRule?: number;
  consecutiveDays?: number;
  dailyLimitPercent?: number;
  exerciseDelay?: number;
  sellerType?: number | string;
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

function isZeroAddress(address?: string) {
  return !address || address.toLowerCase() === '0x0000000000000000000000000000000000000000';
}

function getPremiumAmount(order: SellerOrder) {
  if (order.premiumAmount && order.premiumAmount > 0n) return order.premiumAmount;
  return (order.notionalUSDT * BigInt(order.premiumRate || 0)) / 10000n;
}

function getAcceptErrorMessage(error: unknown) {
  const text = error instanceof Error ? error.message : String(error || '');
  if (/CannotAcceptOwnOrder/i.test(text)) return '不能承接自己发布的卖方挂单。';
  if (/OrderNotAvailable|InvalidStatus|NotASellerOrder/i.test(text)) return '该卖方挂单已成交、取消或状态已变化，请刷新后再试。';
  if (/insufficient|balance|余额不足/i.test(text)) return 'USDT 余额或授权不足，请确认钱包有足够余额后重试。';
  if (/user rejected|ACTION_REJECTED|4001/i.test(text)) return '钱包已取消交易确认。';
  return '接单失败，请刷新订单状态后重试。';
}

export function SellerHall() {
  const { account, connect } = useWalletContext();
  const { getAllActiveSellerOrders, acceptSellerOrder, isConnected } = useOptions();
  const navigate = useNavigate();

  const [marketFilter, setMarketFilter] = useState('ALL');
  const [directionFilter, setDirectionFilter] = useState('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailOrder, setDetailOrder] = useState<SellerOrder | null>(null);
  const [acceptingOrderId, setAcceptingOrderId] = useState<number | null>(null);
  const [acceptError, setAcceptError] = useState('');
  const [nowTimestamp, setNowTimestamp] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = window.setInterval(() => setNowTimestamp(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const data = await getAllActiveSellerOrders();
      setOrders((data as SellerOrder[]).filter((order) => !isMarketListingExpired(order)));
    } catch (error) {
      console.error('Failed to load seller orders for buyer hall', error);
      setOrders([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isConnected) void loadOrders();
    else {
      setOrders([]);
      setLoading(false);
    }
  }, [getAllActiveSellerOrders, isConnected]);

  const filteredOrders = useMemo(() => {
    const filtered = orders.filter((order) => {
      if (isMarketListingExpired(order, nowTimestamp)) return false;
      const direction = typeof order.direction === 'string' ? order.direction.toUpperCase() : Number(order.direction) === 0 ? 'CALL' : 'PUT';
      const search = searchQuery.trim().toLowerCase();

      if (marketFilter !== 'ALL') {
        const marketMatch = order.market.toUpperCase().includes(marketFilter) || order.country.toUpperCase().includes(marketFilter);
        if (!marketMatch) return false;
      }

      if (directionFilter !== 'ALL' && direction !== directionFilter) return false;

      if (!search) return true;
      return orderMatchesAssetPresetSearch(order, search);
    });

    return filtered.slice().sort((a, b) => {
      const aCreated = Number(a.createdAt || 0);
      const bCreated = Number(b.createdAt || 0);
      if (sortMode === 'oldest') return aCreated - bCreated || a.orderId - b.orderId;
      if (sortMode === 'notional_desc') return usdtToNumber(b.notionalUSDT) - usdtToNumber(a.notionalUSDT) || b.orderId - a.orderId;
      return bCreated - aCreated || b.orderId - a.orderId;
    });
  }, [directionFilter, marketFilter, nowTimestamp, orders, searchQuery, sortMode]);

  useEffect(() => {
    setCurrentPage(1);
  }, [directionFilter, marketFilter, searchQuery, sortMode]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOrders = filteredOrders.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleAcceptSellerOrder = async (order: SellerOrder) => {
    setAcceptError('');

    if (account && !isZeroAddress(order.seller) && order.seller.toLowerCase() === account.toLowerCase()) {
      setAcceptError('不能承接自己发布的卖方挂单。');
      return;
    }
    if (isMarketListingExpired(order, nowTimestamp)) {
      setAcceptError('该卖方订单已过期，不可成交。');
      return;
    }

    setAcceptingOrderId(order.orderId);
    try {
      await acceptSellerOrder({
        orderId: order.orderId,
        premiumAmount: getPremiumAmount(order),
      });
      setDetailOrder(null);
      await loadOrders();
    } catch (error) {
      setAcceptError(getAcceptErrorMessage(error));
    } finally {
      setAcceptingOrderId(null);
    }
  };

  return (
    <div className="pb-10">
      <PageHeader
        title="卖方大厅"
        description="展示卖方发布的挂单，买方可以按当前费率和保证金条件直接接单成交。"
        action={<ActionButton onClick={() => navigate('/create-seller-order')}>创建卖方单</ActionButton>}
      />

      <SectionCard className="mt-6">
        <div className="flex flex-col gap-4">
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="搜索资产名称、代码、市场或国家"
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

      {acceptError ? (
        <SectionCard className="mt-4 border-destructive/40 bg-destructive/10 text-sm text-destructive">
          {acceptError}
        </SectionCard>
      ) : null}

      <div className="mt-6">
        {!isConnected ? (
          <EmptyState
            title="请先连接钱包"
            message="连接钱包后可以查看卖方挂单并直接接单。"
            action={<ActionButton onClick={() => connect()}>连接钱包</ActionButton>}
          />
        ) : loading ? (
          <LoadingState text="正在同步卖方挂单..." />
        ) : filteredOrders.length === 0 ? (
          <EmptyState title="暂无卖方挂单" message="当前没有匹配的卖方挂单。" />
        ) : (
          <div className="space-y-4">
            {paginatedOrders.map((order) => (
              <OrderCard
                key={order.orderId}
                order={{
                  orderId: order.orderId,
                  underlyingName: order.underlyingName,
                  underlyingCode: order.underlyingCode,
                  market: order.market,
                  direction: order.direction,
                  notionalUSDT: usdtToNumber(order.notionalUSDT),
                  premiumRate: order.premiumRate,
                  expiryTimestamp: order.expiryTimestamp,
                  marketExpiresAt: getMarketListingExpiresAt(order),
                  status: order.status,
                  sellerType: '卖方挂单',
                  refPrice: order.refPrice,
                  createdAt: order.createdAt,
                }}
                actionLabel={acceptingOrderId === order.orderId ? '接单中...' : '立即接单'}
                onOpenDetail={() => setDetailOrder(order)}
                onAction={() => handleAcceptSellerOrder(order)}
              />
            ))}

            {filteredOrders.length > PAGE_SIZE ? (
              <SectionCard className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-muted-foreground">
                  共 {filteredOrders.length} 条，每页 {PAGE_SIZE} 条，第 {safePage} / {totalPages} 页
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
        open={detailOrder !== null}
        order={
          detailOrder
            ? {
                ...detailOrder,
                notionalUSDT: usdtToNumber(detailOrder.notionalUSDT),
                premiumRate: detailOrder.premiumRate,
                premiumAmount: getPremiumAmount(detailOrder),
                sellerType: '卖方挂单',
              }
            : null
        }
        title="卖方挂单详情"
        onClose={() => setDetailOrder(null)}
        actions={
          detailOrder ? (
            <ActionButton
              disabled={acceptingOrderId === detailOrder.orderId}
              onClick={() => handleAcceptSellerOrder(detailOrder)}
            >
              {acceptingOrderId === detailOrder.orderId ? '接单中...' : '立即接单'}
            </ActionButton>
          ) : null
        }
      />
    </div>
  );
}

export default SellerHall;
