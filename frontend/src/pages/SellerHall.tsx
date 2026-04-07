import { useState, useEffect } from 'react';
import { useOptions } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { OrderCard } from '../components/OrderCard';
import { PageHeader, EmptyState, LoadingState, SectionCard, StatCard, PillTab, ActionButton } from '../components/UI';
import { useNavigate } from 'react-router-dom';
import { usdtToNumber } from '../utils/transformers';

// Safe direction conversion
const getDirectionStr = (direction: any): string => {
  if (typeof direction === 'string') return direction;
  return Number(direction) === 0 ? 'CALL' : 'PUT';
};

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

// Structured Liquidation Rules mapping
const LIQUIDATION_OPTIONS = [
  { value: 0, label: '无自动强平阀门', desc: '到期前无智能合约干预' },
  { value: 1, label: '单边极值天数触发', desc: '到达连续亏损天数强平' },
  { value: 2, label: '价格瀑布跌幅保护', desc: '超过极值阈值自动清算' },
];

export function SellerHall() {
  const { connect } = useWalletContext();
  const { getAllActiveRFQs, submitQuote, isConnected } = useOptions();
  const navigate = useNavigate();
  
  const [filter, setFilter] = useState('ALL');
  const [directionFilter, setDirectionFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [rfqs, setRfqs] = useState<RFQOrder[]>([]);
  const [loading, setLoading] = useState(true);

  // Quote Workflow Form State
  const [showQuoteModal, setShowQuoteModal] = useState(false);
  const [selectedRFQ, setSelectedRFQ] = useState<RFQOrder | null>(null);
  const [quoteForm, setQuoteForm] = useState({
    premiumRate: '6.5',
    marginRate: '15',
    liquidationRule: 0,
    consecutiveDays: 3,
    dailyLimitPercent: 10,
  });
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const data = await getAllActiveRFQs();
        setRfqs(data);
      } finally { setLoading(false); }
    };
    if (isConnected) fetchData(); else setLoading(false);
  }, [getAllActiveRFQs, isConnected]);

  const filteredRFQs = rfqs.filter(r => {
    if (filter !== 'ALL' && !r.market.toUpperCase().includes(filter) && !r.country.toUpperCase().includes(filter)) return false;
    if (directionFilter !== 'ALL' && getDirectionStr(r.direction).toUpperCase() !== directionFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return r.underlyingName.toLowerCase().includes(q) || r.underlyingCode.toLowerCase().includes(q);
    }
    return true;
  });

  const handleOpenQuoteModal = (rfq: RFQOrder) => {
    setSelectedRFQ(rfq);
    setQuoteForm({
      premiumRate: (rfq.maxPremiumRate / 100).toFixed(2),
      marginRate: '15',
      liquidationRule: 0,
      consecutiveDays: 3,
      dailyLimitPercent: 10,
    });
    setSubmitError('');
    setSubmitSuccess(false);
    setShowQuoteModal(true);
  };

  const handleSubmitQuote = async () => {
    if (!selectedRFQ) return;
    setIsSubmitting(true);
    setSubmitError('');
    try {
      await submitQuote({
        orderId: selectedRFQ.orderId,
        premiumRate: Math.floor(parseFloat(quoteForm.premiumRate) * 100),
        marginRate: Math.floor(parseFloat(quoteForm.marginRate) * 100),
        liquidationRule: quoteForm.liquidationRule,
        consecutiveDays: quoteForm.consecutiveDays,
        dailyLimitPercent: quoteForm.dailyLimitPercent,
        notionalUSDT: selectedRFQ.notionalUSDT,
      });
      setSubmitSuccess(true);
      setTimeout(() => {
        setShowQuoteModal(false);
        getAllActiveRFQs().then(data => setRfqs(data));
      }, 1500);
    } catch (err: any) { 
      setSubmitError(err.message || '指令验证失败：缺乏有效流动性凭证或网络拥堵'); 
    }
    finally { setIsSubmitting(false); }
  };

  return (
    <div className="w-full flex-1 flex flex-col pt-8">
      {/* Header与挂载公共组件 */}
      <PageHeader 
        title="做市商大厅" 
        description="作为系统授权流动性提供商 (LP/MM)，扫描买方的避险询价流，根据收益偏好制定您的承接报价和锁仓阀值。"
        action={
          <ActionButton onClick={() => navigate('/create-seller-order')}>
            + 广播定向卖单
          </ActionButton>
        }
      />

      <SectionCard className="mb-8 font-mono">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
          <StatCard 
              label="全网未响应买单池" 
              value={loading ? '--' : filteredRFQs.length} 
              highlight
          />
          <StatCard 
              label="预测年化 APR 中枢" 
              value={'18.5%'} // Reserved derived view
          />
        </div>
      </SectionCard>

      <div className="space-y-6">
        {/* 检索流与过滤器 */}
        <div className="flex flex-col xl:flex-row justify-between items-center gap-6 pb-6 border-b border-white/[0.04]">
          <div className="relative w-full xl:w-[380px]">
            <input 
              type="text" 
              placeholder="通过代码、标的缩写检索目标..." 
              className="nst-input pl-11 pr-4 py-3 text-sm" 
              value={searchQuery} 
              onChange={e => setSearchQuery(e.target.value)} 
            />
            <svg className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <PillTab 
              options={[
                { label: '全局市场路由', value: 'ALL' },
                { label: '美股通道', value: 'US' },
                { label: '加密标的', value: 'CRYPTO' }
              ]}
              activeValue={filter}
              onChange={setFilter}
            />
            <PillTab 
              options={[
                { label: '多空聚合', value: 'ALL' },
                { label: '认购供给 (CALL)', value: 'CALL' },
                { label: '认沽供给 (PUT)', value: 'PUT' }
              ]}
              activeValue={directionFilter}
              onChange={setDirectionFilter}
            />
          </div>
        </div>

        {/* 市场列表与状态隔离 */}
        <div className="min-h-[400px]">
          {!isConnected ? (
            <EmptyState 
              icon={<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>}
              title="网络节点离线" 
              message="系统无法寻址有效 RPC 地址，请链接可信执行加密钱包。"
              action={<ActionButton onClick={() => connect()} className="mt-6">连接安全钱包</ActionButton>}
            />
          ) : loading ? (
            <LoadingState text="解析买方队列与链上订单簿..." />
          ) : (
            <div className="grid grid-cols-1 gap-6">
              <div className="flex items-center justify-between px-2 mb-2">
                <h2 className="text-[10px] font-bold text-emerald-500/80 uppercase tracking-widest flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  流动性请求探测 ({filteredRFQs.length})
                </h2>
              </div>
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
                    sellerType: 'Market LP',
                    refPrice: rfq.refPrice,
                    createdAt: rfq.createdAt
                  }}
                  onAction={() => handleOpenQuoteModal(rfq)}
                  actionLabel="响应定报价"
                />
              ))}
              {filteredRFQs.length === 0 && (
                <EmptyState 
                  title="节点静默" 
                  message="当前的偏好过滤条件未能捕获有效承接单。系统将持续抛出并侦听底层广播。"
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Quote Formulation Modal / 报价工作流表单 */}
      {showQuoteModal && selectedRFQ && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-6 bg-[#000000CC] backdrop-blur-md animate-in fade-in duration-200">
          <SectionCard className="w-full max-w-3xl shadow-2xl overflow-hidden relative border-white/10" noPadding onClick={(e: any) => e.stopPropagation()}>
            
            {/* Header */}
            <div className="flex items-center justify-between p-6 md:p-8 border-b border-white/[0.04]">
              <div>
                <h3 className="text-xl md:text-2xl font-bold text-white tracking-wide">协议对赌承接终端</h3>
                <p className="text-xs text-gray-500 mt-2 font-mono uppercase tracking-widest">{selectedRFQ.underlyingName} · 单位号 #{selectedRFQ.orderId}</p>
              </div>
              <button 
                onClick={() => setShowQuoteModal(false)} 
                className="w-10 h-10 rounded-full bg-white/[0.02] border border-white/[0.05] flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="p-6 md:p-8">
              {/* Step 1: Base Parameters (View Only) */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-6 mb-8 bg-white/[0.01] p-6 rounded-2xl border border-dashed border-white/[0.04]">
                <StatCard label="保护面值 (USDT)" value={`$${usdtToNumber(selectedRFQ.notionalUSDT).toLocaleString()}`} />
                <StatCard label="定点池" value={getDirectionStr(selectedRFQ.direction).toUpperCase()} highlight={getDirectionStr(selectedRFQ.direction).toUpperCase() === 'CALL'} />
                <StatCard label="买方阀值上限" value={`${(selectedRFQ.maxPremiumRate / 100).toFixed(2)}%`} className="opacity-80" />
                <StatCard label="锁定标的锚" value={`$${selectedRFQ.refPrice}`} className="opacity-80" />
              </div>

              {/* Step 2: Rate Configurations */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                <div className="space-y-3">
                  <label className="text-[10px] font-bold text-gray-500 uppercase tracking-widest pl-1">配置收取期权费率 (%)</label>
                  <input 
                    type="text" 
                    className="nst-input md:text-lg font-bold text-emerald-400" 
                    value={quoteForm.premiumRate} 
                    onChange={e => setQuoteForm({ ...quoteForm, premiumRate: e.target.value })} 
                  />
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between pl-1">
                    <label className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">设定保障金配额比率 (%)</label>
                    {selectedRFQ && <span className="text-[10px] font-bold text-emerald-500/80">折算锁定: ${(usdtToNumber(selectedRFQ.notionalUSDT) * parseFloat(quoteForm.marginRate || '0') / 100).toLocaleString('en-US', {maximumFractionDigits:0})} USDT</span>}
                  </div>
                  <input 
                    type="text" 
                    className="nst-input md:text-lg font-bold text-white" 
                    value={quoteForm.marginRate} 
                    onChange={e => setQuoteForm({ ...quoteForm, marginRate: e.target.value })} 
                  />
                </div>
              </div>

              {/* Step 3: Risk Rule Adjustments */}
              <div className="space-y-4 mb-10 pb-8 border-b border-white/[0.04]">
                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-widest pl-1">硬路由：安全强平控制 (Risk Locks)</label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {LIQUIDATION_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setQuoteForm({ ...quoteForm, liquidationRule: opt.value })}
                      className={`p-5 rounded-2xl border transition-all text-left ${quoteForm.liquidationRule === opt.value
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : 'bg-white/[0.02] border-white/5 text-gray-500 hover:border-white/10 hover:bg-white/[0.04]'
                        }`}
                    >
                      <p className="text-[13px] font-bold tracking-wide mb-1">{opt.label}</p>
                      <p className={`text-[10px] font-bold ${quoteForm.liquidationRule === opt.value ? 'text-emerald-500/60' : 'opacity-40'}`}>{opt.desc}</p>
                    </button>
                  ))}
                </div>

                {quoteForm.liquidationRule === 1 && (
                  <div className="flex items-center gap-4 mt-4 p-5 bg-white/[0.02] rounded-2xl border border-white/5 animate-in slide-in-from-top-2 duration-200">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">设定连续触发日限:</span>
                    <select
                      className="bg-transparent text-sm font-bold text-white focus:outline-none custom-select border-b border-white/20 pb-1"
                      value={quoteForm.consecutiveDays}
                      onChange={e => setQuoteForm({ ...quoteForm, consecutiveDays: Number(e.target.value) })}
                    >
                      {[2, 3, 4, 5].map(n => <option key={n} value={n} className="bg-[#141A23]">{n} 交易周期 / 天</option>)}
                    </select>
                  </div>
                )}
                {quoteForm.liquidationRule === 2 && (
                  <div className="flex items-center gap-4 mt-4 p-5 bg-white/[0.02] rounded-2xl border border-white/5 animate-in slide-in-from-top-2 duration-200">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">设定强平瀑布阈值:</span>
                    <select
                      className="bg-transparent text-sm font-bold text-white focus:outline-none custom-select border-b border-white/20 pb-1"
                      value={quoteForm.dailyLimitPercent}
                      onChange={e => setQuoteForm({ ...quoteForm, dailyLimitPercent: Number(e.target.value) })}
                    >
                      {[5, 10, 15, 20].map(n => <option key={n} value={n} className="bg-[#141A23]">{n}% 偏离幅度</option>)}
                    </select>
                  </div>
                )}
              </div>

              {/* Error / Success Messaging */}
              {submitError && (
                <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-bold text-center">
                  {submitError}
                </div>
              )}
              {submitSuccess && (
                <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-bold text-center">
                  交易向量上链成功，等待网络敲定块
                </div>
              )}

              <div className="flex items-center justify-end gap-4 mt-8">
                <ActionButton 
                  variant="ghost"
                  onClick={() => setShowQuoteModal(false)}
                >
                  放弃指令
                </ActionButton>
                <ActionButton
                  onClick={handleSubmitQuote}
                  disabled={isSubmitting || submitSuccess}
                  className="min-w-[160px]"
                >
                  {isSubmitting ? '区块广播中...' : submitSuccess ? '部署成功 ✔' : '上链并部署资金单'}
                </ActionButton>
              </div>
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}

export default SellerHall;
