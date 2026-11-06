import { createElement, useEffect, useState, type ReactNode } from 'react';
import './quoteConditions.css';

export function QuoteIcon({ name }: { name: 'check' | 'reject' | 'caret' | 'dot' }) {
  useEffect(() => {
    void Promise.all([
      import('@phosphor-icons/webcomponents/PhCheckCircle'),
      import('@phosphor-icons/webcomponents/PhXCircle'),
      import('@phosphor-icons/webcomponents/PhCaretDown'),
      import('@phosphor-icons/webcomponents/PhCircle'),
    ]);
  }, []);
  return createElement(`ph-${name === 'check' ? 'check-circle' : name === 'reject' ? 'x-circle' : name === 'dot' ? 'circle' : 'caret-down'}`, { size: name === 'dot' ? 8 : name === 'caret' ? 16 : 22, weight: name === 'caret' ? 'bold' : 'fill', 'aria-hidden': true });
}

// Only the quote's confirmed on-chain status determines the decision badge.
// Pending, expired, cancelled and sibling-lock states are not accept/reject decisions.
export function QuoteDecisionStatus({ status }: { status: number }) {
  return <div className="quote-decision" aria-label="报价处理结果" aria-live="polite">
    {status === 1 || status === 2 ? <span className={status === 1 ? 'quote-accepted' : 'quote-rejected'}>
      <QuoteIcon name={status === 1 ? 'check' : 'reject'} />
      {status === 1 ? '已接受 · 已锁定' : '已拒绝 · 已失效'}
    </span> : null}
  </div>;
}

export function QuoteConditionRow({ title, timestamp, status, items, actions, children }: {
  title: string; timestamp: string; status: number;
  items: { label: string; value: ReactNode }[]; actions: ReactNode; children?: ReactNode;
}) {
  return <article className={`quote-condition-row${status === 1 ? ' is-selected' : ''}`}>
    <h4>{title}</h4><div className="quote-timestamp">报价时间 {timestamp}</div>
    <div className="quote-condition-content">
      <div className="quote-condition-metrics">{items.map(item => <div key={item.label}>
        <span>{item.label.replace('卖方报价', '').replace('卖方初始', '初始')}</span>
        <strong className={item.label === '已更改' ? 'quote-accepted' : undefined}>{item.value}</strong>
      </div>)}</div>
      <div className="quote-condition-actions">{actions}</div>
      <QuoteDecisionStatus status={status} />
    </div>
    {children}
  </article>;
}

export function QuoteTradeInfo({ seller, status, feedStatus, price, currency, currencyLabel = '计价币种', priceSource, priceTimestamp, collapsible = false, children }: {
  seller: string; status: string; feedStatus: string; price: string; currency: string; currencyLabel?: string;
  priceSource?: string; priceTimestamp?: string; collapsible?: boolean; children?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(true);
  const withoutUnit = currency && price.endsWith(` ${currency}`) ? price.slice(0, -currency.length - 1) : price;
  const numeric = withoutUnit.replace(/,/g, '');
  const formattedPrice = /^\d+(\.\d+)?$/.test(numeric) ? Number(numeric).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 }) : withoutUnit;
  const waiting = /等待|待我方|待卖方/.test(feedStatus);
  return <section className="quote-trade-info" aria-label="成交信息">
    {collapsible ? <button type="button" className="quote-module-bar quote-trade-toggle" aria-label={expanded ? '收起成交信息' : '展开成交信息'} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span className="quote-trade-title">成交信息<span>{seller}</span></span><span className={expanded ? 'quote-caret is-open' : 'quote-caret'}><QuoteIcon name="caret" /></span>
    </button> : <header><h4>成交信息</h4><span>{seller}</span></header>}
    <div className="quote-trade-content" hidden={collapsible && !expanded}>
    <div className="quote-trade-grid">{[
      { label: '报价状态', value: status }, { label: '喂价状态', value: feedStatus },
      { label: '初始成交价格', value: formattedPrice || '--' }, { label: currencyLabel, value: currency || '--' },
    ].map(item => <div key={item.label}><span>{item.label}</span><strong className={item.label === '报价状态' ? 'quote-accepted' : item.label === '喂价状态' && waiting ? 'quote-feed-waiting' : undefined}>
      {item.label === '喂价状态' && waiting ? <QuoteIcon name="dot" /> : null}{item.value}
    </strong>{item.label === '初始成交价格' && price && priceSource ? <small className="quote-price-provenance">来源：{priceSource}<br />喂价时间：{priceTimestamp || '--'}</small> : null}</div>)}</div>
    {children ? <div className="quote-trade-actions">{children}</div> : null}
    </div>
  </section>;
}

export function QuoteSellerTerms({ items, action }: { items: { label: string; value: ReactNode }[]; action: ReactNode }) {
  return <div className="quote-seller-terms">
    <div className="quote-condition-metrics">{items.map(item => <div key={item.label}>
      <span>{item.label.replace('卖方报价', '我方').replace('卖方初始', '我方初始')}</span>
      <strong className={item.label === '已更改' ? 'quote-accepted' : undefined}>{item.value}</strong>
    </div>)}</div><div className="quote-condition-actions">{action}</div>
  </div>;
}

export function QuoteCardToggle({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  return <button type="button" className="quote-card-toggle" aria-label={expanded ? '收起报价模块' : '展开报价模块'} aria-expanded={expanded} onClick={(event) => { event.stopPropagation(); onToggle(); }}>
    <span className={expanded ? 'quote-caret is-open' : 'quote-caret'}><QuoteIcon name="caret" /></span>
  </button>;
}

export function QuoteCardDetails({ expanded, items, children }: {
  expanded: boolean; items: { label: string; value: ReactNode }[]; children: ReactNode;
}) {
  return <section className="quote-card-details" aria-label="报价订单模块">
    <div className="quote-card-summary">{items.map(item => <div key={item.label}><span>{item.label}</span><strong>{item.value}</strong></div>)}</div>
    <div className="quote-card-expanded" hidden={!expanded}>{children}</div>
  </section>;
}

export function QuoteRecordsGroup({ title, count, collapsed, children }: {
  title: string; count: number; selected?: boolean; collapsed?: boolean; children: ReactNode;
}) {
  if (!count) return null;
  if (collapsed) return <details className="quote-history"><summary>{title === '历史报价' ? '查看已失效报价记录' : title}（{count}）</summary><div>{children}</div></details>;
  return <section className="space-y-2" aria-label={title}>{children}</section>;
}
