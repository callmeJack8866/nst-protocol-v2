import { createElement, useEffect, type ReactNode } from 'react';
import './quoteConditions.css';

export function QuoteIcon({ name }: { name: 'check' | 'reject' | 'caret' }) {
  useEffect(() => {
    void Promise.all([
      import('@phosphor-icons/webcomponents/PhCheckCircle'),
      import('@phosphor-icons/webcomponents/PhXCircle'),
      import('@phosphor-icons/webcomponents/PhCaretDown'),
    ]);
  }, []);
  return createElement(`ph-${name === 'check' ? 'check-circle' : name === 'reject' ? 'x-circle' : 'caret-down'}`, { size: name === 'caret' ? 16 : 22, weight: name === 'caret' ? 'bold' : 'fill', 'aria-hidden': true });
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

export function QuoteTradeInfo({ seller, status, feedStatus, price, currency }: {
  seller: string; status: string; feedStatus: string; price: string; currency: string;
}) {
  return <section className="quote-trade-info" aria-label="成交信息">
    <header><h4>成交信息</h4><span>{seller}</span></header>
    <div className="quote-trade-grid">{[
      { label: '报价状态', value: status }, { label: '喂价状态', value: feedStatus },
      { label: '初始成交价格', value: price || '--' }, { label: '计价币种', value: currency || '--' },
    ].map(item => <div key={item.label}><span>{item.label}</span><strong className={item.label === '报价状态' ? 'quote-accepted' : undefined}>{item.value}</strong></div>)}</div>
  </section>;
}

export function QuoteRecordsGroup({ title, count, collapsed, children }: {
  title: string; count: number; selected?: boolean; collapsed?: boolean; children: ReactNode;
}) {
  if (!count) return null;
  if (collapsed) return <details className="quote-history"><summary>{title === '历史报价' ? '查看已失效报价记录' : title}（{count}）</summary><div>{children}</div></details>;
  return <section className="space-y-2" aria-label={title}>{children}</section>;
}
