import { useState } from 'react';
import { StatusPill, MetricItem } from './UI';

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
        status: string;
        sellerType: string;
        refPrice?: string;
        createdAt?: number; // RFQ creation time for countdown
    };
    onAction?: (orderId: number) => void;
    actionLabel?: string;
}

export function OrderCard({ order, onAction, actionLabel }: OrderCardProps) {
    const [isHovered, setIsHovered] = useState(false);

    // Safe direction conversion
    const getDirectionStr = (direction: any): string => {
        if (typeof direction === 'string') return direction;
        return Number(direction) === 0 ? 'CALL' : 'PUT';
    };

    // Format amount
    const formatAmount = (amount: number) => {
        if (amount >= 1e12) return `$${(amount / 1e12).toFixed(2)}T`;
        if (amount >= 1e9) return `$${(amount / 1e9).toFixed(2)}B`;
        if (amount >= 1e6) return `$${(amount / 1e6).toFixed(2)}M`;
        if (amount >= 1e3) return `$${(amount / 1e3).toFixed(1)}K`;

        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: 'USD',
            maximumFractionDigits: 0,
        }).format(amount);
    };

    const formatDate = (timestamp: number) => {
        return new Date(timestamp * 1000).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
        }).toUpperCase();
    };

    const RFQ_VALIDITY_SECONDS = 7200; // 2h

    const getRfqRemaining = (): { text: string; isUrgent: boolean; isExpired: boolean } | null => {
        if (!order.createdAt) return null;
        if (order.status !== 'RFQ_CREATED' && order.status !== 'QUOTING') return null;

        const now = Math.floor(Date.now() / 1000);
        const deadline = order.createdAt + RFQ_VALIDITY_SECONDS;
        const remaining = deadline - now;

        if (remaining <= 0) return { text: '已失效', isUrgent: false, isExpired: true };

        const mins = Math.floor(remaining / 60);
        const isUrgent = remaining < 1800; // 30 mins

        return { text: `${mins}分钟`, isUrgent, isExpired: false };
    };

    const directionLabel = getDirectionStr(order.direction).toUpperCase();
    const isCall = directionLabel === 'CALL';

    return (
        <div
            className={`obsidian-glass p-6 md:p-8 relative transition-all duration-300 ${isHovered ? 'border-gold-500/30 shadow-[0_4px_30px_rgba(234,179,8,0.1)] -translate-y-[2px]' : ''}`}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
        >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8">
                {/* Left: Asset Identity (Institutional clean) */}
                <div className="flex items-start space-x-5 min-w-[240px]">
                    <div className="flex flex-col">
                        <div className="flex items-center gap-3 mb-2">
                            <h3 className="text-xl font-black text-white tracking-widest">{order.underlyingName}</h3>
                            <StatusPill status={order.status} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-gray-400">
                            <span>{order.market}</span>
                            <span className="opacity-30">/</span>
                            <span className={isCall ? 'text-emerald-500' : 'text-red-500'}>{directionLabel}</span>
                            <span className="opacity-30">/</span>
                            <span>ID: #{order.orderId}</span>
                        </div>
                    </div>
                </div>

                {/* Center: Metrics Grid */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-6 flex-1 lg:border-x lg:border-white/[0.04] lg:px-8">
                    <MetricItem 
                        label="名义本金" 
                        value={formatAmount(order.notionalUSDT)} 
                    />
                    <MetricItem 
                        label="最高费率" 
                        value={`${(order.premiumRate / 100).toFixed(2)}%`} 
                        highlight 
                    />
                    <MetricItem 
                        label="到期日" 
                        value={formatDate(order.expiryTimestamp)} 
                        className="opacity-80"
                    />
                    <MetricItem 
                        label="参考价" 
                        value={order.refPrice ? `$${order.refPrice}` : '--'} 
                        className="opacity-80"
                    />
                </div>

                {/* Right: Actions */}
                <div className="lg:min-w-[140px] flex justify-end shrink-0">
                    {onAction ? (
                        <button
                            onClick={(e) => { e.stopPropagation(); onAction(order.orderId); }}
                            disabled={order.status === 'SETTLED' || order.status === 'CANCELLED' || getRfqRemaining()?.isExpired}
                            className="w-full btn-gold text-[10px] py-3.5 px-6 tracking-[0.2em]"
                        >
                            {actionLabel || '操作'}
                        </button>
                    ) : (
                        <div className="w-10 h-10 rounded-xl bg-white/[0.02] border border-white/10 flex items-center justify-center text-gray-400">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m9 18 6-6-6-6" /></svg>
                        </div>
                    )}
                </div>
            </div>

            {/* Footer Metadata */}
            <div className="mt-6 pt-5 border-t border-white/[0.04] flex flex-wrap items-center justify-between gap-4 text-[9px] font-black uppercase tracking-[0.2em] text-gray-600">
                <div className="flex items-center gap-6">
                    <div className="flex items-center gap-2">
                        <span className="opacity-40">对手方:</span>
                        <span className="text-gray-400">{order.sellerType === 'Open Market' ? '全网接单' : '定向匹配'}</span>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                    <div className="flex items-center gap-2">
                        <span className="opacity-40">清算时效:</span>
                        <span className="text-gray-400">T+0</span>
                    </div>
                    {(() => {
                        const rem = getRfqRemaining();
                        if (rem) {
                            return (
                                <span className={`px-2 py-0.5 rounded text-[9px] font-black border tracking-widest ${
                                    rem.isExpired
                                        ? 'bg-red-500/10 text-red-500 border-red-500/20'
                                        : rem.isUrgent
                                            ? 'bg-amber-500/10 text-amber-500 border-amber-500/30 animate-pulse'
                                            : 'bg-white/5 text-gray-400 border-white/10'
                                }`}>
                                    有效期: {rem.text}
                                </span>
                            );
                        }
                        return null;
                    })()}
                </div>
            </div>
        </div>
    );
}

export default OrderCard;
