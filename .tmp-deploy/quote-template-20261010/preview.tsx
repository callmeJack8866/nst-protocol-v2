import React, { useState } from '../../frontend/node_modules/react';
import { createRoot } from '../../frontend/node_modules/react-dom/client';
import { QuoteOrderHeading } from '../../frontend/src/components/QuoteOrderHeading';
import { QuoteConditionRow, QuoteTradeInfo, QuoteIcon, QuoteCardToggle, QuoteCardDetails, QuoteSellerTerms, QuoteRecordsGroup } from '../../frontend/src/components/QuoteConditionRow';
import { SectionCard, PillTab, ActionButton } from '../../frontend/src/components/UI';

function Preview() {
  const query = new URLSearchParams(location.search);
  const [view, setView] = useState(query.get('view') === 'seller' ? 'quote' : 'inquiry');
  const seller = view === 'quote';
  const [statuses, setStatuses] = useState(query.has('pending') ? [0, 0] : [2, 1]);
  const [master, setMaster] = useState(true), [own, setOwn] = useState(true), [rows, setRows] = useState(true);
  const [detail, setDetail] = useState('');
  const change = (index: number, status: number) => setStatuses(previous => previous.map((value, i) => i === index ? status : value));
  const accepted = statuses.indexOf(1);
  const quoteCapacity = statuses.filter(status => status === 0 || status === 1).length;
  const tabs = ['全部', '询价中', '报价中', '持仓中', '待结算', '仲裁中', '已结算', '历史'].map((label, i) => ({ label, value: ['all','inquiry','quote','live','settlement','arbitration','settled','history'][i], count: [0,1,1,2,0,0,0,4][i] }));
  const actions = <>
    <button onClick={() => setDetail(detail === 'order' ? '' : 'order')} className="relative rounded-full border border-primary/50 bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">查看订单详情</button>
    <button className="rounded-full border border-border bg-secondary/40 px-4 py-2 text-sm" onClick={() => setDetail('cancel')}>{seller ? '取消报价' : '取消询价'}</button>
    <button className="rounded-full border border-primary/50 bg-primary px-4 py-2 text-sm text-primary-foreground" onClick={() => setDetail('archive')}>归档历史</button>
    {seller ? <QuoteCardToggle expanded={master} onToggle={() => setMaster(!master)} /> : null}
  </>;
  const trade = <QuoteTradeInfo collapsible={seller} seller={seller ? '买方已选择成交' : `卖方B · 报价${accepted + 1}`} status="已接受并锁定"
    feedStatus={seller ? '待我方确认' : '等待喂价'} price={seller ? '65,000.00 RMB' : ''} currency={seller ? 'RMB' : ''}
    currencyLabel={seller ? '标的币种' : '计价币种'} priceSource={seller ? 'Feed 协议' : undefined} priceTimestamp="2026/09/23 17:02:18">
    {seller ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><ActionButton variant="ghost" onClick={() => setDetail('seller-reject')}>拒绝该价格成交</ActionButton><ActionButton onClick={() => setDetail('seller-accept')}>接受该价格成交</ActionButton></div> : null}
  </QuoteTradeInfo>;
  return <>
    <main className={`my-orders-template preview-root ${seller ? 'preview-seller' : 'preview-buyer'}`}>
      <div className="sticky rounded-2xl border border-border/80 bg-background/95 px-3 py-3"><h1 className="text-2xl font-bold">我的订单 → {seller ? '报价中' : '询价中'}</h1></div>
      <SectionCard className="my-orders-filter-card"><div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><PillTab options={tabs} activeValue={view} onChange={value => { if (value === 'inquiry' || value === 'quote') setView(value); }} className="my-orders-status-tabs" /><ActionButton variant="ghost" onClick={() => setDetail('refresh')}>刷新订单</ActionButton></div></SectionCard>
      <div className="space-y-4"><div className="min-w-0 space-y-4 my-orders-card-list"><SectionCard className="quote-order-card" title={<QuoteOrderHeading title="小步不（7678888）" number="买单 212 · #B-00212"
        tags={<><span className="rounded-full border border-sky-400/35 bg-sky-400/10 px-2 py-1 text-sky-300">买单</span><span>期权结构</span><span>｜</span><span>看涨</span><span className="rounded-full border border-amber-400/35 bg-amber-400/10 px-2 py-1 text-amber-300">{seller ? '报价中' : '询价中'}</span>{!seller && <span>报价容量 {quoteCapacity}/5</span>}<span className="text-rose-400">倒计时 09:26</span></>}
        created="创建时间 2026/09/23 16:55:23（北京时间 UTC+8）" market="7678888 · Binance / Coinbase / OKX / Bybit / Kraken · 全球 · #212" actions={actions} />}>
        <div className="space-y-4">
        {seller ? <QuoteCardDetails expanded={master} items={[{label:'方向',value:'卖出看涨 Call'},{label:'名义本金',value:'$1,000'},{label:'报价时间',value:'2026/09/23 16:58'},{label:'到期时间',value:'2026/12/22 08:00'}]}>
          <button className="quote-module-bar" aria-expanded={own} onClick={() => setOwn(!own)}><span className="quote-own-heading">我方报价（卖方）<small>我方报价时间：2026/09/23 16:58</small></span><small><span className="quote-own-decision">买方已处理 · 选择成交</span><QuoteIcon name="caret" /></small></button>
          {own ? <QuoteSellerTerms items={[{label:'卖方报价开仓费率',value:'5.99%'},{label:'卖方初始保证金率',value:'10.00%'},{label:'结算币种',value:'USDT'},{label:'已更改',value:'1项'}]} action={<button onClick={() => setDetail(detail === 'terms' ? '' : 'terms')}>更改参数详情</button>} /> : null}
          {trade}
        </QuoteCardDetails> : <>
          <button className="quote-module-bar" aria-expanded={rows} onClick={() => setRows(!rows)}><span>卖方报价（{quoteCapacity}/5）</span><small>查看已失效报价记录<QuoteIcon name="caret" /></small></button>
          {rows ? <div className="space-y-3"><QuoteRecordsGroup title="报价记录" count={statuses.length}>{statuses.map((status,index) => <QuoteConditionRow key={index} title={`卖方${index ? 'B' : 'A'} · 报价${index + 1}`} timestamp={index ? '2026/09/23 16:58:42' : '2026/09/23 16:56:14'} status={status}
            items={[{label:'开仓费率',value:index ? '3.20%' : '3.00%'},{label:'初始保证金率',value:index ? '12.00%' : '10.00%'},{label:'已更改',value:`${index + 1}项`}]}
            actions={<><button onClick={() => setDetail(`quote-${index}`)}>查看更改参数</button><button disabled={status !== 0} onClick={() => change(index,2)}>拒绝报价条件</button><button disabled={status !== 0 || accepted >= 0} onClick={() => change(index,1)}>接受报价条件</button></>} />)}</QuoteRecordsGroup>{accepted >= 0 ? trade : null}</div> : null}
        </>}
        </div>
      </SectionCard></div></div>
    </main>
    <aside className="preview-tools" aria-label="组件预览工具"><a href="/?pending=1">未处理报价</a> · <a href="/?view=seller">报价中</a> · <a href="/">询价中</a><p>组件交互预览，不连接钱包、不提交链上交易。</p>{detail && <div role="status">{detail === 'terms' ? '参数详情：我方开仓费率 5.99%；初始保证金率 10%。' : `预览操作：${detail}`}</div>}</aside>
  </>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
