import { useEffect, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';

import { ActionButton, SectionCard, StatusBadge } from './UI';
import { formatCountdownToTimestamp } from '../utils/countdown';

interface OrderCardProps {
  order: {
    orderId: number;
    underlyingName: string;
    underlyingCode: string;
    market: string;
    direction: string;
    notionalUSDT: number;
    premiumRate: number;
    expiryTimestamp: number;
    marketExpiresAt?: number;
    status: string;
    sellerType: string;
    refPrice?: string;
    createdAt?: number;
  };
  onAction?: (orderId: number) => void;
  onOpenDetail?: (orderId: number) => void;
  actionLabel?: string;
}

export function OrderCard({ order, onAction, onOpenDetail, actionLabel }: OrderCardProps) {
  const direction = typeof order.direction === 'string' ? order.direction.toUpperCase() : Number(order.direction) === 0 ? 'CALL' : 'PUT';
  const isCall = direction === 'CALL';
  const [currentTime, setCurrentTime] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const formatAmount = (amount: number) => {
    if (amount >= 1e9) return `$${(amount / 1e9).toFixed(2)}B`;
    if (amount >= 1e6) return `$${(amount / 1e6).toFixed(2)}M`;
    if (amount >= 1e3) return `$${(amount / 1e3).toFixed(1)}K`;
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount);
  };

  const formatDate = (timestamp: number) =>
    new Date(timestamp * 1000).toLocaleDateString('zh-CN', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

  const formatExpiryCountdown = (timestamp: number) => {
    if (!timestamp) return '--';
    if (currentTime >= timestamp) return '已到期';
    return `剩余 ${formatCountdownToTimestamp(timestamp, currentTime)}`;
  };

  const openDetail = () => {
    onOpenDetail?.(order.orderId);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onOpenDetail) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openDetail();
    }
  };

  const handleAction = (event: MouseEvent<Element>) => {
    event.stopPropagation();
    onAction?.(order.orderId);
  };

  return (
    <div
      role={onOpenDetail ? 'button' : undefined}
      tabIndex={onOpenDetail ? 0 : undefined}
      onClick={openDetail}
      onKeyDown={handleKeyDown}
      className={onOpenDetail ? 'cursor-pointer rounded-[28px] outline-none transition focus-visible:ring-2 focus-visible:ring-primary/50' : undefined}
    >
      <SectionCard>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[18px] font-semibold text-foreground">{order.underlyingName}</h3>
              <StatusBadge status={order.status} />
            </div>
            <div className="mt-1 text-[13px] text-muted-foreground">
              {order.underlyingCode} · {order.market} · #{order.orderId}
            </div>
          </div>

          {onAction ? (
            <ActionButton size="sm" onClick={handleAction} className="shrink-0">
              {actionLabel || '查看详情'}
            </ActionButton>
          ) : null}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <div className="text-[12px] text-muted-foreground">方向</div>
            <div className={`mt-1 text-[14px] font-medium ${isCall ? 'text-primary' : 'text-destructive'}`}>{isCall ? '看涨 Call' : '看跌 Put'}</div>
          </div>
          <div>
            <div className="text-[12px] text-muted-foreground">名义本金</div>
            <div className="mt-1 text-[14px] font-medium text-foreground">{formatAmount(order.notionalUSDT)}</div>
          </div>
          <div>
            <div className="text-[12px] text-muted-foreground">费率</div>
            <div className="mt-1 text-[14px] font-medium text-foreground">{(order.premiumRate / 100).toFixed(2)}%</div>
          </div>
          <div>
            <div className="text-[12px] text-muted-foreground">到期日</div>
            <div className="mt-1 text-[14px] font-medium text-foreground">{formatDate(order.marketExpiresAt || order.expiryTimestamp)}</div>
            <div className={`mt-1 text-[12px] ${currentTime >= (order.marketExpiresAt || order.expiryTimestamp) ? 'text-rose-300' : 'text-amber-200'}`}>
              {formatExpiryCountdown(order.marketExpiresAt || order.expiryTimestamp)}
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-4">
          <div className="text-[12px] text-muted-foreground">
            对手方类型 <span className="text-foreground">{order.sellerType}</span>
          </div>
          <div className="text-[12px] text-muted-foreground">
            参考价 <span className="text-foreground">{order.refPrice ? `$${order.refPrice}` : '--'}</span>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}

export default OrderCard;
