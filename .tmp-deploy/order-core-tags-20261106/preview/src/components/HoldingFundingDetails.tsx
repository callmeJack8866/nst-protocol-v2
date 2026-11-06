import type { calculateHoldingFeeBreakdown } from '../utils/holdingPnl';

type Funds = ReturnType<typeof calculateHoldingFeeBreakdown>;
const amount = (value: number) => `${value.toLocaleString('en-US', { maximumFractionDigits: 8 })} USDT`;
const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function HoldingFundingDetails({ side, wallet, funds, initialFeedCount, premiumName = '期权费' }: {
  side: 'buyer' | 'seller'; wallet: string; funds: Funds; initialFeedCount: number; premiumName?: '期权费' | '持仓费';
}) {
  const premiumUnverified = ['待核验', '账目待核验'].includes(funds.premiumStatus);
  const rows = [{
    key: 'premium', label: `${side === 'buyer' ? '支付' : '收取'}${premiumName}`,
    amount: premiumUnverified ? '待核验' : amount(Math.abs(funds.premiumEffect)), status: funds.premiumStatus,
    note: `约定${premiumName} ${amount(funds.premium)}；已锁定 ${amount(funds.premiumLocked)}；已释放 ${amount(funds.premiumReleased)}。${funds.designatedReceived > 0 ? `已核验指定收款钱包 ${funds.designatedReceipts.map(record => record.receiver).join('、')}，不表示当前钱包到账。` : side === 'seller' ? '释放至卖方资金池与钱包到账分别核验。' : '锁定金额不等同于已支付给卖方。'}`,
  }, ...funds.fees.map((record, i) => ({
    key: `fee-${record.txHash}-${record.logIndex ?? i}`,
    label: `${sameAddress(record.payer, wallet) ? '支付' : '收取'}${record.label}`,
    amount: amount(record.amount), status: '已确认记录', note: `交易 ${record.txHash.slice(0, 10)}…${record.txHash.slice(-6)}`,
  })), ...(funds.penaltyExpense > 0 ? [{ key: 'penalty', label: '扣罚（当前钱包）', amount: amount(funds.penaltyExpense),
    status: '已扣收', note: '按已确认链上扣罚记录单独列示，不混称期权费或手续费。' }] : []),
  ...(!funds.recordsComplete ? [{ key: 'missing-fees', label: '手续费（当前钱包）', amount: '待核验',
    status: '资金流水同步中', note: '保留已核验记录；历史流水完整后再确认费用合计，不把同步中的空列表当作零费用。' }] : [])];
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-secondary/20">
      <div className="border-b border-border/60 px-4 py-3 text-base font-semibold text-foreground">资金明细</div>
      <div className="overflow-x-auto">
        <div className="min-w-[600px]">
          <div className="grid grid-cols-[1fr_0.8fr_1fr_1.6fr] border-b border-border/60 bg-background/25 px-4 py-2 text-xs text-muted-foreground">
            <span>资金项目</span><span className="text-right">金额（USDT）</span><span className="text-right">实际状态</span><span className="text-right">资金记录说明</span>
          </div>
          {rows.map(row => <div key={row.key} className="grid grid-cols-[1fr_0.8fr_1fr_1.6fr] items-center gap-3 border-b border-border/45 px-4 py-2 text-xs sm:text-sm">
            <span className="font-medium text-foreground">{row.label}</span><span className="text-right font-medium text-foreground">{row.amount}</span>
            <span className="text-right text-muted-foreground">{row.status}</span><span className="text-right text-xs text-muted-foreground">{row.note}</span>
          </div>)}
          <div className="space-y-1 border-t border-border/70 bg-background/20 px-4 py-2.5 text-sm">
            <div className="flex justify-between gap-3"><span>已知收入（含待收取）</span><span className="text-emerald-300">+{amount(funds.incoming)}</span></div>
            <div className="flex justify-between gap-3"><span>已知支出（含{premiumName}锁定）</span><span className="text-rose-300">-{amount(funds.outgoing)}</span></div>
            <div className="flex justify-between gap-3"><span>其中：当前钱包已确认费用</span><span>{funds.fees.length || funds.recordsComplete ? amount(funds.feeExpense) : '待资金流水核验'}</span></div>
            {!funds.verified && <p className="text-xs text-amber-300">完整资金流水待核验；以上仅为已知部分，不代表最终净盈亏，也不代表没有其他费用。</p>}
          </div>
        </div>
      </div>
      <div className="m-3 overflow-hidden rounded-lg border border-cyan-400/25 bg-cyan-400/5">
        <div className="border-b border-cyan-400/20 px-4 py-2 text-sm font-semibold">⚡ 喂价服务费 <span className="ml-2 text-xs text-cyan-200">单独计算</span></div>
        <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm"><span>当前钱包已确认喂价费用</span><span className="text-cyan-200">{funds.feedRecords.length || funds.recordsComplete ? amount(funds.feedExpense) : '待资金流水核验'}</span></div>
        <div className="px-4 pb-2 text-xs text-muted-foreground">初始喂价计费标准：买方、卖方各 1.5 USDT / 次。已发起 {initialFeedCount} 次；发起次数不作为已扣费证据。</div>
        <div className="border-t border-cyan-400/15 px-4 py-2 text-xs text-muted-foreground">喂价费独立展示，不计入订单净盈亏；保证金锁定、追加和退回不是费用。</div>
      </div>
    </section>
  );
}
