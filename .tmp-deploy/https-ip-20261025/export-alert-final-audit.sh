#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
sha256sum src/config.ts src/chain.ts src/domain.ts src/api.ts src/worker.ts dist/config.js dist/chain.js dist/domain.js dist/api.js dist/worker.js
sha256sum /etc/nginx/sites-enabled/feedengine /etc/nginx/sites-available/ageofmagic.org
runuser -u nstalerts -- node -e 'const fs=require("fs"),c=require("./dist/config").loadConfig(),{db}=require("./dist/store");(async()=>{try{const rows=await db.channel.findMany({where:{wallet:"0xfd6d2ee40c52880ba6f23423e39cea5011a46a5a"}});console.log(JSON.stringify({enabled:c.enabled,required:c.required,hasFundingKey:/^PRIVATE_KEY=/m.test(fs.readFileSync("/etc/nst-alerts/alerts.env","utf8")),boundKinds:rows.map(r=>r.kind),contactValuesEncrypted:rows.every(r=>r.encrypted&&!r.encrypted.includes("@"))}));}finally{await db.$disconnect();}})()'
if [ -f /tmp/nst-alerts-e2e.env ]; then rm -- /tmp/nst-alerts-e2e.env; fi
printf 'STAGING_SECRET_REMOVED canonical config retained\n'
systemctl is-enabled nst-alerts-api.service nst-alerts-worker.service
curl --noproxy '*' -fsS -o /dev/null -w 'NST_HTTPS=%{http_code}\n' https://165.154.40.91/nst/orders
curl --noproxy '*' -fsS -o /dev/null -w 'NST_HTTP=%{http_code}\n' http://165.154.40.91/nst/orders
curl --noproxy '*' --resolve ageofmagic.org:443:127.0.0.1 -fsS -o /dev/null -w 'OTHER_SITE_HTTPS=%{http_code}\n' https://ageofmagic.org/
