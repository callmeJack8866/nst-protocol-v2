import type { ReactNode } from 'react';
import './HallOrderCard.css';

type HallOrderField = {
  label: string;
  value: string;
  highlight?: boolean;
};

export default function HallOrderCard({
  title, structure, direction, status, full = false, quoted = false,
  metadata, createdAt, summary, countdown, fields, requirement, actions, children,
}: {
  title: string;
  structure: string;
  direction: string;
  status: string;
  full?: boolean;
  quoted?: boolean;
  metadata: string;
  createdAt: string;
  summary: string;
  countdown: string;
  fields: (HallOrderField | null)[];
  requirement: string;
  actions: ReactNode;
  children?: ReactNode;
}) {
  return (
    <article className="nst-card hall-order-card">
      <div className="hall-order-card__body">
        <header className="hall-order-card__header">
          <div className="hall-order-card__identity">
            <div className="hall-order-card__title-row">
              <h3>{title}</h3>
              <span className="hall-order-card__pill border-sky-400/30 bg-sky-400/10 text-sky-300">{structure}</span>
              <span className="hall-order-card__pill border-emerald-400/30 bg-emerald-400/10 text-emerald-300">{direction}</span>
              <span className={`hall-order-card__pill ${full ? 'border-slate-400/30 bg-slate-400/10 text-slate-300' : 'border-amber-400/35 bg-amber-400/10 text-amber-300'}`}>{status}</span>
              {quoted && <span className="hall-order-card__pill border-primary/35 bg-primary/10 text-primary">我已报价</span>}
            </div>
            <p className="hall-order-card__meta">{metadata}</p>
          </div>
          <div className="hall-order-card__timing">
            <div className="hall-order-card__summary">
              <span>{summary}</span><span className="text-rose-400">倒计时 {countdown}</span>
            </div>
            <p className="hall-order-card__meta">创建时间 {createdAt}（北京时间 UTC+8）</p>
          </div>
        </header>
        <dl className="hall-order-card__fields">
          {fields.map((field, index) => field ? (
            <div key={field.label} className={`hall-order-card__field ${field.highlight ? 'hall-order-card__field--highlight' : ''}`}>
              <dt>{field.label}</dt><dd>{field.value}</dd>
            </div>
          ) : <div key={index} className="hall-order-card__spacer" aria-hidden="true" />)}
        </dl>
        {children}
        <footer className="hall-order-card__footer">
          <p className="hall-order-card__requirement"><span>卖方要求</span><strong>{requirement}</strong></p>
          <div className="hall-order-card__actions">{actions}</div>
        </footer>
      </div>
    </article>
  );
}
