import type { BrowserProvider } from 'ethers';
export const alertsEnabled = import.meta.env.VITE_ALERTS_ENABLED === 'true';
const base = String(import.meta.env.VITE_NOTIFICATION_API_URL || '/nst-api').replace(/\/$/, '');
export type AlertChannel = { id:string;kind:'email'|'telegram';masked:string;state:string;verifiedAt:string };
export type AlertStatus = { ready:boolean;required:boolean;proof:string|null;channels:AlertChannel[];deliveryWarning?:boolean };
export type AlertPolicy = { enabled:boolean;required:boolean;ready:boolean;emailReady:boolean;telegramReady:boolean;workerHealthy:boolean;botUsername:string|null };
export const ALERT_REQUIRED = 'nst:alerts-required';
export const ALERT_CHANGED = 'nst:alerts-changed';
const sessionKey=(wallet:string)=>`nst-alerts:session:${wallet.toLowerCase()}`;
const proofKey=(wallet:string)=>`nst-alerts:proof:${wallet.toLowerCase()}`;
export function clearAlertProof(wallet:string){sessionStorage.removeItem(proofKey(wallet));window.dispatchEvent(new Event(ALERT_CHANGED));}
export async function alertsRequest<T=any>(path:string,wallet?:string,method='GET',body?:unknown):Promise<T>{
  let session:any=null;try{session=wallet?JSON.parse(sessionStorage.getItem(sessionKey(wallet))||'null'):null;}catch{}
  const response=await fetch(`${base}/v1${path}`,{method,headers:{'content-type':'application/json',...(session?.token?{authorization:`Bearer ${session.token}`}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
  const result=await response.json().catch(()=>({code:'ALERT_SERVICE_RESPONSE_INVALID'}));
  if(!response.ok){if(response.status===401&&wallet){sessionStorage.removeItem(sessionKey(wallet));sessionStorage.removeItem(proofKey(wallet));}throw Object.assign(new Error(result.code||'ALERT_SERVICE_UNAVAILABLE'),{status:response.status});}return result;
}
export async function loginAlerts(wallet:string,provider:BrowserProvider){
  try { const saved=JSON.parse(sessionStorage.getItem(sessionKey(wallet))||'null'); if(saved?.wallet===wallet.toLowerCase()&&new Date(saved.expiresAt).getTime()>Date.now())return saved; } catch {}
  const challenge=await alertsRequest<{id:string;message:string}>('/auth/challenge',undefined,'POST',{address:wallet});
  const signer=await provider.getSigner(wallet);
  const signature=await signer.signMessage(challenge.message);
  if((await signer.getAddress()).toLowerCase()!==wallet.toLowerCase())throw Error('钱包已切换，请重新验证提醒身份。');
  const session=await alertsRequest<{token:string;wallet:string;expiresAt:string}>('/auth/verify',undefined,'POST',{...challenge,signature});
  if(session.wallet!==wallet.toLowerCase())throw Error('提醒身份与钱包不匹配');
  sessionStorage.setItem(sessionKey(wallet),JSON.stringify(session));return session;
}
export function saveAlertStatus(wallet:string,status:AlertStatus,notify=true){if(status.ready&&status.proof)sessionStorage.setItem(proofKey(wallet),status.proof);else sessionStorage.removeItem(proofKey(wallet));if(notify)window.dispatchEvent(new Event(ALERT_CHANGED));}
export async function readAlertStatus(wallet:string){const result=await alertsRequest<AlertStatus>('/channels',wallet);saveAlertStatus(wallet,result,false);return result;}
function bytes(value:string){return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));}
export async function verifyReadinessProof(proof:string,wallet:string,jwk:JsonWebKey,now=Math.floor(Date.now()/1000)){
  try{const[body,signature,extra]=proof.split('.');if(extra||!body||!signature)return false;const payload=JSON.parse(new TextDecoder().decode(bytes(body)));
    if(payload.wallet!==wallet.toLowerCase()||payload.audience!=='nst-new-trade'||payload.chainId!==97||payload.ready!==true||!Number.isInteger(payload.version)||!Number.isInteger(payload.issuedAt)||!Number.isInteger(payload.expiresAt)||payload.issuedAt>now+30||payload.expiresAt<=now||payload.expiresAt-payload.issuedAt>300)return false;
    const key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);return await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,bytes(signature),new TextEncoder().encode(body));
  }catch{return false;}
}
async function offlineReady(wallet:string){try{const jwk=JSON.parse(import.meta.env.VITE_ALERTS_PUBLIC_JWK||'null'),proof=sessionStorage.getItem(proofKey(wallet));return !!jwk&&!!proof&&await verifyReadinessProof(proof,wallet,jwk);}catch{return false;}}
export async function requireTradingChannel(wallet:string|null,chainId:number|null,provider:BrowserProvider|null,action:string){
  if(!alertsEnabled)return;
  if(!wallet||!provider||chainId!==97)throw Error('请连接 BSC Testnet 钱包后再提交。');
  let policy:AlertPolicy;
  try{policy=await alertsRequest<AlertPolicy>('/policy');}
  catch{if(await offlineReady(wallet))return;window.dispatchEvent(new CustomEvent(ALERT_REQUIRED,{detail:{wallet,chainId,action}}));throw Error('提醒服务暂未核验：请检查交易提醒；已有订单操作不受影响。');}
  if(!policy.required)return;
  try{const status=await readAlertStatus(wallet);if(status.ready)return;}
  catch(error:any){if(![400,401,403].includes(error.status)&&await offlineReady(wallet))return;}
  window.dispatchEvent(new CustomEvent(ALERT_REQUIRED,{detail:{wallet,chainId,action}}));
  throw Error('提交前请至少绑定并验证邮箱或 TG。已填写订单保留，绑定后请再次确认提交。');
}
