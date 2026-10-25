import React, { useState } from '../../frontend/node_modules/react';
import { createRoot } from '../../frontend/node_modules/react-dom/client';
import { QuoteConditionRow, QuoteTradeInfo, QuoteIcon, QuoteCardDetails, QuoteCardToggle } from '../../frontend/src/components/QuoteConditionRow';
import { SectionCard } from '../../frontend/src/components/UI';

function Preview() {
  const [expanded, setExpanded] = useState(!new URLSearchParams(location.search).has('collapsed'));
  const [quoteOpen, setQuoteOpen] = useState(true);
  const [parametersOpen, setParametersOpen] = useState(false);
  const [decision, setDecision] = useState('');
  return <main style={{ maxWidth: 870, margin: '8px auto', padding: '0 12px' }}>
    <h1 className="qa-title">我的订单 → 报价中</h1>
    <nav className="qa-tabs"><span>全部</span><span>询价中</span><b>报价中</b><span>持仓中</span><span>待结算</span><span>仲裁中</span><span>已结算</span><span>历史</span><small>组件测试 · 无链上交易</small></nav>
    <SectionCard className="quote-order-card" action={<QuoteCardToggle expanded={expanded} onToggle={() => setExpanded(!expanded)} />} title={<div className="qa-heading">
      <div><h2 className="text-lg">小步不（7678888）</h2><div className="qa-meta">卖单 212 · #S-00212　期权结构　看涨　报价中　<span style={{ color: '#fb666a' }}>倒计时 09:26</span></div><div className="qa-meta">创建时间 2026/09/23 16:55:23（北京时间 UTC+8）　7678888 · Binance / Coinbase / OKX / Bybit / Kraken · 全球 · #212</div></div>
      <div className="qa-header-actions"><button type="button" onClick={() => setParametersOpen(!parametersOpen)}>查看订单详情</button><button type="button" disabled>取消报价</button><button type="button" disabled>归档历史</button></div>
    </div>}>
      <QuoteCardDetails expanded={expanded} items={[
        { label: '方向', value: '卖出看涨 Call' }, { label: '名义本金', value: '$1,000' },
        { label: '报价时间', value: '2026/09/23 16:58' }, { label: '到期时间', value: '2026/12/22 08:00' },
      ]}>
        <button className="quote-module-bar" aria-expanded={quoteOpen} onClick={() => setQuoteOpen(!quoteOpen)}><span>我方报价（卖方）</span><small>我方报价时间：2026/09/23 16:58 <span className={quoteOpen ? 'quote-caret is-open' : 'quote-caret'}><QuoteIcon name="caret" /></span></small></button>
        <div hidden={!quoteOpen}><QuoteConditionRow title="我的报价 · 报价1" timestamp="2026/09/23 16:58" status={1} items={[
          { label: '开仓费率', value: '5.99%' }, { label: '初始保证金率', value: '10.00%' },
          { label: '结算币种', value: 'USDT' }, { label: '已更改', value: '1项' },
        ]} actions={<button onClick={() => setParametersOpen(!parametersOpen)}>更改参数详情</button>}>
          {parametersOpen && <p className="qa-meta" style={{ marginTop: 8 }}>参数详情 · 已更改 1 项</p>}
        </QuoteConditionRow></div>
        <QuoteTradeInfo collapsible seller="买方已选择成交" status="已接受并锁定" feedStatus="待我方确认" price="65,000.00 CNY" currency="CNY">
          <div className="qa-decision-buttons"><button onClick={() => setDecision('模拟拒绝，未发链上交易')}>拒绝该价格成交</button><button onClick={() => setDecision('模拟确认，未发链上交易')}>接受该价格成交</button></div>
          {decision && <p className="qa-meta">{decision}</p>}
        </QuoteTradeInfo>
      </QuoteCardDetails>
    </SectionCard>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
