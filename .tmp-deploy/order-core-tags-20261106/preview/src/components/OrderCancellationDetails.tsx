import { useRef, useState } from 'react';
import { Contract, formatUnits, type Provider } from 'ethers';
import { getContractAddresses } from '../contracts/config';
import { readCancellationFunds, type CancellationFunds } from '../services/orderCancellation';
import { ActionButton } from './UI';

export function OrderCancellationDetails({ order, chainId, provider }: { order: any; chainId: number; provider: Provider }) {
  const [record, setRecord] = useState<CancellationFunds | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const load = async () => {
    if (inFlight.current) return;
    inFlight.current = true; setLoading(true); setError('');
    try {
      if (Number((await provider.getNetwork()).chainId) !== chainId) throw new Error('钱包网络已变化，请刷新订单');
      const addresses = getContractAddresses(chainId);
      const quoteModule = await new Contract(addresses.OptionsCore, ['function quoteModule() view returns(address)'], provider).quoteModule();
      setRecord(await readCancellationFunds(provider, Number(order.settledAt), {
        orderId: Number(order.orderId), buyer: String(order.buyer), seller: String(order.seller),
        settlement: addresses.OptionsSettlement, vault: addresses.VaultManager, token: addresses.USDT,
        core: addresses.OptionsCore, quoteModule,
      }));
    } catch (e: any) { setError(e.shortMessage || e.message || '资金记录读取失败，请重试'); }
    finally { inFlight.current = false; setLoading(false); }
  };
  return <section className="rounded-xl border border-border bg-secondary/20 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">取消原因与扣退款</h3>
      {!record && <ActionButton size="sm" variant="ghost" disabled={loading} onClick={load}>{loading ? '正在核验取消交易...' : '读取链上取消及资金记录'}</ActionButton>}
    </div>
    {record ? <div className="mt-3 space-y-2 text-xs text-muted-foreground">
      <div>链上记录的原因：{record.reason === 'ift' ? '初始喂价超时' : record.reason === 'sct' ? '卖方确认初始价格超时' : record.reason === 'fft' ? '最终喂价超时' : record.reason}</div>
      <div className="grid gap-2 sm:grid-cols-3">
        <div>买方实际退款：{formatUnits(record.buyerRefund, 18)} USDT</div>
        <div>卖方实际退款：{formatUnits(record.sellerRefund, 18)} USDT</div>
        <div>卖方实际罚金：{formatUnits(record.sellerPenalty, 18)} USDT</div>
      </div>
      {record.reason === 'ift' && BigInt(order.strikePrice || 0) > 0n && <p className="text-amber-300">初始价格已回传，但这笔历史交易仍按初始喂价超时取消，属于待处理异常。代码修复不会自动恢复订单或返还历史罚金。</p>}
      <a className="break-all text-primary underline" href={`https://${chainId === 97 ? 'testnet.' : ''}bscscan.com/tx/${record.txHash}`} target="_blank" rel="noreferrer">取消交易：{record.txHash}</a>
      <p>以上金额来自该笔交易的 USDT 转账及罚金事件；此前收取的服务费不包含在退款中。</p>
    </div> : <p className="mt-2 text-xs text-muted-foreground">原因和扣退款金额待链上记录核验，不以“已取消”状态推算。</p>}
    {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
  </section>;
}
