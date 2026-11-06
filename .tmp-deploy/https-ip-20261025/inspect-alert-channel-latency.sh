#!/bin/bash
set -euo pipefail
systemctl show nst-alerts-worker.service --property=ActiveState --property=SubState --property=NRestarts --property=ActiveEnterTimestamp --no-pager
printf 'RECENT_ERROR_COUNTS\n'
journalctl -u nst-alerts-worker.service --since '30 minutes ago' --no-pager -o cat | awk '/NST_ALERTS_TG_POLL_FAILED/{tg++}/NST_ALERTS_WORKER_TICK_FAILED/{chain++}/NST_ALERTS_WORKER_START_FAILED/{start++}END{printf "tg_poll_failed=%d chain_tick_failed=%d worker_start_failed=%d\n",tg,chain,start}'
cd /opt/nst-alerts/current
sha256sum src/worker.ts src/bindings.ts src/transports.ts
node <<'JS'
const {loadConfig}=require('./dist/config');
const {createTransports}=require('./dist/transports');
const {db}=require('./dist/store');
(async()=>{
 const c=loadConfig(),t=createTransports(c);
 const emailAddress=s=>{const m=String(s).match(/<([^>]+)>/);return(m?m[1]:String(s)).trim().toLowerCase();};
 const from=emailAddress(c.smtp.from),user=emailAddress(c.smtp.user);
 console.log(JSON.stringify({smtpHost:c.smtp.host,smtpPort:c.smtp.port,smtpTLS:c.smtp.secure,fromDomain:from.split('@')[1]||null,fromMatchesLogin:from===user,webUsesIP:/^https:\/\/\d+\.\d+\.\d+\.\d+/.test(c.web),required:c.required}));
 const hb=await db.rateLimit.findUnique({where:{key:'worker-heartbeat'}});
 console.log(JSON.stringify({workerHeartbeatExpiresAt:hb?.expiresAt,workerHeartbeatHealthy:!!hb&&hb.expiresAt>new Date()}));
 for(let i=0;i<3;i++){const start=Date.now();try{const r=await t.telegram('getMe',{});console.log(JSON.stringify({probe:'telegram-getMe',ok:r.ok,elapsedMs:Date.now()-start}));}catch{console.log(JSON.stringify({probe:'telegram-getMe',ok:false,elapsedMs:Date.now()-start}));}}
 const info=await t.telegram('getWebhookInfo',{});
 console.log(JSON.stringify({probe:'telegram-webhook-info',ok:info.ok,webhookConfigured:!!info.result?.url,pendingUpdateCount:info.result?.pending_update_count??null,lastErrorDate:info.result?.last_error_date??null}));
 await db.$disconnect();
})().catch(async()=>{console.error('READ_ONLY_CHANNEL_PROBE_FAILED');await db.$disconnect();process.exitCode=1;});
JS
