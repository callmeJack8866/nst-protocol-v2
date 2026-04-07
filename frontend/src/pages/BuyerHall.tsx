import { useState, useEffect } from 'react';
import { useOptions } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { OrderCard } from '../components/OrderCard';
import { PageHeader, EmptyState, LoadingState, SectionCard, StatCard, PillTab, ActionButton, StatusBadge } from '../components/UI';
import { useNavigate } from 'react-router-dom';
import { usdtToNumber } from '../utils/transformers';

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
  const { account, connect } = useWalletContext();
  const { getAllActiveRFQs, getQuotesForOrder, acceptQuote, isConnected } = useOptions();
  const navigate = useNavigate();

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
    <div className="w-full flex-1 flex flex-col pt-8">
      
      {/* 头部导航与指标区 */}
      <PageHeader 
        title="买方大厅" 
        description="向全网发配带有自定义参数的标的资产询价单 (RFQ)，并比对做市商返回的接单流。"
        action={
          <ActionButton onClick={() => navigate('/create-rfq')}>
            + 创建期权询价
          </ActionButton>
        }
      />

      <SectionCard className="mb-8 font-mono">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
          <StatCard 
              label="网内待响应询价" 
              value={loading ? '--' : rfqs.length} 
              highlight
          />
          <StatCard 
              label="全量流通池市值" 
              value={'--'} // Derived or backend value reserved
          />
        </div>
      </SectionCard>

      <div className="space-y-6">
        {/* 检索流与过滤器 */}
        <div className="flex flex-col xl:flex-row justify-between items-center gap-6 pb-6 border-b border-white/[0.04]">
          <div className="relative w-full xl:w-[380px]">
            <input
              type="text"
              placeholder="检索资产名称、代码..."
              className="nst-input pl-11 pr-4 py-3 text-sm"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
            <svg className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <PillTab 
              options={[
                { label: '所有市场', value: 'ALL' },
                { label: '美股', value: 'US' },
                { label: '加密资产', value: 'CRYPTO' }
              ]}
              activeValue={filter}
              onChange={setFilter}
            />
            <PillTab 
              options={[
                { label: '全部方向', value: 'ALL' },
                { label: '看涨 (CALL)', value: 'CALL' },
                { label: '看跌 (PUT)', value: 'PUT' }
              ]}
              activeValue={directionFilter}
              onChange={setDirectionFilter}
            />
          </div>
        </div>

        {/* 列表区 */}
        <div className="min-h-[400px]">
          {!isConnected ? (
            <EmptyState 
              icon={<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>}
              title="应用核心已冻结" 
              message="请连接主要 Web3 钱包以启动流动性捕获查询。"
              action={<ActionButton onClick={() => connect()} className="mt-6">连接安全钱包</ActionButton>}
            />
          ) : loading ? (
            <LoadingState text="正在索引区块链节点询单网络..." />
          ) : (
            <div className="grid grid-cols-1 gap-6">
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
                  actionLabel="检阅并响应报价"
                />
              ))}
              {filteredRFQs.length === 0 && (
                <EmptyState 
                  title="未发现流通性线索" 
                  message="当前条件组合匹配为空，或者网络暂处于非活跃期。请释放部分过滤阀值重新扫描。"
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* 报价确认层弹窗 (Trade Confirmation Modal) */}
      {showQuotesModal && selectedRFQ && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-6 bg-[#000000CC] backdrop-blur-md animate-in fade-in duration-200">
          <SectionCard className="w-full max-w-4xl shadow-2xl overflow-hidden relative border-white/10" noPadding onClick={(e: any) => e.stopPropagation()}>
            
            {/* Header */}
            <div className="flex items-center justify-between p-6 md:p-8 border-b border-white/[0.04]">
                <div>
                  <h3 className="text-xl md:text-2xl font-bold text-white tracking-wide">核准承接报价</h3>
                  <p className="text-xs text-gray-500 mt-2 font-mono uppercase tracking-widest">{selectedRFQ.underlyingName} · 单位号 #{selectedRFQ.orderId}</p>
                </div>
                <button 
                  onClick={() => setShowQuotesModal(false)} 
                  className="w-10 h-10 rounded-full bg-white/[0.02] border border-white/[0.05] flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  ✕
                </button>
            </div>

            <div className="p-6 md:p-8">
                {/* Quote Context */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-6 mb-8 bg-white/[0.01] p-6 rounded-2xl border border-dashed border-white/[0.04]">
                  <StatCard label="定点方向" value={getDirectionStr(selectedRFQ.direction).toUpperCase()} highlight={getDirectionStr(selectedRFQ.direction).toUpperCase() === 'CALL'} />
                  <StatCard label="基础保证面值" value={`$${usdtToNumber(selectedRFQ.notionalUSDT).toLocaleString()}`} />
                  <StatCard label="期权费上阀" value={`${(selectedRFQ.maxPremiumRate / 100).toFixed(2)}%`} />
                  <StatCard label="标记触发价" value={`$${selectedRFQ.refPrice}`} className="opacity-80" />
                </div>

                {/* Received Quotes Table/List */}
                <div className="space-y-4 max-h-[40vh] overflow-y-auto pr-2 custom-scrollbar">
                  {loadingQuotes ? (
                    <LoadingState text="做市商询流握手中..." />
                  ) : quotes.length === 0 ? (
                    <EmptyState title="队列挂起" message="系统处于挂起状态，尚未侦察到有效对冲做市商针对这笔 RFQ 的返回指令。" />
                  ) : quotes.map(quote => {
                    const now = Math.floor(Date.now() / 1000);
                    const remaining = quote.expiresAt - now;
                    const isExpired = remaining <= 0;
                    const isUrgent = remaining > 0 && remaining < 600;

                    const formatRemaining = () => {
                      if (isExpired) return '已失效 (TIMEOUT)';
                      const mins = Math.floor(remaining / 60);
                      const secs = remaining % 60;
                      return mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`;
                    };

                    return (
                      <div key={quote.quoteId} className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 p-5 rounded-2xl border border-white/[0.03] bg-white/[0.01] hover:bg-white/[0.03] transition-colors">
                        <div className="flex flex-col">
                          <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-2">执行机构地址 (MM/Node)</span>
                          <span className="text-sm font-bold text-gray-300 font-mono tracking-tight">{quote.seller.slice(0, 8)}...{quote.seller.slice(-8)}</span>
                        </div>

                        <div className="flex items-center gap-6 md:gap-10 w-full md:w-auto">
                          <div className="flex flex-col">
                            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-2">要约存续生命</span>
                            <StatusBadge 
                                status={isExpired ? "EXPIRED" : isUrgent ? "ACTIVE" : "PENDING QUOTE"} 
                                customLabel={formatRemaining()} 
                            />
                          </div>

                          <div className="flex flex-col text-right">
                            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1.5">机构卖方要求费率</span>
                            <span className="text-xl font-bold text-emerald-400">{(quote.premiumRate / 100).toFixed(2)}%</span>
                          </div>

                          <ActionButton
                            onClick={() => handleAccept(quote)}
                            disabled={isAccepting || acceptSuccess || isExpired}
                            variant={isExpired ? "ghost" : "primary"}
                            className="w-[140px]"
                          >
                            {isExpired ? '锁定解除' : isAccepting ? '签署指令中...' : acceptSuccess ? '缔结成功 ✔' : '授权资金并成交'}
                          </ActionButton>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {acceptError && (
                  <div className="mt-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-bold text-center">
                    {acceptError}
                  </div>
                )}
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}

export default BuyerHall;
