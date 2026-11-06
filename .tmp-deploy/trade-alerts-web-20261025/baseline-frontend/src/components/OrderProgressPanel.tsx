import type { ReactNode } from 'react';
import { getOrderProgress } from '../utils/orderProgress';
import { formatCountdownToTimestamp } from '../utils/countdown';

const steps = ['询价发布', '收到报价', '初始喂价 / 卖方确认', '订单生效', '行权 / 结算'];

export function OrderProgressPanel({ order, side, now, initialFeedDeadlineSeconds }: {
  order: Record<string, any>; side: 'buyer' | 'seller'; now: number; initialFeedDeadlineSeconds: number | null;
}) {
  const progress = getOrderProgress(order, side, initialFeedDeadlineSeconds);
  const confirming = progress.title === '等待卖方确认初始价格';
  return <section aria-label="订单交易进度" className="space-y-4">
    <div className="grid gap-4 rounded-xl border border-primary/30 bg-primary/8 p-4 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_0.9fr_1.2fr]">
      <div><div className="text-[11px] text-muted-foreground">当前状态</div><div className="mt-1 text-sm font-semibold text-foreground">{progress.title}</div></div>
      <div><div className="text-[11px] text-muted-foreground">下一步</div><div className="mt-1 text-xs font-semibold leading-5 text-foreground">{progress.next}</div></div>
      <div><div className="text-[11px] text-muted-foreground">{progress.deadline !== null ? confirming ? '卖方确认剩余时间' : '初始喂价剩余时间' : '阶段期限'}</div><div className="mt-1 text-sm font-semibold tabular-nums text-primary">{progress.deadline !== null ? (Number(order.initialFeedExpiresAt || order.sellerConfirmationExpiresAt || 0) > 0 ? now >= progress.deadline : now > progress.deadline) ? '已超时，等待链上处理' : formatCountdownToTimestamp(progress.deadline, now) : confirming ? '链上未记录独立确认期限' : progress.phase === 2 ? '正在读取链上期限' : '以当前订单规则为准'}</div></div>
      <div><div className="text-[11px] text-muted-foreground">{side === 'buyer' ? '买方需要做什么' : '卖方需要做什么'}</div><div className="mt-1 text-xs leading-5 text-foreground">{progress.action}</div></div>
      <p className="text-[11px] leading-5 text-muted-foreground sm:col-span-2 lg:col-span-4">{progress.detail}</p>
    </div>
    <div><div className="mb-2 text-xs text-muted-foreground">交易进度</div><ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">{steps.map((step, index) => <li key={step} aria-current={!progress.terminal && progress.phase === index ? 'step' : undefined} className={`rounded-lg border px-3 py-2 ${progress.phase === index ? 'border-primary/45 bg-primary/10' : 'border-border/60 bg-background/20'}`}><div className={`text-xs font-semibold ${index <= progress.phase ? 'text-primary' : 'text-muted-foreground'}`}>{step}</div><div className="mt-1 text-[10px] text-muted-foreground">{progress.phase < 0 ? '已终止' : index < progress.phase ? '已完成' : index === progress.phase ? progress.terminal ? '已完成' : '进行中' : '待进行'}</div></li>)}</ol></div>
  </section>;
}

export function OrderQuoteGroup({ title, count, selected, collapsed, children }: { title: string; count: number; selected?: boolean; collapsed?: boolean; children: ReactNode }) {
  if (!count) return null;
  if (collapsed) return <details className="rounded-xl border border-border/80 bg-background/20"><summary className="cursor-pointer px-4 py-3 text-xs font-semibold text-muted-foreground">{title}（{count}） · 展开查看</summary><div className="space-y-3 p-3 pt-0">{children}</div></details>;
  return <section className={`space-y-3 rounded-xl border p-3 ${selected ? 'border-primary/35 bg-primary/5' : 'border-border/60'}`} aria-label={title}><div className="text-xs font-semibold text-primary">{title}（{count}）{selected ? ' · 当前成交流程仅针对这条报价' : ''}</div>{children}</section>;
}
