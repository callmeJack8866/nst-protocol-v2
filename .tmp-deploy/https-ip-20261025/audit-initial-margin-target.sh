#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
test "$(readlink -f .)" = /opt/nst-alerts/releases/20261104-initial-margin-target-v1
sha256sum -c /var/backups/nst-initial-margin-target-service-20261104/after.sha256
runuser -u nstalerts -- node <<'JS'
const{loadConfig}=require('./dist/config'),{db}=require('./dist/store'),{ChainReader}=require('./dist/chain'),{sellerInitialMarginRequirement}=require('./dist/domain');
(async()=>{const c=loadConfig(),r=new ChainReader(db,c);try{const s=await r.read(239),o=await r.core.getOrder(239,{blockTag:s.blockNumber});if(s.requiredMargin!==sellerInitialMarginRequirement(o))throw Error('ALERT_TARGET_MISMATCH');console.log(JSON.stringify({order239:{block:s.blockNumber,required:s.requiredMargin,deadline:s.marginDeadline,initialTargetVerified:true},bindingRequired:c.required,transactions:0}));}finally{r.destroy();await db.$disconnect();}})().catch(e=>{console.error(JSON.stringify({stage:'target-audit',code:e.code||e.name}));process.exitCode=1;});
JS
python3 <<'PY'
import sqlite3,pathlib,json
before=pathlib.Path('/var/lib/nst-alerts/backups/alerts-2026-11-04T10-49-16-516Z.db')
old=sqlite3.connect('file:'+str(before)+'?mode=ro',uri=True)
live=sqlite3.connect('file:/var/lib/nst-alerts/alerts.db?mode=ro',uri=True)
rows=old.execute("select id,state,attempts,providerId from Outbox where state in ('sent','unknown')").fetchall()
for row in rows:
 assert live.execute('select id,state,attempts,providerId from Outbox where id=?',(row[0],)).fetchone()==row
print(json.dumps({'previousDeliveriesPreserved':len(rows),'databaseRecreated':False}))
old.close();live.close()
PY
systemctl is-active nst-alerts-api.service nst-alerts-worker.service
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\nINITIAL_MARGIN_TARGET_AUDIT_VERIFIED\n'
