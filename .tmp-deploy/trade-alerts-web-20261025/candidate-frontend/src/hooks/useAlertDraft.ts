import { useEffect, useRef } from 'react';
import { ALERT_REQUIRED } from '../services/tradeAlerts';
export function useAlertDraft<T>(kind:string,wallet:string|null,chainId:number|null,value:T,restore:(value:T)=>void){
  const latest=useRef({value,restore,wallet,chainId});latest.current={value,restore,wallet,chainId};
  const restored=useRef('');
  useEffect(()=>{if(!wallet||!chainId)return;const key=`nst-alert-draft:${chainId}:${wallet.toLowerCase()}:${kind}`;
    if(restored.current!==key){restored.current=key;try{const saved=JSON.parse(sessionStorage.getItem(key)||'null');if(saved?.version===1)latest.current.restore(saved.value);}catch{}}
    const save=(event:Event)=>{const detail=(event as CustomEvent).detail,current=latest.current;if(detail?.wallet?.toLowerCase()!==current.wallet?.toLowerCase()||detail.chainId!==current.chainId)return;try{sessionStorage.setItem(key,JSON.stringify({version:1,value:current.value}));}catch{}};
    window.addEventListener(ALERT_REQUIRED,save);return()=>window.removeEventListener(ALERT_REQUIRED,save);
  },[wallet,chainId,kind]);
  return () => { if(wallet&&chainId)sessionStorage.removeItem(`nst-alert-draft:${chainId}:${wallet.toLowerCase()}:${kind}`); };
}
