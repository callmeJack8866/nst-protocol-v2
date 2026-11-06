import React from 'react';

export const SectionCard = ({
  children,
  className = '',
  title,
  action,
  noPadding = false,
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  title?: React.ReactNode;
  action?: React.ReactNode;
  noPadding?: boolean;
  onClick?: (e: React.MouseEvent) => void;
}) => (
  <div className={`nst-card overflow-hidden rounded-xl ${className}`} onClick={onClick}>
    {(title || action) && (
      <div className="flex items-center justify-between gap-3 border-b border-border/80 p-4 sm:p-6">
        <div className="min-w-0 text-base font-semibold leading-6 text-foreground">{title}</div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
    )}
    <div className={noPadding ? '' : title || action ? 'p-4 pt-0 sm:p-6 sm:pt-0' : 'p-4 sm:p-6'}>{children}</div>
  </div>
);

export const DataTable = ({
  headers,
  children,
  className = '',
}: {
  headers: React.ReactNode[];
  children: React.ReactNode;
  className?: string;
}) => (
  <div className={`custom-scrollbar w-full overflow-x-auto ${className}`}>
    <table className="w-full min-w-[680px] border-collapse text-left">
      <thead>
        <tr className="border-b border-border/80 bg-secondary/25">
          {headers.map((header, index) => (
            <th key={index} className="px-4 py-3 text-[12px] font-medium tracking-tight text-muted-foreground">
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-border/60">{children}</tbody>
    </table>
  </div>
);

export const StatCard = ({
  label,
  value,
  trend,
  className = '',
  icon,
  description,
  floatDelay,
}: {
  label: string;
  value: React.ReactNode;
  trend?: string;
  highlight?: boolean;
  className?: string;
  icon?: React.ReactNode;
  description?: string;
  floatDelay?: string;
}) => (
  <div
    className={`nst-stat-card group h-full min-h-[118px] rounded-xl transition-all duration-300 hover:glass-strong hover-lift animate-float-slow sm:min-h-[126px] ${className}`}
    style={floatDelay ? { animationDelay: floatDelay } : undefined}
  >
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 flex-1 space-y-1 p-4 sm:p-6">
        <div className="text-xs text-muted-foreground sm:text-sm">{label}</div>
        <div className="flex items-end gap-2">
          <div className="text-lg font-bold leading-none text-foreground sm:text-xl md:text-2xl lg:text-3xl">{value}</div>
          {trend ? <div className="pb-0.5 text-xs font-medium leading-none text-primary">{trend}</div> : null}
        </div>
        {description ? <div className="text-xs text-muted-foreground">{description}</div> : null}
      </div>

      {icon ? (
        <div className="m-4 shrink-0 rounded-2xl bg-secondary/45 p-3 text-muted-foreground transition-all duration-300 group-hover:scale-110 group-hover:rotate-6 animate-bounce-subtle sm:m-6">
          {icon}
        </div>
      ) : null}
    </div>
  </div>
);

export const MetricItem = StatCard;

export const ActionButton = ({
  children,
  onClick,
  disabled = false,
  className = '',
  variant = 'primary',
  size = 'md',
}: {
  children: React.ReactNode;
  onClick?: (e: React.MouseEvent) => void;
  disabled?: boolean;
  className?: string;
  variant?: 'primary' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
}) => {
  const sizeMap = {
    sm: 'h-8 rounded-md px-3 text-xs',
    md: 'h-9 rounded-md px-4 py-2 text-sm',
    lg: 'h-10 rounded-md px-8 text-sm',
  };

  const variantMap = {
    primary: 'btn-primary',
    ghost: 'btn-ghost',
    destructive:
      'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-destructive/20 bg-destructive/10 text-[14px] font-medium text-destructive transition-colors hover:bg-destructive/15',
  };

  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`${variantMap[variant]} ${sizeMap[size]} ${className}`}>
      {children}
    </button>
  );
};

export const PillTab = ({
  options,
  activeValue,
  onChange,
  className = '',
}: {
  options: { label: string; value: string; count?: number }[];
  activeValue: string;
  onChange: (val: string) => void;
  className?: string;
}) => (
  <div className={`inline-flex items-center gap-1 rounded-full border border-border/80 bg-secondary/25 p-1 ${className}`}>
    {options.map((option) => {
      const active = option.value === activeValue;
      return (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={[
            'relative whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors sm:text-[13px]',
            active ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:text-foreground',
          ].join(' ')}
        >
          {option.label}
          {option.count && option.count > 0 ? (
            <span className="pill-tab-count-badge" aria-label={`${option.label} ${option.count} 条`}>
              {option.count > 99 ? '99+' : option.count}
            </span>
          ) : null}
        </button>
      );
    })}
  </div>
);

export const FormField = ({
  label,
  children,
  error,
  className = '',
}: {
  label?: string;
  children: React.ReactNode;
  error?: string;
  className?: string;
}) => (
  <div className={`space-y-2 ${className}`}>
    {label ? <label className="block pl-1 text-[13px] font-medium text-muted-foreground">{label}</label> : null}
    {children}
    {error ? <div className="pl-1 text-[12px] font-medium text-destructive">{error}</div> : null}
  </div>
);

export const StatusBadge = ({ status, customLabel }: { status: string; customLabel?: string }) => {
  const normalized = status.toUpperCase().trim();

  let className = 'nst-badge-neutral';
  let label = customLabel || normalized;

  if (['RFQ_CREATED', 'PENDING_QUOTE'].includes(normalized)) {
    className = 'inline-flex items-center rounded-full border border-sky-400/20 bg-sky-400/10 px-2.5 py-0.5 text-[12px] font-medium text-sky-300';
    label = customLabel || '待报价';
  } else if (['QUOTING'].includes(normalized)) {
    className = 'inline-flex items-center rounded-full border border-amber-400/20 bg-amber-400/10 px-2.5 py-0.5 text-[12px] font-medium text-amber-300';
    label = customLabel || '报价中';
  } else if (['MATCHED'].includes(normalized)) {
    className = 'nst-badge-active';
    label = customLabel || '待卖方确认标的价格';
  } else if (['LIVE', 'ACTIVE'].includes(normalized)) {
    className = 'nst-badge-active';
    label = customLabel || '合约已生效 / 持仓中';
  } else if (['WAITING_INITIAL_FEED'].includes(normalized)) {
    className = 'inline-flex items-center rounded-full border border-violet-400/20 bg-violet-400/10 px-2.5 py-0.5 text-[12px] font-medium text-violet-300';
    label = customLabel || '报价已接受，待初始喂价';
  } else if (['WAITING_FINAL_FEED'].includes(normalized)) {
    className = 'inline-flex items-center rounded-full border border-violet-400/20 bg-violet-400/10 px-2.5 py-0.5 text-[12px] font-medium text-violet-300';
    label = customLabel || '等待最终喂价';
  } else if (['PENDING_SETTLEMENT'].includes(normalized)) {
    className = 'inline-flex items-center rounded-full border border-cyan-400/20 bg-cyan-400/10 px-2.5 py-0.5 text-[12px] font-medium text-cyan-300';
    label = customLabel || '待结算';
  } else if (['SETTLED', 'COMPLETED', 'FINISHED'].includes(normalized)) {
    className = 'nst-badge-neutral';
    label = customLabel || '已结算';
  } else if (['LIQUIDATED'].includes(normalized)) {
    className = 'inline-flex items-center rounded-full border border-rose-400/20 bg-rose-400/10 px-2.5 py-0.5 text-[12px] font-medium text-rose-300';
    label = customLabel || '已强平';
  } else if (['CANCELLED'].includes(normalized)) {
    className = 'inline-flex items-center rounded-full border border-destructive/20 bg-destructive/10 px-2.5 py-0.5 text-[12px] font-medium text-destructive';
    label = customLabel || '已取消';
  } else if (['EXPIRED'].includes(normalized)) {
    className = 'inline-flex items-center rounded-full border border-destructive/20 bg-destructive/10 px-2.5 py-0.5 text-[12px] font-medium text-destructive';
    label = customLabel || '已过期';
  } else if (['ARBITRATION', 'DISPUTE'].includes(normalized)) {
    className = 'inline-flex items-center rounded-full border border-amber-400/20 bg-amber-400/10 px-2.5 py-0.5 text-[12px] font-medium text-amber-300';
    label = customLabel || '仲裁中';
  }

  return <span className={className}>{label}</span>;
};

export const StatusPill = StatusBadge;

export const EmptyState = ({
  title = '暂无数据',
  message = '当前没有可展示的内容。',
  icon,
  action,
}: {
  title?: string;
  message?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}) => (
  <div className="flex w-full flex-col items-center justify-center rounded-[22px] border border-dashed border-border/70 bg-secondary/15 px-6 py-12 text-center">
    <div className="mb-4 text-muted-foreground/70">
      {icon || (
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
      )}
    </div>
    <div className="text-[15px] font-semibold text-foreground">{title}</div>
    <div className="mt-2 max-w-sm text-[14px] leading-6 text-muted-foreground">{message}</div>
    {action ? <div className="mt-5">{action}</div> : null}
  </div>
);

export const LoadingState = ({ text = '正在加载...' }: { text?: string }) => (
  <div className="flex w-full flex-col items-center justify-center rounded-[22px] border border-border bg-card/60 px-6 py-16">
    <div className="elite-spinner" />
    <div className="mt-4 text-[14px] font-medium text-muted-foreground">{text}</div>
  </div>
);

export const PageHeader = ({
  title,
  description,
  action,
  sticky = false,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  sticky?: boolean;
}) => (
  <div
    className={[
      'mb-6 flex flex-col gap-4 sm:mb-8',
      sticky ? 'sticky top-0 z-30 rounded-b-2xl border-b border-border/70 bg-background/95 px-1 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80' : '',
    ].join(' ')}
  >
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold leading-tight text-foreground sm:text-3xl">{title}</h1>
        {description ? <p className="mt-2 text-sm text-muted-foreground sm:text-base">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  </div>
);
