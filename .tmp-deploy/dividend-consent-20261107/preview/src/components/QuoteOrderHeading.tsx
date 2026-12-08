import type { ReactNode } from 'react';

export function QuoteOrderTag({ tone, children, title }: {
  tone: 'buyer' | 'seller' | 'structure' | 'call' | 'put' | 'status';
  children: ReactNode;
  title?: string;
}) {
  return <span className={`quote-core-tag quote-core-tag--${tone}`} title={title}>{children}</span>;
}

export function QuoteOrderHeading({ title, number, tags, created, market, actions }: {
  title: ReactNode; number: ReactNode; tags: ReactNode; created: ReactNode; market: ReactNode; actions: ReactNode;
}) {
  return <div className="quote-template-heading">
    <div className="quote-template-title">{title}</div>
    <div className="quote-template-tags"><span className="quote-template-number">{number}</span>{tags}</div>
    <div className="quote-template-meta"><span>{created}</span><span>{market}</span></div>
    <div className="quote-template-actions">{actions}</div>
  </div>;
}
