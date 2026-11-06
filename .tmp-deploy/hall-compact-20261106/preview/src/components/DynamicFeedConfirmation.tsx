import {formatUnits} from 'ethers';
import {paymentAmount, dynamicTierDefinitions, type DynamicFeedChoice, type DynamicFeedQuote} from '../utils/dynamicFeedPayment';
import {ActionButton} from './UI';
export function DynamicFeedChoices({choices, selected, decimals, disabled, onSelect}: {choices:DynamicFeedChoice[];selected:number;decimals:number;disabled:boolean;onSelect:(tier:number)=>void}) {
 return <fieldset disabled={disabled} className="space-y-2"><legend className="mb-2 font-semibold">选择动态喂价共识人数</legend>
  {choices.map(choice=><label key={choice.tier} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${selected===choice.tier?'border-primary bg-primary/10':'border-border'} ${!choice.available?'opacity-60':''}`}>
   <input type="radio" name="dynamic-feed-tier" checked={selected===choice.tier} disabled={!choice.available} onChange={()=>onSelect(choice.tier)}/>
   <span className="flex-1">{choice.configuredDifferently&&<small className="block text-amber-300">{choice.nominalLabel} · 当前链上测试配置</small>}<strong>{choice.totalFeeders}人参与／{choice.effectiveFeeds}人共识</strong>{choice.testOnly&&<small className="block text-amber-300">仅 BSC Testnet 测试</small>}<small className="block text-muted-foreground">{choice.available?`至少 ${choice.effectiveFeeds} 人提交有效喂价形成共识`:choice.error||'正在读取链上配置'}</small></span>
   <strong>{choice.amount!==undefined?`${formatUnits(choice.amount,decimals)} USDT`:'待读取'}</strong>
  </label>)}
  <p className="text-xs text-muted-foreground">费用按链上档位读取，由发起钱包支付；另需网络 Gas。</p>
 </fieldset>;
}
export function DynamicFeedConfirmation({quote,onCancel,onConfirm}: {quote:DynamicFeedQuote|null;onCancel:()=>void;onConfirm:()=>void}) {
 if(!quote)return null;
 const tier=dynamicTierDefinitions(quote.chainId).find(item=>item.tier===quote.tier);
 return <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/80 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="dynamic-feed-confirm-title">
  <div className="w-full max-w-md space-y-4 rounded-2xl border border-primary/40 bg-card p-5 shadow-xl">
   <h2 id="dynamic-feed-confirm-title" className="text-lg font-semibold">再次确认发起动态喂价</h2>
   <dl className="space-y-2 text-sm"><div>当前订单：#{quote.orderId}</div><div>共识人数：{quote.volume?'跟量成交验证':`${quote.totalFeeders ?? tier?.totalFeeders}人参与／${quote.effectiveFeeds ?? tier?.effectiveFeeds}人共识`}</div><div>本次服务费：<strong className="text-primary">{paymentAmount(quote)} USDT</strong></div><div className="break-all">付款方：{quote.role}（发起钱包）{quote.payer}</div></dl>
   {quote.tier===3&&<p className="text-sm text-amber-300">1/1 为测试档位，仅 BSC Testnet 可用。</p>}
   <p className="text-sm text-muted-foreground">继续后请求钱包确认。服务费在喂价请求交易成功上链时收取，另需网络 Gas；仅授权不扣服务费。发起成功不代表价格已回传。</p>
   <div className="grid grid-cols-2 gap-3"><ActionButton variant="ghost" onClick={onCancel}>返回修改</ActionButton><ActionButton onClick={onConfirm}>确认，继续钱包操作</ActionButton></div>
  </div>
 </div>;
}
