import { useState, useEffect } from 'react';
import { useOptions } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { OrderCard } from '../components/OrderCard';
import { PageHeader, EmptyState, LoadingState, MetricItem as UIMetricItem } from '../components/UI';
import { Link } from 'react-router-dom';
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
  { value: 0, label: '无自动强平', desc: '到期前无干预' },
  { value: 1, label: '连续单边触发', desc: '到达指定天数强平' },
  { value: 2, label: '价格暴涨/暴跌', desc: '超过极值阈值强平' },
];

export function SellerHall() {
  const { connect } = useWalletContext();
  const { getAllActiveRFQs, submitQuote, isConnected } = useOptions();
  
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
      setSubmitError(err.message || '提交报价失败：请检查质押额度配比或合约状态'); 
    }
    finally { setIsSubmitting(false); }
  };

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-10 md:py-16">
      {/* Header与挂载公共组件 */}
      <PageHeader 
        title="卖方大厅" 
        description="作为流动性做市商 (MM)，您可在此筛选全网期权买方的询价单，提供报价承保并赚取期权收益。"
        action={
          <div className="flex items-center gap-6">
            <div className="hidden md:flex items-center space-x-8 px-6 py-4 obsidian-glass rounded-2xl">
              <UIMetricItem label="待承接单" value={loading ? '--' : filteredRFQs.length} className="items-center" />
            </div>
            <Link to="/create-seller-order" className="btn-gold py-4 px-8 tracking-widest text-[11px]">
              + 发布卖方限价单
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
                { label: '看涨单 (CALL)', value: 'CALL' },
                { label: '看跌单 (PUT)', value: 'PUT' }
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

        {/* 市场列表与状态隔离 */}
        <div className="min-h-[400px]">
          {!isConnected ? (
            <EmptyState 
              icon={<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>}
              title="未连接钱包" 
              message="请连接钱包以查看当前可承接的买方询价单。"
              action={<button onClick={() => connect()} className="btn-gold mt-6 tracking-widest text-[11px]">连接钱包</button>}
            />
          ) : loading ? (
            <LoadingState text="正在加载询价数据..." />
          ) : (
            <div className="grid grid-cols-1 gap-4">
              <div className="flex items-center justify-between px-2 mb-2">
                <h2 className="text-[10px] font-black text-gray-700 uppercase tracking-[0.4em] italic">活跃请求流 ({filteredRFQs.length})</h2>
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
                  actionLabel="制定报价"
                />
              ))}
              {filteredRFQs.length === 0 && (
                <EmptyState 
                  title="无带单信号" 
                  message="当前筛选过滤下无待承接的活跃 RFQ 请求，您可以清空搜索条件或稍后再试。"
                />
              )}
            </div>
          )}
        </div>
      </div>

      <div className="h-24" />

      {/* Quote Formulation Modal / 报价工作流表单 */}
      {showQuoteModal && selectedRFQ && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-6 bg-black/60 backdrop-blur-md animate-in fade-in duration-300">
          <div className="w-full max-w-3xl obsidian-glass rounded-2xl md:rounded-3xl p-6 md:p-10 shadow-2xl overflow-hidden relative" onClick={(e) => e.stopPropagation()}>
            
            {/* Header */}
            <div className="flex items-center justify-between mb-8 pb-6 border-b border-white/[0.04]">
              <div>
                <h3 className="text-xl md:text-2xl font-black text-white tracking-tight">制定期权承接报价</h3>
                <p className="text-xs text-gray-500 mt-1.5 uppercase tracking-widest">{selectedRFQ.underlyingName} · 单号 #{selectedRFQ.orderId}</p>
              </div>
              <button 
                onClick={() => setShowQuoteModal(false)} 
                className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Step 1: Base Parameters (View Only) */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6 mb-8 bg-white/[0.01] p-6 rounded-2xl border border-dashed border-white/[0.05]">
              <UIMetricItem label="核准本金" value={`$${usdtToNumber(selectedRFQ.notionalUSDT).toLocaleString()}`} />
              <UIMetricItem label="标的方向" value={getDirectionStr(selectedRFQ.direction).toUpperCase()} highlight={getDirectionStr(selectedRFQ.direction).toUpperCase() === 'CALL'} />
              <UIMetricItem label="买方限价" value={`${(selectedRFQ.maxPremiumRate / 100).toFixed(2)}%`} className="opacity-80" />
              <UIMetricItem label="触发基准点" value={`$${selectedRFQ.refPrice}`} className="opacity-80" />
            </div>

            {/* Step 2: Rate Configurations */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
              <div className="space-y-3">
                <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest pl-1">收割期权费率 (%)</label>
                <input 
                  type="text" 
                  className="obsidian-input w-full md:text-lg font-black text-gold-500" 
                  value={quoteForm.premiumRate} 
                  onChange={e => setQuoteForm({ ...quoteForm, premiumRate: e.target.value })} 
                />
              </div>
              <div className="space-y-3">
                <div className="flex items-center justify-between pl-1">
                  <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest">提供质押率 (%)</label>
                  {selectedRFQ && <span className="text-[10px] font-bold text-gray-600">质押物: {(usdtToNumber(selectedRFQ.notionalUSDT) * parseFloat(quoteForm.marginRate || '0') / 100).toLocaleString()} USDT</span>}
                </div>
                <input 
                  type="text" 
                  className="obsidian-input w-full md:text-lg font-black text-white" 
                  value={quoteForm.marginRate} 
                  onChange={e => setQuoteForm({ ...quoteForm, marginRate: e.target.value })} 
                />
              </div>
            </div>

            {/* Step 3: Risk Rule Adjustments */}
            <div className="space-y-4 mb-10 pb-8 border-b border-white/[0.04]">
              <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest pl-1">自动清算保护阀门 (Risk Lock)</label>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {LIQUIDATION_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setQuoteForm({ ...quoteForm, liquidationRule: opt.value })}
                    className={`p-4 rounded-2xl border transition-all text-left ${quoteForm.liquidationRule === opt.value
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500 shadow-[inset_0_0_15px_rgba(16,185,129,0.05)]'
                      : 'bg-white/[0.02] border-white/5 text-gray-500 hover:border-white/10 hover:bg-white/[0.04]'
                      }`}
                  >
                    <p className="text-[13px] font-black tracking-wide">{opt.label}</p>
                    <p className={`text-[10px] mt-1 font-bold ${quoteForm.liquidationRule === opt.value ? 'opacity-80' : 'opacity-40'}`}>{opt.desc}</p>
                  </button>
                ))}
              </div>

              {quoteForm.liquidationRule === 1 && (
                <div className="flex items-center gap-4 mt-3 p-4 bg-white/[0.02] rounded-xl border border-white/5 animate-in slide-in-from-top-2 duration-200">
                  <span className="text-[11px] font-black text-gray-500 uppercase tracking-widest">设定连续触发天数:</span>
                  <select
                    className="bg-transparent text-sm font-black text-white focus:outline-none custom-select"
                    value={quoteForm.consecutiveDays}
                    onChange={e => setQuoteForm({ ...quoteForm, consecutiveDays: Number(e.target.value) })}
                  >
                    {[2, 3, 4, 5].map(n => <option key={n} value={n} className="bg-obsidian-900">{n} 天 (Sessions)</option>)}
                  </select>
                </div>
              )}
              {quoteForm.liquidationRule === 2 && (
                <div className="flex items-center gap-4 mt-3 p-4 bg-white/[0.02] rounded-xl border border-white/5 animate-in slide-in-from-top-2 duration-200">
                  <span className="text-[11px] font-black text-gray-500 uppercase tracking-widest">强平突破阈值:</span>
                  <select
                    className="bg-transparent text-sm font-black text-white focus:outline-none custom-select"
                    value={quoteForm.dailyLimitPercent}
                    onChange={e => setQuoteForm({ ...quoteForm, dailyLimitPercent: Number(e.target.value) })}
                  >
                    {[5, 10, 15, 20].map(n => <option key={n} value={n} className="bg-obsidian-900">{n}% 幅度 (Surge)</option>)}
                  </select>
                </div>
              )}
            </div>

            {/* Error / Success Messaging */}
            {submitError && (
              <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-bold text-center">
                {submitError}
              </div>
            )}
            {submitSuccess && (
              <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 text-xs font-bold text-center">
                成功上送做市价单至协议核心节点
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <button 
                onClick={() => setShowQuoteModal(false)} 
                className="py-4 rounded-xl text-xs font-black tracking-widest text-gray-500 hover:text-white transition-all border border-white/5 bg-white/[0.02] hover:bg-white/[0.05]"
              >
                放弃撰写
              </button>
              <button
                onClick={handleSubmitQuote}
                disabled={isSubmitting || submitSuccess}
                className={`py-4 rounded-xl text-xs font-black tracking-widest transition-all ${isSubmitting || submitSuccess ? 'bg-white/5 text-gray-600 cursor-not-allowed border border-white/5' : 'btn-gold shadow-lg shadow-gold-500/20'}`}
              >
                {isSubmitting ? '区块链验证中...' : submitSuccess ? '上链成功 ✔' : '签名并发布报价单'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SellerHall;
