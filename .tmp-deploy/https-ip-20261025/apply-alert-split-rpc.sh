#!/bin/bash
set -euo pipefail
release=/opt/nst-alerts/current
backup=/var/backups/nst-alerts-e2e-20261025
for name in config chain worker api; do
 if [ ! -e "$backup/$name.js.before-split" ]; then cp -a "$release/dist/$name.js" "$backup/$name.js.before-split"; fi
 install -m 644 "/tmp/nst-https-ip-20261025-$name.js" "$release/dist/$name.js"
 install -m 644 "/tmp/nst-https-ip-20261025-$name.ts" "$release/src/$name.ts"
done
python3 -c 'import pathlib,re;p=pathlib.Path("/etc/nst-alerts/alerts.env");s=p.read_text();line="ALERTS_STATE_RPC_URL=\"https://bsc-testnet-dataseed.bnbchain.org\"";s=re.sub(r"(?m)^ALERTS_STATE_RPC_URL=.*$",line,s) if re.search(r"(?m)^ALERTS_STATE_RPC_URL=",s) else s+"\n"+line+"\n";p.write_text(s)'
systemctl restart nst-alerts-api.service nst-alerts-worker.service
sleep 3
cd "$release"
/usr/bin/node -e 'const c=require("./dist/config").loadConfig();console.log(JSON.stringify({logRpc:new URL(c.chain.rpc).hostname,stateRpc:new URL(c.chain.stateRpc).hostname,required:c.required}));'
systemctl is-active nst-alerts-api.service nst-alerts-worker.service
