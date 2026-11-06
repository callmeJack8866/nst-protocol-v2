import type { ReactNode } from 'react';

export function QuoteOrderHeading({ title, number, tags, created, market, actions }: {
  title: ReactNode; number: ReactNode; tags: ReactNode; created: ReactNode; market: ReactNode; actions: ReactNode;
}) {
  return <div className="quote-template-heading">
    <div className="quote-template-title">{title}</div>
    <div className="quote-template-tags"><span>{number}</span>{tags}</div>
    <div className="quote-template-meta"><span>{created}</span><span>{market}</span></div>
    <div className="quote-template-actions">{actions}</div>
  </div>;
}
