import React, { useState } from '../../frontend/node_modules/react';
import { createRoot } from '../../frontend/node_modules/react-dom/client';
import { QuoteConditionRow, QuoteTradeInfo, QuoteIcon } from '../../frontend/src/components/QuoteConditionRow';
import { SectionCard } from '../../frontend/src/components/UI';

function Preview() {
  const params = new URLSearchParams(location.search);
  const seller = params.get('view') === 'seller';
  const [statuses, setStatuses] = useState(params.has('pending') ? [0, 0] : [2, 1]);
  const [expanded, setExpanded] = useState(true);
  const [details, setDetails] = useState(-1);
  const change = (index: number, status: number) => setStatuses(previous => previous.map((s, i) => i === index ? status : s));
  return <main style={{ maxWidth: 840, margin: '8px auto', padding: '0 12px' }}>
    <h1 className="qa-title">我的订单 → {seller ? '报价中' : '询价中'}</h1>
    <nav className="qa-tabs"><span>全部</span><b>{seller ? '报价中' : '询价中'}</b><span>持仓中</span><span>待结算</span><span>仲裁中</span><span>已结算</span><span>历史</span><small>组件交互测试 · 无链上交易</small></nav>
    <SectionCard className="quote-order-card" title={<div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
      <div><h2 className="text-lg">小步不（7678888）</h2><div className="qa-meta">{seller ? '卖单' : '买单'} 212 · #{seller ? 'S' : 'B'}-00212　　期权结构　看涨　询价中　报价容量 2/5　<span style={{ color: '#fb666a' }}>倒计时 09:26</span></div><div className="qa-meta">创建时间 2026/09/23 16:55:23（北京时间 UTC+8）　7678888 · Binance / Coinbase / OKX / Bybit / Kraken · 全球 · #212</div></div>
      <button type="button" onClick={() => setDetails(details === 99 ? -1 : 99)}>查看订单详情</button>
    </div>}>
      <div style={{ display: 'grid', gap: 8 }}>
        <button className="quote-module-bar" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><span>{seller ? '我的报价' : '卖方报价（2/5）'}</span><small>{expanded ? '收起报价记录' : '展开报价记录'}<QuoteIcon name="caret" /></small></button>
        {expanded && statuses.map((status, index) => <QuoteConditionRow key={index} title={`${seller ? '我的报价' : `卖方${index ? 'B' : 'A'}`} · 报价${index + 1}`} timestamp={`2026/09/23 ${index ? '16:58:42' : '16:56:14'}`} status={status} items={[
          { label: '开仓费率', value: `${index ? '3.20' : '3.00'}%` }, { label: '初始保证金率', value: `${index ? '12.00' : '10.00'}%` }, { label: '已更改', value: `${index + 1}项` },
        ]} actions={<><button onClick={() => setDetails(details === index ? -1 : index)}>查看更改参数</button>{!seller && <><button disabled={status !== 0} onClick={() => change(index, 2)}>拒绝报价条件</button><button disabled={status !== 0 || statuses.includes(1)} onClick={() => change(index, 1)}>接受报价条件</button></>}</>}>
          {details === index && <p className="qa-meta" style={{ marginTop: 12 }}>完整参数详情 · 已更改 {index + 1} 项</p>}
        </QuoteConditionRow>)}
        {expanded && statuses.includes(1) && <QuoteTradeInfo seller={`${seller ? '我的报价' : '卖方B'} · 报价${statuses.indexOf(1) + 1}`} status="已接受并锁定" feedStatus="等待喂价" price="" currency="CNY" />}
        {details === 99 && <p className="qa-meta">订单详情：名义本金 100 USDT；标的计价 CNY。</p>}
      </div>
    </SectionCard>
    <div className="qa-meta" style={{ marginTop: 8 }}>验证入口：<a href="/?pending=1">未处理报价</a> · <a href="/?view=seller">卖方同款模块</a> · <a href="/">接受/拒绝结果</a></div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
