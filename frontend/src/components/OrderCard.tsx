import { StatusBadge, StatCard, SectionCard, ActionButton } from './UI';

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
        <SectionCard className="hover:-translate-y-[2px] hover:border-emerald-500/20 hover:shadow-[0_4px_30px_rgba(16,185,129,0.05)] cursor-pointer">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                {/* Left: Asset Identity */}
                <div className="flex flex-col min-w-[200px]">
                    <div className="flex items-center gap-3 mb-2">
                        <h3 className="text-xl font-bold text-white tracking-wide">{order.underlyingName}</h3>
                        <StatusBadge status={order.status} />
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-bold text-gray-500 tracking-wider">
                        <span>{order.market}</span>
                        <span className="opacity-20">|</span>
                        <span className={isCall ? 'text-emerald-400' : 'text-rose-400'}>{directionLabel}</span>
                        <span className="opacity-20">|</span>
                        <span>#{order.orderId}</span>
                    </div>
                </div>

                {/* Center: Metrics Grid */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-6 flex-1 lg:border-l lg:border-white/[0.04] lg:px-8">
                    <StatCard 
                        label="名义本金" 
                        value={formatAmount(order.notionalUSDT)} 
                    />
                    <StatCard 
                        label="最高费率" 
                        value={`${(order.premiumRate / 100).toFixed(2)}%`} 
                        highlight 
                    />
                    <StatCard 
                        label="到期日" 
                        value={formatDate(order.expiryTimestamp)} 
                        className="opacity-80"
                    />
                    <StatCard 
                        label="参考价" 
                        value={order.refPrice ? `$${order.refPrice}` : '--'} 
                        className="opacity-80"
                    />
                </div>

                {/* Right: Actions */}
                <div className="lg:min-w-[140px] flex justify-end shrink-0">
                    {onAction ? (
                        <ActionButton
                            onClick={(e: React.MouseEvent) => { e.stopPropagation(); onAction(order.orderId); }}
                            disabled={order.status === 'SETTLED' || order.status === 'CANCELLED' || getRfqRemaining()?.isExpired}
                            className="w-full"
                        >
                            {actionLabel || '操作'}
                        </ActionButton>
                    ) : (
                        <div className="w-10 h-10 rounded-full bg-white/[0.02] border border-white/5 flex items-center justify-center text-gray-400">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 18 6-6-6-6" /></svg>
                        </div>
                    )}
                </div>
            </div>

            {/* Footer Metadata */}
            <div className="mt-6 pt-5 border-t border-white/[0.04] flex flex-wrap items-center justify-between gap-4 text-[10px] font-bold text-gray-500 tracking-wider">
                <div className="flex items-center gap-6">
                    <div className="flex items-center gap-2">
                        <span className="opacity-60">对手方:</span>
                        <span className="text-gray-400">{order.sellerType === 'Open Market' ? '全网接单' : '定向匹配'}</span>
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                        <span className="opacity-60">清算时效:</span>
                        <span className="text-gray-400">T+0</span>
                    </div>
                    {(() => {
                        const rem = getRfqRemaining();
                        if (rem) {
                            return (
                                <span className={`px-2 py-0.5 rounded-sm border ${
                                    rem.isExpired
                                        ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                        : rem.isUrgent
                                            ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                                            : 'bg-white/5 text-gray-400 border-transparent'
                                }`}>
                                    有效期: {rem.text}
                                </span>
                            );
                        }
                        return null;
                    })()}
                </div>
            </div>
        </SectionCard>
    );
}

export default OrderCard;
