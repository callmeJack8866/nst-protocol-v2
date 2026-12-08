import { getChainConfig } from '../contracts/config';
import { cancellationAmount, isCancellationHash, type CancellationOutcome } from '../services/cancellationResult';
import { ActionButton } from './UI';

export function CancellationResultCard({ result, onRetry, onShowTerms }: {
  result: CancellationOutcome; onRetry: () => void; onShowTerms: () => void;
}) {
  const { context, refund, decimals, serviceFee, receipt } = result;
  const verified = refund !== undefined && decimals !== undefined;
  const explorer = getChainConfig(context.chainId).blockExplorer;
  return <section aria-label="取消结果" className="space-y-3 rounded-xl border border-primary/35 bg-primary/5 p-4">
    <h2 className="font-semibold">{context.kind === 'quote' ? '报价已取消' : '订单已取消'} · #{context.orderId}{context.quoteId ? ` · 报价 #${context.quoteId}` : ''}</h2>
    <p role="status" aria-live="polite" className="text-sm font-semibold">
      {verified ? `保证金已退 ${cancellationAmount(refund.margin, decimals)} USDT` : '取消已确认，保证金退款金额待核验'}
      {'、'}{serviceFee && decimals !== undefined ? `服务费 ${cancellationAmount(serviceFee.amount, decimals)} USDT 不退` : '原服务费金额待核验'}
    </p>
    {verified && refund.premium > 0n && <p className="text-sm">另退回锁定期权费 {cancellationAmount(refund.premium, decimals)} USDT；不计作保证金。</p>}
    <p className="text-xs text-muted-foreground">金额仅在链上记录核验后展示；服务费为原报价/创建交易已收取费用，不是本次取消再次收取。网络 Gas 单独计算。</p>
    {isCancellationHash(receipt.hash) && <a className="block break-all text-sm text-primary underline" href={`${explorer}/tx/${receipt.hash}`} target="_blank" rel="noreferrer">查看取消交易：{receipt.hash}</a>}
    {serviceFee && <a className="block break-all text-xs text-primary underline" href={`${explorer}/tx/${serviceFee.txHash}`} target="_blank" rel="noreferrer">查看原服务费交易</a>}
    {(result.refundError || result.feeError) && <p role="alert" className="text-xs text-amber-300">{[result.refundError, result.feeError].filter(Boolean).join('；')}。取消交易已确认，请仅重试核验，不要重复取消。</p>}
    <div className="flex flex-wrap gap-2">
      <ActionButton size="sm" variant="ghost" onClick={onShowTerms}>查看原始条款</ActionButton>
      {(!verified || !serviceFee) && <ActionButton size="sm" variant="ghost" onClick={onRetry} disabled={result.loading}>{result.loading ? '正在核验资金记录...' : '重试核验退款与服务费'}</ActionButton>}
    </div>
  </section>;
}
