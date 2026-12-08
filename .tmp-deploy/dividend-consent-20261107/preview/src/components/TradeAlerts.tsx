import { useEffect, useRef, useState } from 'react';
import { useWalletContext } from '../context/WalletContext';
import { ALERT_CHANGED, ALERT_REQUIRED, alertsEnabled, alertsRequest, clearAlertProof, loginAlerts, readAlertStatus, saveAlertStatus, type AlertPolicy, type AlertStatus } from '../services/tradeAlerts';
import { ActionButton } from './UI';
const errorText=(error:any)=>({AUTH_REQUIRED:'请先用当前钱包验证提醒身份。',CODE_INVALID:'验证码不正确。',CODE_EXPIRED:'验证码已过期，请重新获取。',CODE_ATTEMPTS_EXCEEDED:'验证码尝试次数已用完，请重新获取。',RATE_LIMITED:'操作过于频繁，请稍后再试。',EMAIL_NOT_CONFIGURED:'邮件服务尚未配置。',TG_NOT_CONFIGURED:'TG 官方机器人尚未配置。',TG_LINK_EXPIRED:'TG 绑定链接已过期，请重新发起。',NO_ACTIVE_CHANNEL:'请先完成渠道验证。'} as Record<string,string>)[error?.message]||'提醒服务暂未完成，请检查渠道或稍后重试；已有订单操作始终可用。';
type TgBindingLink={id:string;url:string;expiresAt?:string};
export function useTelegramBindingWatch(wallet:string|null,link:TgBindingLink|null,onReceived:(pending:{received:boolean;masked:string|null})=>void){
  const key=wallet&&link?`${wallet.toLowerCase()}:${link.id}`:'';
  const latest=useRef({key,onReceived});latest.current={key,onReceived};
  const[state,setState]=useState({key,state:'idle'});
  useEffect(()=>{
    if(!wallet||!link||!key){setState({key,state:'idle'});return;}
    let gone=false,finished=false,inFlight=false,timer:number|undefined;
    const parsed=Date.parse(link.expiresAt||''),deadline=Number.isFinite(parsed)?parsed:Date.now()+600000;
    const active=()=>!gone&&!finished&&latest.current.key===key;
    const finish=(state:string)=>{finished=true;if(timer!==undefined)window.clearTimeout(timer);setState({key,state});};
    const schedule=(ms:number)=>{if(active()){if(timer!==undefined)window.clearTimeout(timer);timer=window.setTimeout(()=>{void poll();},ms);}};
    const poll=async()=>{
      if(!active()||inFlight)return;
      if(Date.now()>=deadline){finish('expired');return;}
      if(typeof document!=='undefined'&&document.hidden){schedule(2000);return;}
      inFlight=true;
      try{
        const pending=await alertsRequest<{received:boolean;masked:string|null}>(`/channels/telegram/${link.id}`,wallet);
        if(!active())return;
        if(pending.received){latest.current.onReceived(pending);finish('received');return;}
        setState({key,state:'watching'});schedule(2000);
      }catch(error:any){if(!active())return;if(error.message==='TG_LINK_EXPIRED'){finish('expired');return;}if(error.status===401){finish('auth-required');return;}setState({key,state:'retrying'});schedule(5000);}
      finally{inFlight=false;}
    };
    const visible=()=>{if(typeof document==='undefined'||!document.hidden)void poll();};
    setState({key,state:'watching'});void poll();
    if(typeof document!=='undefined')document.addEventListener('visibilitychange',visible);
    return()=>{gone=true;if(timer!==undefined)window.clearTimeout(timer);if(typeof document!=='undefined')document.removeEventListener('visibilitychange',visible);};
  },[key]);
  return state.key===key?state.state:key?'watching':'idle';
}
const EMAIL_RESEND_WAIT_MS=60_000; // Matches the existing wallet-scoped API cooldown.
export function emailResendRemaining(deadline:number,now=Date.now()){
  return Number.isFinite(deadline)?Math.max(0,Math.ceil((deadline-now)/1000)):0;
}
export function useEmailResendCooldown(wallet:string|null){
  const key=wallet?`nst-alerts:email-resend:${wallet.toLowerCase()}`:'';
  const deadlines=useRef(new Map<string,number>());
  const read=()=>{if(!key)return 0;try{const stored=Number(localStorage.getItem(key));if(Number.isFinite(stored)&&stored>0)return stored;}catch{}return deadlines.current.get(key)||0;};
  const[state,setState]=useState(()=>({key,deadline:read(),now:Date.now()}));
  useEffect(()=>{
    const tick=()=>setState({key,deadline:read(),now:Date.now()});
    tick();if(!key)return;
    const timer=window.setInterval(tick,1000);
    const onStorage=(event:StorageEvent)=>{if(event.key===key||event.key===null)tick();};
    window.addEventListener('storage',onStorage);
    return()=>{window.clearInterval(timer);window.removeEventListener('storage',onStorage);};
  },[key]);
  const start=()=>{if(!key)return;const deadline=Date.now()+EMAIL_RESEND_WAIT_MS;deadlines.current.set(key,deadline);try{localStorage.setItem(key,String(deadline));}catch{}setState({key,deadline,now:Date.now()});};
  return {remaining:emailResendRemaining(state.key===key?state.deadline:read(),state.key===key?state.now:Date.now()),start};
}
export function TradeAlertSettings({onComplete}:{onComplete?:()=>void}){
  const{account,provider}=useWalletContext();const[policy,setPolicy]=useState<AlertPolicy|null>(null),[status,setStatus]=useState<AlertStatus|null>(null),[email,setEmail]=useState(''),[code,setCode]=useState(''),[challenge,setChallenge]=useState(''),[tg,setTg]=useState<TgBindingLink|null>(null),[tgPending,setTgPending]=useState<{received:boolean;masked:string|null}|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[records,setRecords]=useState<any[]>([]);
  const session=useRef('');session.current=account?.toLowerCase()||'';
  const emailCooldown=useEmailResendCooldown(account);
  const[tgChecking,setTgChecking]=useState(false);
  const tgWatch=useTelegramBindingWatch(account,tg,setTgPending),tgExpired=tgWatch==='expired';
  useEffect(()=>{setTgChecking(false);},[account]);
  useEffect(()=>{setStatus(null);setEmail('');setCode('');setChallenge('');setTg(null);setTgPending(null);setRecords([]);setMessage('');setBusy(false);const wallet=account?.toLowerCase()||'';let gone=false;void alertsRequest<AlertPolicy>('/policy').then(p=>{if(!gone)setPolicy(p);}).catch(()=>{if(!gone)setMessage('提醒服务尚未连接；资源准备完成后开放。');});if(wallet)void readAlertStatus(wallet).then(s=>{if(!gone)setStatus(s);}).catch(()=>{});return()=>{gone=true;};},[account]);
  const run=async(fn:()=>Promise<void>)=>{if(busy)return;const wallet=session.current;setBusy(true);setMessage('');try{await fn();}catch(error){if(session.current===wallet)setMessage(errorText(error));}finally{if(session.current===wallet)setBusy(false);}};
  const sendEmailCode=()=>{
    const wallet=account;if(!wallet||emailCooldown.remaining>0)return;
    void run(async()=>{
      try{
        const response=await alertsRequest('/channels/email/start',wallet,'POST',{email});
        if(session.current===wallet.toLowerCase()){
          emailCooldown.start();setChallenge(response.id);setCode('');
          setMessage(response.deliveryState==='unknown'?'验证码发送结果未确认；如已收到仍可输入验证，10 分钟有效。请等待倒计时结束后再重发。':'邮件服务已接受验证码请求，10 分钟有效；请检查收件箱及垃圾邮件。');
        }
      }catch(error:any){
        // A lost response may already have consumed the server-side send window.
        if(session.current===wallet.toLowerCase()&&(!error.status||error.status===429||error.status>=500))emailCooldown.start();
        throw error;
      }
    });
  };
  const update=(wallet:string,next:AlertStatus)=>{if(session.current!==wallet.toLowerCase())return;saveAlertStatus(wallet,next);setStatus(next);setMessage(next.ready?'交易提醒已开启。请返回原订单核对条款，再次确认提交。':'当前没有有效提醒渠道；已有订单操作不受影响。');};
  if(!account||!provider)return <p className="text-sm text-muted-foreground">连接钱包后管理交易提醒。</p>;
  return <section id="trade-alerts" className="space-y-4 rounded-xl border border-border p-4">
    <h2 className="text-lg font-semibold">交易提醒 · 邮箱 / TG</h2>
    <p className="text-xs text-muted-foreground">仅用于身份验证和交易提醒，不代替钱包签名、转账或链上处理。提醒已发送不等于已读。</p>
    <p role="status" className="text-sm">{status?.ready?'交易提醒已开启':policy?'尚未绑定有效渠道':'正在读取提醒服务配置...' }{policy&&!policy.required?'；当前未强制绑定，不阻塞交易。':''}</p>
    {policy&&!policy.ready&&<p className="text-xs text-amber-300">提醒服务尚未完成生产配置或真实验收；缺失渠道暂不可用，不会伪造绑定成功。</p>}
    {policy?.enabled&&!policy.workerHealthy&&<p className="text-xs text-amber-300">后台提醒服务暂时延迟，请主动查看订单；已有订单操作始终可用。</p>}
    {status?.deliveryWarning&&<p className="text-xs text-amber-300">最近有提醒发送失败或结果未确认，请查看发送记录；这不影响已有订单处理。</p>}
    {!status&&<ActionButton disabled={busy} onClick={()=>{const wallet=account;void run(async()=>{await loginAlerts(wallet,provider);const next=await readAlertStatus(wallet);update(wallet,next);});}}>用钱包验证提醒身份（不发交易）</ActionButton>}
    {status&&<>
      <div className="space-y-2">{status.channels.map(c=><div key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-3"><span>{c.kind==='email'?'邮箱':'TG'} · {c.masked} · {c.state==='active'?'已验证':c.state==='invalid'?'渠道失效':'已解绑'}</span><ActionButton size="sm" variant="ghost" disabled={busy||c.state!=='active'} onClick={()=>{const wallet=account;void run(async()=>{await alertsRequest(`/channels/${c.kind}/test`,wallet,'POST',{});if(session.current===wallet.toLowerCase())setMessage('测试提醒已排队，等待后台发送；这不代表已送达。');});}}>发送测试提醒</ActionButton><ActionButton size="sm" variant="ghost" disabled={busy||c.state==='unbound'} onClick={()=>{if(!window.confirm('解绑后已有订单仍可处理；若无其他有效渠道，后续新交易需重新绑定。确认解绑？'))return;const wallet=account;clearAlertProof(wallet);void run(async()=>update(wallet,await alertsRequest(`/channels/${c.kind}`,wallet,'DELETE')));}}>解绑</ActionButton></div>)}</div>
      <div className="space-y-2 rounded-lg border border-border p-3"><h3 className="font-semibold">绑定 / 更换邮箱</h3><input aria-label="提醒邮箱" className="nst-input" value={email} onChange={e=>setEmail(e.target.value)} type="email" placeholder="邮箱地址" disabled={!policy?.emailReady||busy}/><ActionButton size="sm" disabled={busy||!policy?.emailReady||!email||emailCooldown.remaining>0} onClick={sendEmailCode}>{emailCooldown.remaining>0?`${emailCooldown.remaining} 秒后可重新发送`:challenge?'重新发送验证码':'发送验证码'}</ActionButton>{emailCooldown.remaining>0&&<p className="text-xs text-muted-foreground">重发等待期间仍可输入验证码，验证码 10 分钟内有效。</p>}{!policy?.emailReady&&<p className="text-xs text-muted-foreground">邮件发信服务未配置。</p>}{challenge&&<div className="flex gap-2"><input aria-label="邮箱验证码" className="nst-input min-w-0" value={code} onChange={e=>setCode(e.target.value)} inputMode="numeric" maxLength={6} placeholder="六位验证码"/><ActionButton disabled={busy||code.length!==6} onClick={()=>{const wallet=account;void run(async()=>{const next=await alertsRequest<AlertStatus>('/channels/email/verify',wallet,'POST',{id:challenge,code});update(wallet,next);if(session.current===wallet.toLowerCase()){setCode('');setEmail('');setChallenge('');}});}}>验证</ActionButton></div>}</div>
      <div className="space-y-2 rounded-lg border border-border p-3"><h3 className="font-semibold">绑定 / 更换 TG</h3><ActionButton size="sm" disabled={busy||!policy?.telegramReady} onClick={()=>{const wallet=account;void run(async()=>{const response=await alertsRequest('/channels/telegram/start',wallet,'POST',{});if(session.current===wallet.toLowerCase()){setTg(response);setTgPending(null);}});}}>生成官方机器人绑定链接</ActionButton>{!policy?.telegramReady&&<p className="text-xs text-muted-foreground">官方机器人未配置。</p>}{tg&&<><a className="block break-all text-primary underline" href={tg.url} target="_blank" rel="noreferrer">打开 @{policy?.botUsername}，点击 Start 完成私聊确认</a><ActionButton size="sm" variant="primary" className="border border-primary/60 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background" disabled={busy||tgChecking||tgExpired} onClick={()=>{const wallet=account;void run(async()=>{setTgChecking(true);try{const pending=await alertsRequest(`/channels/telegram/${tg.id}`,wallet);if(session.current===wallet.toLowerCase())setTgPending(pending);}finally{if(session.current===wallet.toLowerCase())setTgChecking(false);}});}}>{tgChecking?'正在检查绑定账号...':'我已打开机器人，检查绑定账号'}</ActionButton>{tgWatch==='watching'&&<p role="status" className="text-xs text-muted-foreground">正在自动检测 TG 绑定请求，无需重复点击 Start。</p>}{tgWatch==='retrying'&&<p role="status" className="text-xs text-amber-300">自动检测暂时延迟，将继续重试；也可手动检查。</p>}{tgExpired&&<p role="status" className="text-xs text-amber-300">绑定链接已过期，请重新生成官方机器人绑定链接。</p>}{tgWatch==='auth-required'&&<p role="status" className="text-xs text-amber-300">提醒身份已过期，请刷新页面重新验证。</p>}{tgPending?.received&&<div className="space-y-2"><p>请核对 TG 账号：{tgPending.masked}。确认这就是你的账号后再绑定。</p><ActionButton disabled={busy} onClick={()=>{const wallet=account;void run(async()=>{update(wallet,await alertsRequest('/channels/telegram/confirm',wallet,'POST',{id:tg.id}));if(session.current===wallet.toLowerCase())setTg(null);});}}>确认绑定此 TG 账号</ActionButton></div>}{tgPending&&!tgPending.received&&<p className="text-xs">尚未收到机器人私聊确认，请在 TG 中点击 Start。</p>}</>}</div>
      <ActionButton size="sm" variant="ghost" disabled={busy} onClick={()=>{const wallet=account;void run(async()=>{const result=await alertsRequest('/deliveries',wallet);if(session.current===wallet.toLowerCase())setRecords(result.records);});}}>查看最近发送记录</ActionButton>
      {records.map(r=><p key={r.id} className="break-all text-xs">{r.state==='sent'?'发送已确认':r.state==='unknown'?'结果未确认':r.state==='failed'?'发送失败':r.state==='cancelled'?'待办已停止':'排队或处理中'} · {r.errorCode||'无错误记录'}</p>)}
    </>}
    {message&&<p role="status" className="text-sm text-amber-300">{message}</p>}
    {onComplete&&<ActionButton variant="ghost" onClick={onComplete}>返回原订单，重新核对并确认</ActionButton>}
  </section>;
}
export function TradeAlertsHost(){const{account,chainId}=useWalletContext(),[open,setOpen]=useState(false);useEffect(()=>{setOpen(false);const listener=(e:Event)=>{const d=(e as CustomEvent).detail;if(d?.wallet?.toLowerCase()===account?.toLowerCase()&&d.chainId===chainId)setOpen(true);};window.addEventListener(ALERT_REQUIRED,listener);return()=>window.removeEventListener(ALERT_REQUIRED,listener);},[account,chainId]);if(!open)return null;return <div role="dialog" aria-modal="true" aria-label="提交前绑定交易提醒" className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/80 p-3"><div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl bg-card p-3"><TradeAlertSettings onComplete={()=>setOpen(false)}/></div></div>;}
export function AlertReadinessBadge(){
  const{account}=useWalletContext(),pending='正在核对交易提醒渠道...';
  const[state,setState]=useState({wallet:'',text:pending});
  useEffect(()=>{
    const wallet=account?.toLowerCase()||'';
    setState({wallet,text:pending});
    if(!account||!alertsEnabled)return;
    let gone=false;
    const update=(text:string)=>{if(!gone)setState({wallet,text});};
    const load=()=>{void readAlertStatus(account).then(s=>update(s.ready?'交易提醒已开启：使用已验证的邮箱或 TG 接收订单消息':'交易提醒渠道待配置；已有订单操作不受影响')).catch(()=>update('交易提醒状态待核验；已有订单操作不受影响'));};
    load();window.addEventListener(ALERT_CHANGED,load);
    return()=>{gone=true;window.removeEventListener(ALERT_CHANGED,load);};
  },[account]);
  if(!account||!alertsEnabled)return null;
  return <p className="text-xs font-medium text-muted-foreground" role="status">{state.wallet===account.toLowerCase()?state.text:pending}</p>;
}
export function OrderAlertsPanel({orderId,chainId}:{orderId:number;chainId:number}){
  const{account,provider}=useWalletContext();
  const[data,setData]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const current=useRef('');current.current=`${account?.toLowerCase()}:${chainId}:${orderId}`;
  useEffect(()=>{setData(null);setError('');setBusy(false);},[account,chainId,orderId]);
  const load=async()=>{
    if(!account||!provider||busy)return;const wallet=account,key=current.current;setBusy(true);
    try{await loginAlerts(wallet,provider);const response=await alertsRequest(`/orders/${chainId}/${orderId}`,wallet);if(current.current===key){setData(response);setError('');}}
    catch(e){if(current.current===key)setError(errorText(e));}
    finally{if(current.current===key)setBusy(false);}
  };
  return <section className="space-y-2 rounded-lg border border-border p-3">
    <h3 className="text-sm font-semibold">订单交易提醒</h3>
    <ActionButton size="sm" variant="ghost" disabled={busy||!alertsEnabled} onClick={()=>{void load();}}>{busy?'正在核验提醒记录...':'查看提醒状态（仅相关交易方）'}</ActionButton>
    {error&&<p className="text-xs text-amber-300">{error}</p>}
    {data?.records?.map((r:any,i:number)=><div key={i} className="text-xs"><strong>{r.title} · {r.state==='active'?'当前提醒':r.state==='expired'?'已到期':r.state==='orphaned'?'链上回滚待核验':'已处理'}</strong><p>{r.state==='active'?`下一步：${r.responsible} · ${r.action}`:'历史提醒，不再按此待办催办。'}</p><p>截止：{r.deadline?new Date(r.deadline).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+' 北京时间':'链上未设置'}</p><p>{r.recipient==='self'?r.deliveries.map((d:any)=>`${d.kind}：${({sent:'发送已确认',failed:'发送失败',unknown:'结果未确认',queued:'排队中',processing:'处理中',cancelled:'待办已停止'} as any)[d.state]||d.state}`).join('；')||'暂无发送记录':`对方提醒：${r.summary}`}</p></div>)}
    <p className="text-xs text-muted-foreground">发送记录不表示已读，不决定扣罚。已有订单操作不受提醒状态限制。</p>
  </section>;
}
