#!/bin/bash
set -euo pipefail
release=/opt/nst-alerts/current
backup=/var/backups/nst-alerts-e2e-20261025
cp -an "$release/src/chain.ts" "$backup/chain.ts.before-rpc"
cp -an "$release/dist/chain.js" "$backup/chain.js.before-rpc"
cp -an /etc/nst-alerts/alerts.env "$backup/alerts.env.before-rpc"
install -m 644 /tmp/nst-https-ip-20261025-chain.ts "$release/src/chain.ts"
install -m 644 /tmp/nst-https-ip-20261025-chain.js "$release/dist/chain.js"
python3 -c 'import pathlib,re; p=pathlib.Path("/etc/nst-alerts/alerts.env");s=p.read_text();s,n=re.subn(r"(?m)^ALERTS_RPC_URL=.*$", "ALERTS_RPC_URL=\"https://bsc-testnet.drpc.org\"",s);assert n==1;p.write_text(s)'
systemctl restart nst-alerts-api.service nst-alerts-worker.service
for attempt in 1 2 3 4 5 6 7 8; do
  if curl --noproxy '*' -fsS http://127.0.0.1:3012/v1/policy | python3 -c 'import sys,json;x=json.load(sys.stdin);print(json.dumps({k:x[k] for k in ["required","ready","workerHealthy"]}));sys.exit(0 if x["workerHealthy"] and not x["required"] else 1)'; then break; fi
  sleep 2
done
systemctl is-active nst-alerts-api.service nst-alerts-worker.service
