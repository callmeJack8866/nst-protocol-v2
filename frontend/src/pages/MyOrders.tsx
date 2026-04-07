import { useState, useEffect } from 'react';
import { useOptions, useFeedProtocol, useVolumeBasedFeed } from '../hooks';
import { useToast } from '../components/Toast';
import FeedTierModal from '../components/FeedTierModal';
import { useWalletContext } from '../context/WalletContext';
import { usePerspective } from '../context/PerspectiveContext';
import { formatUnits, Contract } from 'ethers';

import { formatUSDTAmount, usdtToNumber } from '../utils/transformers';
import { ORDER_STATUS, FEED_TYPE, FEED_TIER } from '../constants/orderStatus';
import { getContractAddresses } from '../contracts/config';
import { PageHeader, SectionCard, StatusBadge, ActionButton, PillTab } from '../components/UI';
import { Link } from 'react-router-dom';

export function MyOrders() {
    const { isConnected, account, provider, chainId } = useWalletContext();
    const { perspective: viewMode, setPerspective } = usePerspective();
    const {
        getBuyerOrders,
        getSellerOrders,
        getOrder,
        earlyExercise,
        settleOrder,
        initiateArbitration,
        addMargin,
        withdrawExcessMargin,
    } = useOptions();

    const { requestFeed, isLoading: feedLoading } = useFeedProtocol();
    const { submitSuggestedPrice, isLoading: vbfLoading } = useVolumeBasedFeed();
    const { showToast } = useToast();

    const [buyerOrders, setBuyerOrders] = useState<any[]>([]);
    const [sellerOrders, setSellerOrders] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshKey, setRefreshKey] = useState(0);
    const [initFeedLoading, setInitFeedLoading] = useState<number | null>(null);

    const [marginModalOpen, setMarginModalOpen] = useState(false);
    const [marginModalType, setMarginModalType] = useState<'add' | 'withdraw'>('add');
    const [marginAmount, setMarginAmount] = useState('');
    const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);

    const [arbitrationModalOpen, setArbitrationModalOpen] = useState(false);
    const [arbitrationOrderId, setArbitrationOrderId] = useState<number | null>(null);

    const [dynamicFeedLoading, setDynamicFeedLoading] = useState<number | null>(null);
    const [tierModalOpen, setTierModalOpen] = useState(false);
    const [tierModalOrderId, setTierModalOrderId] = useState<number | null>(null);

    const [vbfModalOpen, setVbfModalOpen] = useState(false);
    const [vbfOrderId, setVbfOrderId] = useState<number | null>(null);
    const [vbfFeedType, setVbfFeedType] = useState(0); 
    const [vbfIsInitial, setVbfIsInitial] = useState(true);
    const [vbfPrice, setVbfPrice] = useState('');
    const [vbfEvidence, setVbfEvidence] = useState('');
    const [feedFees, setFeedFees] = useState<string[]>(['', '', '']);

    const [feedRequestedOrders, setFeedRequestedOrders] = useState<Set<number>>(() => {
        try {
            const cached = localStorage.getItem('nst_feed_requested_orders');
            if (cached) return new Set(JSON.parse(cached) as number[]);
        } catch {}
        return new Set();
    });

    useEffect(() => {
        try {
            localStorage.setItem('nst_feed_requested_orders', JSON.stringify([...feedRequestedOrders]));
        } catch {}
    }, [feedRequestedOrders]);

    type StatusFilter = 'all' | 'rfq' | 'pending_feed' | 'live' | 'settlement' | 'history';
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

    useEffect(() => {
        if (!isConnected) return;
        const interval = setInterval(() => setRefreshKey(prev => prev + 1), 30000); 
        return () => clearInterval(interval);
    }, [isConnected]);

    useEffect(() => {
        const fetchOrders = async () => {
            if (!isConnected || !account) return;
            setLoading(true);
            try {
                const bIds = await getBuyerOrders();
                const sIds = await getSellerOrders();
                const bData = await Promise.all(bIds.map((id: any) => getOrder(Number(id))));
                const sData = await Promise.all(sIds.map((id: any) => getOrder(Number(id))));
                setBuyerOrders(bData);
                setSellerOrders(sData);

                const allData = [...bData, ...sData];
                const matchedOrders = allData.filter(o => getStatusNum(o) === 2);
                
                const staleIds = matchedOrders.map(o => Number(o.orderId));
                if (staleIds.length > 0) {
                    setFeedRequestedOrders(prev => {
                        const cleaned = new Set(prev);
                        staleIds.forEach(id => cleaned.delete(id));
                        return cleaned;
                    });
                }

                const advancedOrders = allData.filter(o => getStatusNum(o) >= 3);
                if (advancedOrders.length > 0) {
                    const advIds = new Set(advancedOrders.map(o => Number(o.orderId)));
                    setFeedRequestedOrders(prev => {
                        const merged = new Set(prev);
                        advIds.forEach(id => merged.add(id));
                        return merged;
                    });
                }
            } catch (e) {
                console.error('Failed to fetch orders:', e);
            } finally {
                setLoading(false);
            }
        };
        fetchOrders();
    }, [isConnected, account, refreshKey, getBuyerOrders, getOrder, getSellerOrders]);

    const allOrders = viewMode === 'buyer' ? buyerOrders : sellerOrders;

    const filterOrdersByStatus = (orders: any[], filter: StatusFilter): any[] => {
        if (filter === 'all') return orders;
        return orders.filter(order => {
            const status = getStatusNum(order);
            switch (filter) {
                case 'rfq': return status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING;
                case 'pending_feed': return status === ORDER_STATUS.MATCHED || status === ORDER_STATUS.WAITING_INITIAL_FEED;
                case 'live': return status === ORDER_STATUS.LIVE || status === ORDER_STATUS.WAITING_FINAL_FEED;
                case 'settlement': return status === ORDER_STATUS.PENDING_SETTLEMENT || status === ORDER_STATUS.ARBITRATION;
                case 'history': return status === ORDER_STATUS.SETTLED || status === ORDER_STATUS.LIQUIDATED || status === ORDER_STATUS.CANCELLED;
                default: return true;
            }
        });
    };

    const activeOrders = filterOrdersByStatus(allOrders, statusFilter);

    const formatAmount = (val: any) => {
        if (typeof val === 'bigint') return formatUSDTAmount(val);
        const num = parseFloat(String(val || '0'));
        if (num >= 1e6) return `$${(num / 1e6).toFixed(1)}M`;
        return `$${num.toLocaleString()}`;
    };

    const getDirectionStr = (direction: any): string => {
        if (typeof direction === 'string') return direction;
        return Number(direction) === 0 ? 'CALL' : 'PUT';
    };

    const getExpiryCountdown = (timestamp: any) => {
        const now = Math.floor(Date.now() / 1000);
        const ts = typeof timestamp === 'bigint' ? Number(timestamp) : (typeof timestamp === 'number' ? timestamp : 0);
        const diff = ts - now;
        if (diff <= 0) return '已到期';
        const days = Math.floor(diff / 86400);
        const hours = Math.floor((diff % 86400) / 3600);
        if (days > 0) return `${days}日 ${hours}时`;
        return `${hours}时`;
    };

    const calculateSettlementPnL = (order: any): { pnl: number; buyerProfit: number; sellerProfit: number; status: 'profit' | 'loss' | 'neutral' } => {
        const notional = Number(formatUnits(BigInt(order.notionalUSDT || 0), 18));
        const strikePrice = Number(formatUnits(BigInt(order.strikePrice || 0), 18));
        const lastFeedPrice = Number(formatUnits(BigInt(order.lastFeedPrice || 0), 18));
        const currentMargin = Number(formatUnits(BigInt(order.currentMargin || 0), 18));
        const premium = Number(formatUnits(BigInt(order.premiumAmount || 0), 18));
        const direction = Number(order.direction || 0);

        if (strikePrice === 0 || lastFeedPrice === 0) {
            return { pnl: 0, buyerProfit: 0, sellerProfit: 0, status: 'neutral' };
        }

        let rawPnL = 0;
        if (direction === 0) {
            rawPnL = ((lastFeedPrice - strikePrice) / strikePrice) * notional;
        } else {
            rawPnL = ((strikePrice - lastFeedPrice) / strikePrice) * notional;
        }

        const buyerProfit = rawPnL > 0 ? Math.min(rawPnL, currentMargin) : 0;
        const sellerProfit = premium - buyerProfit;

        return {
            pnl: rawPnL,
            buyerProfit,
            sellerProfit,
            status: rawPnL > 0 ? 'profit' : rawPnL < 0 ? 'loss' : 'neutral'
        };
    };

    const calculatePnL = (order: any) => {
        const settlement = calculateSettlementPnL(order);
        const pnl = viewMode === 'buyer' ? settlement.buyerProfit : settlement.sellerProfit;
        return pnl >= 0 ? `+${pnl.toFixed(2)}` : `-${Math.abs(pnl).toFixed(2)}`;
    };

    const getPnLColor = (order: any) => {
        const settlement = calculateSettlementPnL(order);
        const pnl = viewMode === 'buyer' ? settlement.buyerProfit : settlement.sellerProfit;
        return pnl >= 0 ? 'text-emerald-500' : 'text-rose-500';
    };

    const getStatusNum = (order: any): number => {
        const status = order.status;
        if (typeof status === 'number') return status;
        if (typeof status === 'bigint') return Number(status);
        const statusMap: Record<string, number> = {
            'RFQ_CREATED': 0, 'QUOTING': 1, 'MATCHED': 2, 'WAITING_INITIAL_FEED': 3,
            'LIVE': 4, 'WAITING_FINAL_FEED': 5, 'PENDING_SETTLEMENT': 6, 'ARBITRATION': 7,
            'SETTLED': 8, 'LIQUIDATED': 9, 'CANCELLED': 10,
        };
        return statusMap[String(status).toUpperCase()] ?? -1;
    };

    const getStatusLabel = (order: any): string => {
        const num = getStatusNum(order);
        const labels: Record<number, string> = {
            0: '询价中', 1: '报价中', 2: '已匹配', 3: '等待期初预言', 4: '持仓运作中',
            5: '等待期末预言', 6: '待结算', 7: '仲裁争执中', 8: '已完结', 9: '已强平', 10: '已撤销'
        };
        return labels[num] || '未知网络态';
    };

    const getExerciseEnabledTime = (order: any): number => {
        const matchedAt = Number(order.matchedAt || 0);
        const exerciseDelay = Number(order.exerciseDelay || 0); 
        const DAY_SECONDS = 24 * 60 * 60;
        return matchedAt + (exerciseDelay * DAY_SECONDS);
    };

    const isExerciseDelayMet = (order: any): boolean => {
        if (!order.matchedAt || Number(order.matchedAt) === 0) return false;
        const now = Math.floor(Date.now() / 1000);
        return now >= getExerciseEnabledTime(order);
    };

    const getTplusXCountdown = (order: any): string => {
        const exerciseEnabledTime = getExerciseEnabledTime(order);
        const now = Math.floor(Date.now() / 1000);
        if (now >= exerciseEnabledTime) return '限期许可达成';
        const remaining = exerciseEnabledTime - now;
        const hours = Math.floor(remaining / 3600);
        return `T+${order.exerciseDelay}: 冷置 ${hours}小时`;
    };

    const canExercise = (order: any) => getStatusNum(order) === ORDER_STATUS.LIVE && isExerciseDelayMet(order);
    const canSettle = (order: any) => getStatusNum(order) === ORDER_STATUS.PENDING_SETTLEMENT && Number(order.lastFeedPrice || 0) > 0;
    const canArbitrate = (order: any) => getStatusNum(order) === ORDER_STATUS.PENDING_SETTLEMENT;
    const canAddMargin = (order: any) => getStatusNum(order) === ORDER_STATUS.LIVE;
    const canWithdraw = (order: any) => getStatusNum(order) === ORDER_STATUS.LIVE;
    const canInitiateFeed = (order: any) => getStatusNum(order) === ORDER_STATUS.MATCHED;

    const getMarginHealthPercent = (order: any): number => {
        const notional = typeof order.notionalUSDT === 'bigint' ? Number(formatUnits(order.notionalUSDT, 18)) : Number(order.notionalUSDT || 0);
        const currentMargin = typeof order.currentMargin === 'bigint' ? Number(formatUnits(order.currentMargin, 18)) : Number(order.currentMargin || 0);
        let minMarginRate = Number(order.minMarginRate || 1000);
        if (minMarginRate < 100) minMarginRate = minMarginRate * 100;

        if (notional === 0 || minMarginRate === 0) return 100;
        const requiredMargin = notional * minMarginRate / 10000;
        if (requiredMargin === 0) return 100;

        return Math.min(200, (currentMargin / requiredMargin) * 100);
    };

    const getMarginHealthStatus = (order: any): 'healthy' | 'warning' | 'danger' => {
        const health = getMarginHealthPercent(order);
        if (health >= 120) return 'healthy';
        if (health >= 80) return 'warning';
        return 'danger';
    };



    const getArbitrationCountdown = (order: any): string | null => {
        if (getStatusNum(order) !== ORDER_STATUS.PENDING_SETTLEMENT) return null;
        const settledAt = Number(order.settledAt || 0);
        const arbitrationWindow = Number(order.arbitrationWindow || 24 * 3600); 
        if (settledAt === 0) return null;
        const deadline = settledAt + arbitrationWindow;
        const now = Math.floor(Date.now() / 1000);
        if (now >= deadline) return '时效流失';
        const remaining = deadline - now;
        const hours = Math.floor(remaining / 3600);
        const minutes = Math.floor((remaining % 3600) / 60);
        return `${hours}时 ${minutes}分`;
    };

    const handleInitiateFeed = async (orderId: number) => {
        const order = [...buyerOrders, ...sellerOrders].find(o => Number(o.orderId) === orderId);
        const feedRule = order ? Number(order.feedRule || 0) : 0;
        if (feedRule === 1) {
            if (!order || !account || order.seller.toLowerCase() !== account.toLowerCase()) {
                showToast('error', '流速控制机制：只有核心签发者可申报首切价');
                return;
            }
            setVbfOrderId(orderId);
            setVbfFeedType(FEED_TYPE.INITIAL); 
            setVbfIsInitial(true);
            setVbfPrice('');
            setVbfEvidence('');
            setVbfModalOpen(true);
            return;
        }

        setTierModalOrderId(orderId);
        setTierModalOpen(true);
        try {
            if (provider) {
                const addresses = getContractAddresses(chainId || 97);
                const feedProtocol = new Contract(
                    addresses.FeedProtocol,
                    ['function getFeedFee(uint8 tier) view returns (uint256)'],
                    await provider.getSigner()
                );
                const fees = await Promise.all([
                    feedProtocol.getFeedFee(FEED_TIER.TIER_5_3),
                    feedProtocol.getFeedFee(FEED_TIER.TIER_7_5),
                    feedProtocol.getFeedFee(FEED_TIER.TIER_10_7),
                ]);
                setFeedFees(fees.map(f => Number(formatUnits(f, 18)).toFixed(2)));
            }
        } catch (err) {}
    };

    const handleConfirmFeed = async (tier: number) => {
        if (tierModalOrderId === null) return;
        const orderId = tierModalOrderId;
        setInitFeedLoading(orderId);
        try {
            await requestFeed(orderId, FEED_TYPE.INITIAL, tier);
            showToast('success', '指令透传成功 — 预言机调度中');
            setFeedRequestedOrders(prev => new Set(prev).add(orderId));
            setRefreshKey(k => k + 1);
            setTierModalOpen(false);
            setTierModalOrderId(null);
        } catch (err: any) {
            showToast('error', `网络中断: ${err?.reason || err?.message || '未知异常'}`);
        } finally {
            setInitFeedLoading(null);
        }
    };

    const handleAction = async (action: () => Promise<any>, actionName: string) => {
        try {
            await action();
            showToast('success', `${actionName} 数据已敲定`);
            setRefreshKey(k => k + 1); 
        } catch (err: any) {
            showToast('error', `${actionName} 被驳回: ${err?.reason || err?.message}`);
        }
    };

    const handleExerciseWithFeed = async (orderId: number | bigint) => {
        const orderIdNum = Number(orderId);
        const order = [...buyerOrders, ...sellerOrders].find(o => Number(o.orderId) === orderIdNum);
        const feedRule = order ? Number(order.feedRule || 0) : 0;
        try {
            showToast('info', '正在上行解约请求...');
            await earlyExercise(orderIdNum);
            showToast('success', '网络已记录解约意向');
            if (feedRule === 1) {
                setVbfOrderId(orderIdNum);
                setVbfFeedType(2); 
                setVbfIsInitial(false);
                setVbfPrice('');
                setVbfEvidence('');
                setVbfModalOpen(true);
            } else {
                showToast('info', '正在自动追回结案清算馈电...');
                await requestFeed(orderIdNum, 2, 0);
            }
            setRefreshKey(k => k + 1);
        } catch (err: any) {
            showToast('error', `权限干涉：${err?.reason || err?.message}`);
        }
    };

    const openMarginModal = (orderId: number, type: 'add' | 'withdraw') => {
        setSelectedOrderId(orderId);
        setMarginModalType(type);
        setMarginAmount('');
        setMarginModalOpen(true);
    };

    const handleMarginSubmit = async () => {
        if (!selectedOrderId || !marginAmount || parseFloat(marginAmount) <= 0) return;
        try {
            if (marginModalType === 'add') {
                await addMargin(selectedOrderId, marginAmount);
                showToast('success', `风控壁垒加固完成: +${marginAmount} USDT`);
            } else {
                await withdrawExcessMargin(selectedOrderId, marginAmount);
                showToast('success', `溢出流通量已回放: ${marginAmount} USDT`);
            }
            setMarginModalOpen(false);
            setRefreshKey(k => k + 1);
        } catch (err: any) {
            showToast('error', `金库异常: ${err?.reason || err?.message}`);
        }
    };

    const openArbitrationModal = (orderId: number) => {
        setArbitrationOrderId(orderId);
        setArbitrationModalOpen(true);
    };

    const handleArbitrationConfirm = async () => {
        if (!arbitrationOrderId) return;
        try {
            await initiateArbitration(arbitrationOrderId);
            showToast('success', '仲裁锁定触发生效，协议已硬制止结算流动。');
            setArbitrationModalOpen(false);
            setRefreshKey(k => k + 1);
        } catch (err: any) {
            showToast('error', `节点越权: ${err?.reason || err?.message}`);
        }
    };

    const handleDynamicFeed = async (orderId: number) => {
        const order = [...buyerOrders, ...sellerOrders].find(o => Number(o.orderId) === orderId);
        const feedRule = order ? Number(order.feedRule || 0) : 0;
        if (feedRule === 1) {
            setVbfOrderId(orderId);
            setVbfFeedType(1); 
            setVbfIsInitial(false);
            setVbfPrice('');
            setVbfEvidence('');
            setVbfModalOpen(true);
            return;
        }
        setDynamicFeedLoading(orderId);
        try {
            await requestFeed(orderId, 1, 0);
            showToast('success', '中场刷新快照已签发');
            setRefreshKey(k => k + 1);
        } catch (err: any) {
            showToast('error', `快照签发失败: ${err?.reason || 'Rate limit'}`);
        } finally {
            setDynamicFeedLoading(null);
        }
    };

    const handleVbfSubmit = async () => {
        if (!vbfOrderId || !vbfPrice || parseFloat(vbfPrice) <= 0) return;
        if (!vbfEvidence.trim()) return showToast('error', '流速基准材料不可为空白');
        try {
            await submitSuggestedPrice(vbfOrderId, vbfPrice, vbfEvidence, vbfFeedType, vbfIsInitial);
            showToast('success', '您的价格基调已上抛对冲网络');
            setVbfModalOpen(false);
            setFeedRequestedOrders(prev => new Set(prev).add(vbfOrderId));
            setRefreshKey(k => k + 1);
        } catch (err: any) {
            showToast('error', `拦截: ${err?.reason || err?.message}`);
        }
    };

    const safeSum = (orders: any[], field: string): number => {
        return orders.reduce((acc, o) => {
            const val = o[field];
            if (typeof val === 'bigint') return acc + usdtToNumber(val);
            if (typeof val === 'number') return acc + val;
            return acc;
        }, 0);
    };

    const totalPnL = activeOrders.reduce((acc, order) => {
        const settlement = calculateSettlementPnL(order);
        const profitNum = viewMode === 'buyer' ? settlement.buyerProfit : settlement.sellerProfit;
        return acc + profitNum;
    }, 0);

    return (
        <div className="max-w-[1280px] mx-auto px-6 py-12 flex flex-col pt-8">
            <PageHeader 
                title={`${viewMode === 'buyer' ? '我的资产买手队列' : '流动性承接作市表'}`}
                description="管控您在 NST 网络的活动期权存续状况、预估潜盈极值并向协议主节点下达强制结算交收要求。"
            />

            <div className="flex flex-col mb-12 border border-white/[0.04] bg-white/[0.01] rounded-2xl p-4">
               <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-4 border-r border-white/[0.04]">
                     <span className="text-[10px] font-bold uppercase text-gray-500 tracking-widest block mb-2">硬绑定在途风险口径</span>
                     <span className="text-xl font-bold text-white tracking-wide">${safeSum(activeOrders, 'notionalUSDT').toLocaleString(undefined, {maximumFractionDigits: 0})}</span>
                  </div>
                  <div className="p-4 border-r border-white/[0.04]">
                     <span className="text-[10px] font-bold uppercase text-gray-500 tracking-widest block mb-2">排队堵塞 / 队列指令</span>
                     <span className="text-xl font-bold text-white tracking-wide">{activeOrders.filter(o => getStatusNum(o) < ORDER_STATUS.LIVE).length} 单</span>
                  </div>
                  <div className="p-4 border-r border-white/[0.04]">
                     <span className="text-[10px] font-bold uppercase text-gray-500 tracking-widest block mb-2">绝对锁定期权储备 (Margin)</span>
                     <span className="text-xl font-bold text-white tracking-wide">${safeSum(activeOrders, 'marginAmount').toLocaleString(undefined, {maximumFractionDigits: 0})}</span>
                  </div>
                  <div className="p-4">
                     <span className="text-[10px] font-bold uppercase text-gray-500 tracking-widest block mb-2">预期清算留底 (Total Est. PnL)</span>
                     <span className={`text-xl font-bold tracking-wide ${totalPnL >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                        {totalPnL >= 0 ? '+' : '-'}${Math.abs(totalPnL).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                     </span>
                  </div>
               </div>
            </div>

            <SectionCard noPadding className="border-white/[0.03]">
                <div className="flex flex-col md:flex-row justify-between items-center bg-white/[0.01] p-4 border-b border-white/[0.04] gap-4">
                    <PillTab 
                        options={[{label: '核心买入 (CALL/PUT)', value: 'buyer'}, {label: '机构做市承接', value: 'seller'}]}
                        activeValue={viewMode}
                        onChange={(v) => setPerspective(v as 'buyer'|'seller')}
                    />

                    <div className="flex gap-2 bg-black p-1.5 rounded-full overflow-x-auto w-full md:w-auto">
                        {[
                            { key: 'all' as StatusFilter, label: '跨域全揽' },
                            { key: 'rfq' as StatusFilter, label: '磋商' },
                            { key: 'pending_feed' as StatusFilter, label: '待价' },
                            { key: 'live' as StatusFilter, label: '活性持仓' },
                            { key: 'settlement' as StatusFilter, label: '仲裁交收' },
                            { key: 'history' as StatusFilter, label: '断桥废弃' },
                        ].map(tab => (
                            <button
                                key={tab.key}
                                onClick={() => setStatusFilter(tab.key)}
                                className={`px-4 py-2 rounded-full text-[10px] font-bold tracking-widest whitespace-nowrap transition-all ${statusFilter === tab.key ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-white hover:bg-white/5'}`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex flex-col divide-y divide-white/[0.03]">
                    {loading ? (
                       <div className="h-64 flex items-center justify-center text-gray-500 text-sm tracking-widest animate-pulse">
                           网络状态同步切片获取中 ...
                       </div>
                    ) : activeOrders.length === 0 ? (
                       <div className="h-64 flex flex-col items-center justify-center text-center">
                           <span className="text-gray-600 block mb-3 text-2xl">⚡</span>
                           <h3 className="text-gray-500 text-sm tracking-widest font-bold">该维度下暂无触发存续痕迹</h3>
                       </div>
                    ) : (
                        activeOrders.map((order, i) => (
                           <div key={i} className="p-6 md:p-8 flex flex-col xl:flex-row xl:items-center gap-6 xl:gap-10 hover:bg-white/[0.01] transition-all">
                               
                               {/* Row Profile */}
                               <div className="flex-1 space-y-5">
                                   <div className="flex items-center flex-wrap gap-3">
                                       <StatusBadge status={getStatusNum(order) >= 4 ? 'success' : getStatusNum(order) === 10 ? 'ghost' : 'default'} customLabel={getStatusLabel(order)} />
                                       {Number(order.feedRule) === 1 && (
                                           <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-sky-500/10 text-sky-400 border border-sky-500/20 uppercase tracking-widest">
                                               基准流速核对机制
                                           </span>
                                       )}
                                       <Link to={`/order/${order.orderId}`} className="text-[11px] font-bold text-emerald-500 hover:text-emerald-400 transition-colors uppercase ml-auto xl:ml-0 font-mono bg-emerald-500/10 px-3 py-1 rounded-full">
                                           溯源 #{order.orderId} →
                                       </Link>
                                   </div>
                                   
                                   <div className="flex items-center gap-4">
                                       <h4 className="text-2xl font-black text-white tracking-wide">{order.underlyingCode || order.underlyingName}</h4>
                                       <div className="flex items-center gap-2 px-3 py-1 rounded-lg bg-white/[0.02] border border-white/5">
                                           <span className={`text-xs font-bold uppercase ${getDirectionStr(order.direction) === 'CALL' ? 'text-emerald-500' : 'text-rose-500'}`}>
                                               {getDirectionStr(order.direction)}
                                           </span>
                                           <span className="text-gray-600">|</span>
                                           <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest">
                                               T+{Number(order.exerciseDelay || 0)}
                                           </span>
                                       </div>
                                   </div>
                                   
                                   <div className="grid grid-cols-2 lg:grid-cols-5 gap-6 pt-2">
                                       <div className="flex flex-col gap-1.5">
                                           <span className="text-[9px] font-bold text-gray-500 uppercase tracking-widest">极值本金流</span>
                                           <span className="text-sm font-bold text-white">{formatAmount(order.notionalUSDT)}</span>
                                       </div>
                                       <div className="flex flex-col gap-1.5">
                                           <span className="text-[9px] font-bold text-gray-500 uppercase tracking-widest">交割碰撞参照</span>
                                           <span className="text-sm font-bold text-gray-300">
                                               {order.strikePrice && Number(order.strikePrice) > 0 ? `$${Number(formatUnits(order.strikePrice, 18)).toLocaleString()}` : (order.refPrice ? `$${order.refPrice}` : '--')}
                                           </span>
                                       </div>
                                       <div className="flex flex-col gap-1.5">
                                           <span className="text-[9px] font-bold text-gray-500 uppercase tracking-widest">末次心跳馈线</span>
                                           <span className="text-sm font-bold text-sky-400">
                                               {order.lastFeedPrice && Number(order.lastFeedPrice) > 0 ? `$${Number(formatUnits(order.lastFeedPrice, 18)).toLocaleString()}` : '--'}
                                           </span>
                                       </div>
                                       <div className="flex flex-col gap-1.5">
                                           <span className="text-[9px] font-bold text-gray-500 uppercase tracking-widest">预支清算时限</span>
                                           <span className="text-sm font-bold text-emerald-500">{getExpiryCountdown(order.expiryTimestamp || 0)}</span>
                                       </div>
                                       <div className="flex flex-col gap-1.5 p-3 -mt-2 -mb-2 bg-white/[0.02] rounded-xl border border-white/5">
                                           <span className="text-[9px] font-bold text-gray-500 uppercase tracking-widest">实际交收盈出</span>
                                           <span className={`text-base font-black ${getPnLColor(order)}`}>{calculatePnL(order)}</span>
                                       </div>
                                   </div>
                               </div>

                               {/* Action Triggers */}
                               <div className="flex flex-col gap-3 min-w-[200px] border-t xl:border-t-0 xl:border-l border-white/[0.04] pt-4 xl:pt-0 xl:pl-8">
                                   
                                   {viewMode === 'seller' && getStatusNum(order) === ORDER_STATUS.LIVE && (
                                       <div className="flex flex-col gap-1 mb-2 bg-white/[0.01] p-3 rounded-lg border border-white/5">
                                            <div className="flex justify-between items-center text-[9px] font-bold text-gray-500 uppercase tracking-widest">
                                                <span>强平风控壁垒量能</span>
                                                <span className={getMarginHealthStatus(order) === 'healthy' ? 'text-emerald-500' : 'text-rose-500'}>
                                                    {getMarginHealthPercent(order).toFixed(0)}%
                                                </span>
                                            </div>
                                            <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden mt-1">
                                                <div 
                                                    className={`h-full rounded-full ${getMarginHealthStatus(order) === 'healthy' ? 'bg-emerald-500' : 'bg-rose-500'}`} 
                                                    style={{ width: `${Math.min(100, getMarginHealthPercent(order))}%` }}
                                                />
                                            </div>
                                       </div>
                                   )}

                                   {getArbitrationCountdown(order) && (
                                       <div className={`p-2 rounded-lg text-center text-[9px] font-bold uppercase tracking-widest border ${getArbitrationCountdown(order) === '时效流失' ? 'bg-gray-500/10 text-gray-500 border-white/5' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'}`}>
                                           仲裁窗口保护: {getArbitrationCountdown(order)}
                                       </div>
                                   )}

                                   {canInitiateFeed(order) && (
                                       feedRequestedOrders.has(Number(order.orderId)) ? (
                                           <div className="w-full py-2.5 bg-sky-500/10 border border-sky-500/20 rounded-lg text-center text-[10px] font-bold text-sky-400 tracking-widest">节点回传中...</div>
                                       ) : (
                                           <ActionButton onClick={() => handleInitiateFeed(Number(order.orderId))} disabled={initFeedLoading === Number(order.orderId) || feedLoading} className="w-full">
                                               {initFeedLoading === Number(order.orderId) ? '···' : '强令快照确认起运'}
                                           </ActionButton>
                                       )
                                   )}

                                   {viewMode === 'buyer' && (
                                       <>
                                           <ActionButton 
                                               onClick={() => handleExerciseWithFeed(order.orderId)} 
                                               disabled={!canExercise(order) || feedLoading} 
                                               variant={!canExercise(order) ? 'ghost' : 'primary'}
                                               className="w-full"
                                           >
                                               {getStatusNum(order) === ORDER_STATUS.LIVE && !isExerciseDelayMet(order) ? getTplusXCountdown(order) : '提前锁收请求'}
                                           </ActionButton>
                                           <ActionButton 
                                               onClick={() => handleAction(() => settleOrder(order.orderId), '终端交割结算')} 
                                               disabled={!canSettle(order)} 
                                               variant={!canSettle(order) ? 'ghost' : 'ghost'}
                                               className="w-full"
                                           >
                                               签发底层交割清算
                                           </ActionButton>
                                       </>
                                   )}
                                   
                                   {viewMode === 'seller' && (
                                       <>
                                           {canAddMargin(order) && (
                                               <div className="flex gap-2">
                                                   <ActionButton onClick={() => openMarginModal(order.orderId, 'add')} className="flex-1">拔高底池</ActionButton>
                                                   <ActionButton onClick={() => handleDynamicFeed(order.orderId)} disabled={dynamicFeedLoading === order.orderId} variant="ghost" className="flex-1 border border-white/20">{dynamicFeedLoading === order.orderId ? '...' : '重溯喂源'}</ActionButton>
                                               </div>
                                           )}
                                           {canWithdraw(order) && (
                                               <ActionButton onClick={() => openMarginModal(order.orderId, 'withdraw')} variant="ghost" className="w-full text-gray-500 hover:text-white">回收超量沉淀资金包</ActionButton>
                                           )}
                                       </>
                                   )}

                                   {canArbitrate(order) && (
                                       <ActionButton onClick={() => openArbitrationModal(order.orderId)} variant="ghost" className="w-full !border-rose-500/30 !text-rose-500 hover:bg-rose-500/10 border">不服从并要求高阶仲裁</ActionButton>
                                   )}
                               </div>
                           </div>
                        ))
                    )}
                </div>
            </SectionCard>


            {/* Modals 统一为标准拟态 */}
            {marginModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
                    <SectionCard title={marginModalType === 'add' ? '追调网络存入担保金' : '超限保证金安全回撤'} className="w-full max-w-md mx-4 animate-in zoom-in-95" noPadding>
                        <div className="p-6">
                            <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-3">目标转移量级 (USDT)</label>
                            <input
                                type="number"
                                value={marginAmount}
                                onChange={(e) => setMarginAmount(e.target.value)}
                                placeholder="绝对资产基数..."
                                className="nst-input w-full p-4 mb-6"
                                autoFocus
                            />
                            <div className="flex gap-3">
                                <ActionButton variant="ghost" onClick={() => setMarginModalOpen(false)} className="flex-1">中置弃约</ActionButton>
                                <ActionButton onClick={handleMarginSubmit} className="flex-1">双信道签名批准交易</ActionButton>
                            </div>
                        </div>
                    </SectionCard>
                </div>
            )}

            {arbitrationModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
                    <SectionCard title={<div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-rose-500 animate-pulse"/>特许仲裁机房切入</div>} className="w-full max-w-md mx-4 animate-in zoom-in-95 !border-rose-500/30" noPadding>
                        <div className="p-6 space-y-6">
                            <div className="bg-rose-500/10 border border-rose-500/20 rounded-xl p-4 text-center">
                                <span className="block text-4xl font-black text-white italic tracking-tighter mb-1">-30 <span className="text-xl text-rose-500">USDT</span></span>
                                <span className="text-[10px] font-bold text-rose-400 uppercase tracking-widest">单次终局申诉燃烧</span>
                            </div>
                            <p className="text-[11px] font-bold text-gray-500 text-center leading-relaxed">
                                强制命令主从网络脱队，指定最高级喂价员穿透清算底层池数据。若原预言机有罪，将返还并重算交收分红边界！
                            </p>
                            <div className="flex gap-3 pt-2">
                                <ActionButton variant="ghost" onClick={() => setArbitrationModalOpen(false)} className="flex-1">妥协接纳</ActionButton>
                                <ActionButton onClick={handleArbitrationConfirm} className="flex-1 !bg-rose-600 hover:!bg-rose-500">签立申诉对赌状</ActionButton>
                            </div>
                        </div>
                    </SectionCard>
                </div>
            )}

            <FeedTierModal
                isOpen={tierModalOpen}
                onClose={() => { setTierModalOpen(false); setTierModalOrderId(null); }}
                onConfirm={handleConfirmFeed}
                loading={initFeedLoading !== null}
                feedFees={feedFees}
            />

            {vbfModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
                    <SectionCard title={<div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-sky-500"/>{vbfFeedType === 0 ? '期初' : vbfFeedType === 1 ? '动态' : '期末'}流量平推核查申报</div>} className="w-full max-w-lg mx-4 animate-in zoom-in-95 !border-sky-500/30" noPadding>
                        <div className="p-6 space-y-6">
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">锚点重分配主见价 (USD)</label>
                                <input
                                    type="number" step="0.01"
                                    value={vbfPrice}
                                    onChange={e => setVbfPrice(e.target.value)}
                                    placeholder="底层确切金额指引"
                                    className="nst-input w-full p-4 font-mono text-xl"
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">不可篡改的公鉴说明溯源口</label>
                                <textarea
                                    value={vbfEvidence}
                                    onChange={e => setVbfEvidence(e.target.value)}
                                    placeholder="如: 纽约时段场外结汇交割单快照"
                                    rows={3}
                                    className="nst-input w-full p-4 resize-none"
                                />
                            </div>
                            <p className="text-[9px] font-bold text-sky-400/50 uppercase tracking-widest bg-sky-500/5 p-3 rounded-lg text-center border border-sky-500/10">
                                此基准若遭核验拒绝，本次对撞挂标将被协议自动视作非法破坏并执行终结。
                            </p>
                            <div className="flex gap-3 pt-2">
                                <ActionButton variant="ghost" onClick={() => setVbfModalOpen(false)} className="flex-1">阻断申报流</ActionButton>
                                <ActionButton onClick={handleVbfSubmit} disabled={vbfLoading || !vbfPrice || !vbfEvidence.trim()} className="flex-1 !bg-sky-600">强制递交给审片组</ActionButton>
                            </div>
                        </div>
                    </SectionCard>
                </div>
            )}
        </div>
    );
}

export default MyOrders;
