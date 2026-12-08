#!/bin/bash
set -euo pipefail
systemctl list-units --all --type=service 'nst*' --no-pager
python3 - <<'PY'
import json, subprocess
for user in ["root", "ubuntu"]:
    run = subprocess.run(["sudo", "-u", user, "pm2", "jlist"], capture_output=True, text=True)
    try:
        entries = json.loads(run.stdout)
    except Exception:
        continue
    for entry in entries:
        env = entry.get("pm2_env", {})
        if "nst" not in str(entry.get("name", "")).lower() and "nst" not in str(env.get("pm_exec_path", "")).lower():
            continue
        print(json.dumps({"user":user,"name":entry.get("name"),"pid":entry.get("pid"),"cwd":env.get("pm_cwd"),"script":env.get("pm_exec_path"),"status":env.get("status"),"reader":env.get("MARGIN_RISK_READER_ADDRESS")}))
PY
for dir in /opt/nst/app /opt/nst-keeper /opt/nst; do
    if [ -d "$dir" ]; then
        printf 'DIRECTORY %s\n' "$dir"
        ls -d "$dir"/.env "$dir"/ecosystem* "$dir"/deployed-addresses* 2>/dev/null || true
    fi
done
