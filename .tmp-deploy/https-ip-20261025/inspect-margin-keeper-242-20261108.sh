#!/bin/bash
set -euo pipefail
python3 - <<'PY'
from pathlib import Path
import re, json
folder=Path('/home/ubuntu/nst-margin-keeper')
print(json.dumps({'files':[p.name for p in folder.iterdir() if p.is_file()]}))
code=(folder/'margin-service.cjs').read_text()
print(json.dumps({'oldReaderOccurrences':code.lower().count('0xf4f5f843a475e28071c78dcb4b592a4ff48e8e36'),'readsEnv': 'process.env.MARGIN_RISK_READER_ADDRESS' in code,'dotenv': 'dotenv' in code}))
for p in [folder/'.env', folder/'deployed-addresses.json', folder/'deployed-addresses.bscTestnet.uups.json']:
    if not p.exists(): continue
    if p.name=='.env':
        match=re.search(r'^MARGIN_RISK_READER_ADDRESS=(.*)$',p.read_text(),re.M)
        print(json.dumps({'file':str(p),'reader':match.group(1) if match else None}))
    else:
        obj=json.loads(p.read_text()); print(json.dumps({'file':str(p),'reader':obj.get('MarginRiskReader')}))
PY
