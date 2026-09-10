import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { usdtToNumber } from '../utils/transformers';
import { useOptions } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { ActionButton, EmptyState, LoadingState, PageHeader, SectionCard } from '../components/UI';
import OrderDetailModal from '../components/OrderDetailModal';
import { orderMatchesAssetPresetSearch } from '../constants/assetPresets';
import { getMarketListingExpiresAt, isMarketListingExpired } from '../utils/marketLifecycle';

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

interface SellerOrder {
  orderId: number;
  seller: string;
  underlyingName: string;
  underlyingCode: string;
  market: string;
  country: string;
  refPrice: string;
  settlementToken?: string;
  settlementCurrency?: string;
  direction: string;
  notionalUSDT: bigint;
  premiumRate: number;
  premiumAmount?: bigint;
  buyerMarginRate?: number;
  marginAmount?: bigint;
  initialMargin?: bigint;
  currentMargin?: bigint;
  maxPremiumRate?: number;
  minMarginRate?: number;
  contractStructure?: number;
  overnightRateBp?: number;
  profitShareRate?: number;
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

type SortMode = 'newest' | 'oldest' | 'notional_desc' | 'notional_asc';
type StructureFilter = 'all' | 'option' | 'spread' | 'winwin';
const PAGE_SIZE = 10;

function isZeroAddress(address?: string) {
  return !address || address.toLowerCase() === '0x0000000000000000000000000000000000000000';
}

function isOwnSellerOrder(order: SellerOrder, account?: string | null) {
  return Boolean(account && !isZeroAddress(order.seller) && order.seller.toLowerCase() === account.toLowerCase());
}

function getPremiumAmount(order: SellerOrder) {
  if (order.premiumAmount && order.premiumAmount > 0n) return order.premiumAmount;
  return (order.notionalUSDT * BigInt(order.premiumRate || 0)) / 10000n;
}

const structureName = (value?: number) => {
  if (Number(value) === 1) return '差价结构';
  if (Number(value) === 2) return '共赢结构';
  return '期权结构';
};

const structureFilterValue = (value?: number): StructureFilter => {
  if (Number(value) === 1) return 'spread';
  if (Number(value) === 2) return 'winwin';
  return 'option';
};

const directionName = (value?: string) => {
  const normalized = String(value || '').toUpperCase();
  if (normalized === '1' || normalized === 'PUT') return '买入看跌';
  return '买入看涨';
};

const formatAmount = (value: bigint) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(usdtToNumber(value));

const formatFullDateTime = (timestamp?: number) =>
  timestamp
    ? new Date(timestamp * 1000).toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
    : '--';

const formatDateOnly = (timestamp?: number) =>
  timestamp
    ? new Date(timestamp * 1000).toLocaleDateString('zh-CN', {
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
  return `${String(minutes).padStart(2, '0')}分${String(seconds).padStart(2, '0')}秒`;
};

const getContractDays = (order: SellerOrder) => {
  const createdAt = Number(order.createdAt || 0);
  const expiry = Number(order.expiryTimestamp || 0);
  if (!createdAt || !expiry || expiry <= createdAt) return '--';
  return `${Math.max(1, Math.ceil((expiry - createdAt) / 86400))}天`;
};

const getSettlementCurrency = (order: SellerOrder) => order.settlementCurrency || 'USDT';

const getSellerRequirementLabel = (value?: number | string) => {
  const normalized = Number(value || 0);
  if (normalized === 1) return '席位卖方';
  if (normalized === 2) return '指定地址';
  return '开放 + 席位卖方';
};

const getInitialMarginRate = (order: SellerOrder) => {
  const margin = order.marginAmount && order.marginAmount > 0n ? order.marginAmount : order.initialMargin || 0n;
  if (!margin || !order.notionalUSDT) return '--';
  return `${((Number(margin) / Number(order.notionalUSDT)) * 100).toFixed(2)}%`;
};

const getStatusText = (order: SellerOrder, nowTimestamp: number) => (isMarketListingExpired(order, nowTimestamp) ? '已过期' : '等待成交');

function getAcceptErrorMessage(error: unknown) {
  const text = error instanceof Error ? error.message : String(error || '');
  if (/^USDT |^该挂单|^不能选择自己/.test(text)) return text;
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

  const [structureFilter, setStructureFilter] = useState<StructureFilter>('all');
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
    const timer = window.setInterval(() => {
      const nextTimestamp = Math.floor(Date.now() / 1000);
      setNowTimestamp(nextTimestamp);
      setOrders((current) => current.filter((order) => !isMarketListingExpired(order, nextTimestamp)));
    }, 1000);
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
      const search = searchQuery.trim().toLowerCase();

      if (structureFilter !== 'all' && structureFilterValue(order.contractStructure) !== structureFilter) return false;

      if (!search) return true;
      return orderMatchesAssetPresetSearch(order, search);
    });

    return filtered.slice().sort((a, b) => {
      const aCreated = Number(a.createdAt || 0);
      const bCreated = Number(b.createdAt || 0);
      if (sortMode === 'oldest') return aCreated - bCreated || a.orderId - b.orderId;
      if (sortMode === 'notional_desc') return usdtToNumber(b.notionalUSDT) - usdtToNumber(a.notionalUSDT) || b.orderId - a.orderId;
      if (sortMode === 'notional_asc') return usdtToNumber(a.notionalUSDT) - usdtToNumber(b.notionalUSDT) || a.orderId - b.orderId;
      return bCreated - aCreated || b.orderId - a.orderId;
    });
  }, [nowTimestamp, orders, searchQuery, sortMode, structureFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, sortMode, structureFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOrders = filteredOrders.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const toggleNotionalSort = () => {
    setSortMode((current) => (current === 'notional_desc' ? 'notional_asc' : current === 'notional_asc' ? 'newest' : 'notional_desc'));
  };

  const toggleStructureFilter = (value: StructureFilter) => {
    setStructureFilter((current) => (current === value ? 'all' : value));
  };

  const handleAcceptSellerOrder = async (order: SellerOrder) => {
    setAcceptError('');

    if (isOwnSellerOrder(order, account)) {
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
        notionalUSDT: order.notionalUSDT,
        buyerMarginRate: Number(order.buyerMarginRate || 0),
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
        description="展示卖方主动创建或超出买方要求后转入的挂单，买方可以按当前费率和保证金条件直接接单。"
        action={<ActionButton onClick={() => navigate('/create-seller-order')}>创建卖方单</ActionButton>}
        sticky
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
              onClick={() => loadOrders()}
              disabled={loading}
            >
              刷新订单
            </button>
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
            {paginatedOrders.map((order) => {
              const marketExpiresAt = getMarketListingExpiresAt(order);
              const countdownText = formatCountdown(marketExpiresAt, nowTimestamp);
              const structure = Number(order.contractStructure || 0);
              const ownOrder = isOwnSellerOrder(order, account);
              return (
                <SectionCard key={order.orderId} className="relative overflow-hidden">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xl font-semibold leading-none text-foreground">{order.underlyingName}</h3>
                    <span className="rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-1 text-xs font-semibold text-sky-300">{structureName(order.contractStructure)}</span>
                    <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-1 text-xs font-semibold text-emerald-300">{directionName(order.direction)}</span>
                    <span className="rounded-full border border-amber-400/35 bg-amber-400/10 px-2 py-1 text-xs font-semibold text-amber-300">{getStatusText(order, nowTimestamp)}</span>
                    <span className="ml-auto text-xs font-semibold text-foreground">卖方挂单 #{order.orderId}</span>
                    <span className="text-xs font-semibold text-rose-400">倒计时 {countdownText}</span>
                  </div>
                  <div className="mt-4 space-y-2 text-xs leading-relaxed text-muted-foreground">
                    <div>创建时间 {formatFullDateTime(order.createdAt)}（北京时间 UTC+8）</div>
                    <div>{order.underlyingCode} · {order.market} · {order.country} · #{order.orderId}</div>
                  </div>
                  <div className="mt-5 grid grid-cols-2 overflow-hidden rounded-xl border border-border">
                    {structure === 2 ? (
                      <>
                        <MobileField label="名义本金" value={formatAmount(order.notionalUSDT)} />
                        <MobileField label="结算币种" value={getSettlementCurrency(order)} borderLeft />
                        <MobileField label="卖方开仓费率" value={`${(Number(order.premiumRate || 0) / 100).toFixed(2)}%`} />
                        <MobileField label="卖方要求分成比例" value={`${(Number(order.profitShareRate || 0) / 100).toFixed(2)}%`} borderLeft />
                        <MobileField label="合约期限" value={getContractDays(order)} />
                        <MobileField label="当前参考价格" value={formatReferencePrice(order.refPrice)} borderLeft />
                        <MobileField label="卖方初始保证金率" value={getInitialMarginRate(order)} highlight />
                        <MobileField label="合约到期日" value={formatDateOnly(order.expiryTimestamp)} borderLeft />
                        <MobileField label="卖方要求" value={getSellerRequirementLabel(order.sellerType)} borderBottom={false} className="col-span-2" />
                      </>
                    ) : structure === 1 ? (
                      <>
                        <MobileField label="名义本金" value={formatAmount(order.notionalUSDT)} />
                        <MobileField label="结算币种" value={getSettlementCurrency(order)} borderLeft />
                        <MobileField label="卖方开仓费率" value={`${(Number(order.premiumRate || 0) / 100).toFixed(2)}%`} />
                        <MobileField label="卖方隔夜利率" value={`${(Number(order.overnightRateBp || 0) / 100).toFixed(2)}%/天`} borderLeft />
                        <MobileField label="合约期限" value={getContractDays(order)} />
                        <MobileField label="当前参考价格" value={formatReferencePrice(order.refPrice)} borderLeft />
                        <MobileField label="卖方初始保证金率" value={getInitialMarginRate(order)} highlight />
                        <MobileField label="合约到期日" value={formatDateOnly(order.expiryTimestamp)} borderLeft />
                        <MobileField label="卖方要求" value={getSellerRequirementLabel(order.sellerType)} borderBottom={false} className="col-span-2" />
                      </>
                    ) : (
                      <>
                        <MobileField label="名义本金" value={formatAmount(order.notionalUSDT)} />
                        <MobileField label="结算币种" value={getSettlementCurrency(order)} borderLeft />
                        <MobileField label="卖方开仓费率" value={`${(Number(order.premiumRate || 0) / 100).toFixed(2)}%`} />
                        <MobileField label="合约期限" value={getContractDays(order)} borderLeft />
                        <MobileField label="当前参考价格" value={formatReferencePrice(order.refPrice)} />
                        <MobileField label="卖方初始保证金率" value={getInitialMarginRate(order)} borderLeft highlight />
                        <MobileField label="合约到期日" value={formatDateOnly(order.expiryTimestamp)} borderBottom={false} />
                        <MobileField label="卖方要求" value={getSellerRequirementLabel(order.sellerType)} borderLeft borderBottom={false} />
                      </>
                    )}
                  </div>
                  <div className="mt-3 flex justify-end gap-3">
                    <ActionButton size="sm" variant="ghost" onClick={() => setDetailOrder(order)}>查看详情</ActionButton>
                    <ActionButton size="sm" disabled={ownOrder || acceptingOrderId === order.orderId} onClick={() => handleAcceptSellerOrder(order)}>
                      {ownOrder ? '不能成交自己的挂单' : acceptingOrderId === order.orderId ? '接单中...' : '选择成交'}
                    </ActionButton>
                  </div>
                </SectionCard>
              );
            })}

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
        origin="seller"
        onClose={() => setDetailOrder(null)}
        actions={
          detailOrder ? (
            <ActionButton
              disabled={isOwnSellerOrder(detailOrder, account) || acceptingOrderId === detailOrder.orderId}
              onClick={() => handleAcceptSellerOrder(detailOrder)}
            >
              {isOwnSellerOrder(detailOrder, account) ? '不能成交自己的挂单' : acceptingOrderId === detailOrder.orderId ? '接单中...' : '选择成交'}
            </ActionButton>
          ) : null
        }
      />
    </div>
  );
}

function MobileField({ label, value, highlight = false, borderLeft = false, borderBottom = true, className = '' }: { label: string; value: string; highlight?: boolean; borderLeft?: boolean; borderBottom?: boolean; className?: string }) {
  return (
    <div className={`${borderBottom ? 'border-b' : ''} ${borderLeft ? 'border-l' : ''} ${className} border-border p-4`}>
      <div className={`text-xs font-medium ${highlight ? 'text-yellow-300' : 'text-muted-foreground'}`}>{label}</div>
      <div className={`mt-2 text-base font-semibold ${highlight ? 'text-yellow-300' : 'text-foreground'}`}>{value}</div>
    </div>
  );
}

export default SellerHall;
