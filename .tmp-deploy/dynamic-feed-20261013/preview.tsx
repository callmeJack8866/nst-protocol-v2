import React,{useState} from '../../frontend/node_modules/react';
import {createRoot} from '../../frontend/node_modules/react-dom/client';
import {DynamicFeedChoices,DynamicFeedConfirmation} from '../../frontend/src/components/DynamicFeedConfirmation';
import {DynamicFeedPaymentDetails} from '../../frontend/src/components/DynamicFeedPaymentDetails';
import {ActionButton} from '../../frontend/src/components/UI';
import {dynamicTierDefinitions,type DynamicFeedQuote} from '../../frontend/src/utils/dynamicFeedPayment';
function Preview(){
 const [tier,setTier]=useState(3),[confirmed,setConfirmed]=useState<DynamicFeedQuote|null>(null),[requests,setRequests]=useState(0);
 const amount=[3,5,8,1][tier],quote:DynamicFeedQuote={orderId:216,chainId:97,payer:'0x32be0000000000000000000000000000000010f4',role:'卖方',token:'TOKEN',spender:'FeedProtocol',core:'CORE',tier,volume:false,amount:BigInt(amount)*10n**18n,decimals:18,blockNumber:123,codeHash:'PREVIEW'};
 return <main className="mx-auto max-w-lg space-y-4 p-4"><h1 className="text-xl font-semibold">动态喂价流程 · 组件交互预览</h1><p className="text-xs text-amber-300">示例数据，无钱包连接，不发送交易；原 10/7 档实际规则为 8 USDT。</p>
  <DynamicFeedChoices choices={dynamicTierDefinitions(97).map(item=>({...item,amount:BigInt([3,5,8,1][item.tier])*10n**18n,available:true}))} selected={tier} decimals={18} disabled={false} onSelect={setTier}/>
  <DynamicFeedPaymentDetails quote={quote} progress={{stage:'ready'}} explorer="https://testnet.bscscan.com"/>
  <ActionButton onClick={()=>setConfirmed({...quote})}>确认并发起动态喂价</ActionButton>
  <div role="status">模拟钱包请求次数：{requests}</div>
  <DynamicFeedConfirmation quote={confirmed} onCancel={()=>setConfirmed(null)} onConfirm={()=>{setConfirmed(null);setRequests(value=>value+1);}}/>
 </main>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
