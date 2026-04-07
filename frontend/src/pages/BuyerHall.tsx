import { useState, useEffect } from 'react';
import { useOptions } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { OrderCard } from '../components/OrderCard';
import { PageHeader, EmptyState, LoadingState, MetricItem as UIMetricItem } from '../components/UI';
import { Link } from 'react-router-dom';
import { usdtToNumber } from '../utils/transformers';
import { useTranslation } from 'react-i18next';

interface RFQOrder {
  orderId: number;
  buyer: string;
  underlyingName: string;
  underlyingCode: string;
  market: string;
  country: string;
  refPrice: string;
  direction: string;
  notionalUSDT: bigint;
  maxPremiumRate: number;
  expiryTimestamp: number;
  status: string;
  createdAt: number;
}

interface Quote {
  quoteId: number;
  orderId: number;
  seller: string;
  sellerType: number;
  premiumRate: number;
  premiumAmount: bigint;
  marginRate: number;
  marginAmount: bigint;
  liquidationRule: number;
  consecutiveDays: number;
  dailyLimitPercent: number;
  createdAt: number;
  expiresAt: number;
  status: number;
}

export function BuyerHall() {
  const { t: _t } = useTranslation();
  const { account, connect } = useWalletContext();
  const { getAllActiveRFQs, getQuotesForOrder, acceptQuote, isConnected } = useOptions();
  const [filter, setFilter] = useState('ALL');
  const [directionFilter, setDirectionFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [rfqs, setRfqs] = useState<RFQOrder[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal & Logic State
  const [showQuotesModal, setShowQuotesModal] = useState(false);
  const [selectedRFQ, setSelectedRFQ] = useState<RFQOrder | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  const [acceptError, setAcceptError] = useState('');
  const [acceptSuccess, setAcceptSuccess] = useState(false);
  const [isAccepting, setIsAccepting] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const data = await getAllActiveRFQs();
        setRfqs(data);
      } catch (err) { console.error(err); }
      finally { setLoading(false); }
    };
    if (isConnected) fetchData(); else setLoading(false);
  }, [getAllActiveRFQs, isConnected]);

  const handleAccept = async (quote: Quote) => {
    if (!selectedRFQ) return;
    setAcceptError('');
    setIsAccepting(true);
    try {
      await acceptQuote(quote.quoteId, quote.premiumAmount, selectedRFQ.notionalUSDT);
      setAcceptSuccess(true);
      setTimeout(() => {
        setShowQuotesModal(false);
        setAcceptSuccess(false);
        getAllActiveRFQs().then(data => setRfqs(data));
      }, 2000);
    } catch (err: any) {
      setAcceptError(err.message || '交易失败：请检查钱包授权或询价单状态');
    }
    finally { setIsAccepting(false); }
  };

  const getDirectionStr = (direction: any): string => {
    if (typeof direction === 'string') return direction;
    return Number(direction) === 0 ? 'CALL' : 'PUT';
  };

  const filteredRFQs = rfqs.filter((rfq) => {
    if (filter !== 'ALL' && !rfq.market.toUpperCase().includes(filter) && !rfq.country.toUpperCase().includes(filter)) return false;
    if (directionFilter !== 'ALL' && getDirectionStr(rfq.direction).toUpperCase() !== directionFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return rfq.underlyingName.toLowerCase().includes(q) || rfq.underlyingCode.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-10 md:py-16">
      
      {/* 头部导航与指标区 */}
      <PageHeader 
        title="买方大厅" 
        description="获取并检索实时做市商的流动性覆盖，或向全网发布您的高定期权询价。"
        action={
          <div className="flex items-center gap-6">
            <div className="hidden md:flex items-center space-x-8 px-6 py-4 obsidian-glass rounded-2xl">
              <UIMetricItem label="活跃询价单" value={loading ? '--' : rfqs.length} className="items-center" />
            </div>
            <Link to="/create-rfq" className="btn-gold py-4 px-8 tracking-widest text-[11px]">
              + 创建新询价
            </Link>
          </div>
        }
      />

      <div className="space-y-8 mt-12">
        {/* 检索流与过滤器 */}
        <div className="flex flex-col xl:flex-row justify-between items-center gap-6 pb-6 border-b border-white/[0.04]">
          <div className="relative w-full xl:w-[380px]">
            <input
              type="text"
              placeholder="检索资产名称、代码..."
              className="obsidian-input pl-11 pr-4 py-3.5 text-sm"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
            <svg className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex bg-white/[0.02] border border-white/5 p-1 rounded-xl">
              {[
                { label: '所有市场', value: 'ALL' },
                { label: '美股', value: 'US' },
                { label: 'A股/港股', value: 'CN' },
                { label: '加密资产', value: 'CRYPTO' }
              ].map(m => (
                <button
                  key={m.value}
                  onClick={() => setFilter(m.value)}
                  className={`px-4 py-1.5 rounded-lg text-[11px] font-bold tracking-wider transition-colors ${filter === m.value ? 'bg-white/10 text-white shadow-sm' : 'text-gray-500 hover:text-gray-300'}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="flex bg-white/[0.02] border border-white/5 p-1 rounded-xl">
              {[
                { label: '全部方向', value: 'ALL' },
                { label: '看涨 (CALL)', value: 'CALL' },
                { label: '看跌 (PUT)', value: 'PUT' }
              ].map(d => (
                <button
                  key={d.value}
                  onClick={() => setDirectionFilter(d.value)}
                  className={`px-4 py-1.5 rounded-lg text-[11px] font-bold tracking-wider transition-colors ${directionFilter === d.value ? 'bg-white/10 text-white shadow-sm' : 'text-gray-500 hover:text-gray-300'}`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 列表区 */}
        <div className="min-h-[400px]">
          {!isConnected ? (
            <EmptyState 
              icon={<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>}
              title="未连接钱包" 
              message="请连接钱包以查看实时询价单和做市商报价。"
              action={<button onClick={() => connect()} className="btn-gold mt-6 tracking-widest text-[11px]">连接钱包</button>}
            />
          ) : loading ? (
            <LoadingState text="正在加载询价数据..." />
          ) : (
            <div className="grid grid-cols-1 gap-4">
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
                    sellerType: 'Open Market',
                    refPrice: rfq.refPrice,
                    createdAt: rfq.createdAt
                  }}
                  onAction={rfq.buyer.toLowerCase() === account?.toLowerCase() && (rfq.status === 'QUOTING' || rfq.status === 'RFQ_CREATED') ? async (id) => {
                    setSelectedRFQ(rfq);
                    setShowQuotesModal(true);
                    setLoadingQuotes(true);
                    try {
                      const q = await getQuotesForOrder(id);
                      setQuotes(q.filter((item: any) => item.status === 0)); // Only show pending quotes
                    } finally { setLoadingQuotes(false); }
                  } : undefined}
                  actionLabel="查看最新报价"
                />
              ))}
              {filteredRFQs.length === 0 && (
                <EmptyState 
                  title="无可匹配记录" 
                  message="当前筛选条件下没有待处理的询价单。您可以放宽筛选条件或发布新的询价。"
                />
              )}
            </div>
          )}
        </div>
      </div>

      <div className="h-24" />

      {/* 报价确认层弹窗 (Trade Confirmation Modal) */}
      {showQuotesModal && selectedRFQ && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-6 bg-black/60 backdrop-blur-md animate-in fade-in duration-300">
          <div className="w-full max-w-4xl obsidian-glass rounded-2xl md:rounded-3xl p-6 md:p-10 shadow-2xl overflow-hidden relative" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between mb-8 pb-6 border-b border-white/[0.04]">
                <div>
                  <h3 className="text-xl md:text-2xl font-black text-white tracking-tight">确认做市商报价</h3>
                  <p className="text-xs text-gray-500 mt-1.5 uppercase tracking-widest">{selectedRFQ.underlyingName} · 单号 #{selectedRFQ.orderId}</p>
                </div>
                <button 
                  onClick={() => setShowQuotesModal(false)} 
                  className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  ✕
                </button>
            </div>

            {/* Quote Context */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6 mb-10 bg-white/[0.01] p-6 rounded-2xl border border-dashed border-white/[0.05]">
              <UIMetricItem label="标的方向" value={getDirectionStr(selectedRFQ.direction).toUpperCase()} highlight={getDirectionStr(selectedRFQ.direction).toUpperCase() === 'CALL'} />
              <UIMetricItem label="名义本金 (USDT)" value={`$${usdtToNumber(selectedRFQ.notionalUSDT).toLocaleString()}`} />
              <UIMetricItem label="最高费率" value={`${(selectedRFQ.maxPremiumRate / 100).toFixed(2)}%`} />
              <UIMetricItem label="参考价" value={`$${selectedRFQ.refPrice}`} className="opacity-80" />
            </div>

            {/* Received Quotes Table/List */}
            <div className="space-y-4 max-h-[40vh] overflow-y-auto pr-2 custom-scrollbar">
              {loadingQuotes ? (
                <LoadingState text="正在获取报价..." />
              ) : quotes.length === 0 ? (
                <EmptyState title="暂无报价" message="尚未有做市商响应该询价单，请耐心等待。" />
              ) : quotes.map(quote => {
                const now = Math.floor(Date.now() / 1000);
                const remaining = quote.expiresAt - now;
                const isExpired = remaining <= 0;
                const isUrgent = remaining > 0 && remaining < 600;

                const formatRemaining = () => {
                  if (isExpired) return '已超期';
                  const mins = Math.floor(remaining / 60);
                  const secs = remaining % 60;
                  return mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`;
                };

                return (
                  <div key={quote.quoteId} className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 p-5 rounded-2xl border border-white/5 bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/10 transition-colors">
                    <div className="flex flex-col">
                      <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">做市商 (MM) 地址</span>
                      <span className="text-sm font-bold text-gray-300 font-mono tracking-tight">{quote.seller.slice(0, 8)}...{quote.seller.slice(-8)}</span>
                    </div>

                    <div className="flex items-center gap-6 md:gap-10 w-full md:w-auto">
                      <div className="flex flex-col">
                        <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">报价有效期</span>
                        <span className={`text-xs font-bold tracking-widest px-2 py-0.5 rounded border ${isExpired ? 'text-red-500 border-red-500/20 bg-red-500/10' : isUrgent ? 'text-amber-500 border-amber-500/30 bg-amber-500/10 animate-pulse' : 'text-emerald-500 border-emerald-500/20 bg-emerald-500/10'}`}>
                          {formatRemaining()}
                        </span>
                      </div>

                      <div className="flex flex-col text-right">
                        <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">期权费报价</span>
                        <span className="text-lg font-black text-gold-500">{(quote.premiumRate / 100).toFixed(2)}%</span>
                      </div>

                      <button
                        onClick={() => handleAccept(quote)}
                        disabled={isAccepting || acceptSuccess || isExpired}
                        className={`min-w-[120px] py-3 rounded-xl text-[11px] font-black tracking-widest transition-all ${isExpired ? 'bg-white/5 text-gray-600 border border-white/5 cursor-not-allowed' : isAccepting ? 'bg-obsidian-800 text-gray-400 cursor-wait' : acceptSuccess ? 'bg-emerald-500/20 text-emerald-500 border-emerald-500/40' : 'btn-gold'}`}
                      >
                        {isExpired ? '已失效' : isAccepting ? '提交上链中...' : acceptSuccess ? '缔结成功 ✔' : '同意接单'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {acceptError && (
              <div className="mt-6 p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-bold text-center">
                {acceptError}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default BuyerHall;
