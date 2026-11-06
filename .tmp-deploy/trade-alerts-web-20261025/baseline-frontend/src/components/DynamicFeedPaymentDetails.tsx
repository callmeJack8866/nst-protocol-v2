import { paymentAmount, type DynamicFeedQuote, type FeedPaymentProgress, type FeedPaymentResult } from '../utils/dynamicFeedPayment';
const labels: Record<FeedPaymentProgress['stage'], string> = {
  reading: '正在读取链上服务费', ready: '请确认本次费用', preparing: '正在准备交易并复核费用',
  approval_wallet: '等待钱包确认 USDT 授权（授权不扣服务费）', approval_pending: '授权交易处理中（尚未支付服务费）',
  wallet: '等待钱包确认动态喂价交易', pending: '动态喂价交易处理中', success: '动态喂价请求已上链，等待价格回传', error: '本次操作未完成',
};
export function DynamicFeedPaymentDetails({ quote, progress, result, explorer }: {
  quote: DynamicFeedQuote | null; progress: FeedPaymentProgress; result?: FeedPaymentResult; explorer: string;
}) {
  return <div className="space-y-3 text-sm" aria-live="polite">
    <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 space-y-2">
      <div className="font-semibold">{labels[progress.stage]}</div>
      <div>本次动态喂价服务费：<strong>{quote ? `${paymentAmount(quote)} USDT` : '待链上读取'}</strong></div>
      {quote && <><div className="break-all">付款方：{quote.role}（发起钱包）{quote.payer}</div>
        <div className="break-all">收款合约：{quote.spender}</div>
        <div>{quote.volume ? '当前跟量成交合约动态请求不收取 USDT；已核验链上实现。' : '扣费时点：动态喂价请求交易成功上链时，由合约扣取；仅授权不扣费。服务费不计入订单净盈亏。'}</div>
        <div>另需网络 Gas，由发起钱包支付；以钱包确认页及链上实际消耗为准。若需 USDT 授权，授权交易也产生 Gas。</div>
        <div className="text-xs text-muted-foreground">费用读取区块 #{quote.blockNumber}；提交前再次核对。发起成功不代表价格已经回传。</div>
      </>}
    </div>
    {progress.error && <div role="alert" className="rounded-xl border border-destructive/30 p-3 text-rose-300">{progress.error}</div>}
    {progress.txHash && <a className="block text-primary underline break-all" target="_blank" rel="noreferrer" href={`${explorer}/tx/${progress.txHash}`}>查看{progress.stage === 'approval_pending' ? '授权' : ''}交易：{progress.txHash}</a>}
    {result && <div className="rounded-xl border border-border p-3 space-y-1">
      <div>实际服务费：<strong>{result.amount} USDT</strong>（交易回执 USDT 流水）</div>
      <div>实际网络 Gas：{result.gas} BNB</div><div>喂价请求 #{result.requestId} · 区块 #{result.blockNumber}</div>
    </div>}
  </div>;
}
