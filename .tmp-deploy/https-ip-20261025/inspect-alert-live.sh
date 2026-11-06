#!/bin/bash
set -eu
systemctl show nst-alerts-api.service nst-alerts-worker.service -p ActiveState -p SubState -p Result -p NRestarts
journalctl -u nst-alerts-worker.service -n 12 --no-pager -o cat
cd /opt/nst-alerts/current
runuser -u nstalerts -- /usr/bin/node --dns-result-order=ipv4first -e 'const c=require("./dist/config").loadConfig(),t=require("./dist/transports").createTransports(c);(async()=>{for(const method of["getMe","getWebhookInfo"]){try{const r=await t.telegram(method,{});console.log(JSON.stringify({method,ok:r.ok,code:r.error_code,bot:r.result?.username,webhookPresent:!!r.result?.url}));}catch(e){console.log(JSON.stringify({method,error:e.code||"TRANSPORT_ERROR",cause:e.cause?.code||null}));}}})()'
