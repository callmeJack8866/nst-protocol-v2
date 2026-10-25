#!/usr/bin/env bash
set -euo pipefail
app=/opt/feedengine/app/feed-engine-backend
incoming="/tmp/nst-dynamic-incoming-$(date +%s)"
backup="/opt/feedengine/backups/nst-dynamic-20261013-$(date +%s)"
test "$(readlink -f "$app")" = "$app"
mkdir -p "$incoming" "$backup"
tar -xzf /tmp/nst-dynamic-backend-20261013.tgz -C "$incoming"
test -f "$incoming/files.txt"
state() { pm2 jlist | node -e 'const fs=require("fs");console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,"utf8")).map(p=>({name:p.name,pid:p.pid,status:p.pm2_env.status,restarts:p.pm2_env.restart_time}))));'; }
state > "$incoming/before.json"
while IFS= read -r file; do
 case "$file" in src/services/nst-sync.service.ts|src/services/event-listener.service.ts|src/services/nst-dynamic-tier.ts|dist/services/nst-sync.service.js|dist/services/event-listener.service.js|dist/services/nst-dynamic-tier.js) ;; *) exit 20;; esac
 mkdir -p "$backup/$(dirname "$file")"
 if test -f "$app/$file"; then cp -p "$app/$file" "$backup/$file"; else printf '%s\n' "$file" >> "$backup/new-files.txt"; fi
done < "$incoming/files.txt"
cp "$incoming/files.txt" "$backup/files.txt"
for file in nst-sync.service event-listener.service nst-dynamic-tier; do node --check "$incoming/dist/services/$file.js"; done
restore() {
 while IFS= read -r file; do
  if test -f "$backup/$file"; then cp -p "$backup/$file" "$app/$file"; else rm -f -- "$app/$file"; fi
 done < "$backup/files.txt"
 pm2 restart feedengine-backend
}
trap restore ERR
while IFS= read -r file; do cp "$incoming/$file" "$app/$file"; done < "$incoming/files.txt"
pm2 restart feedengine-backend
state > "$incoming/after.json"
node - "$incoming" <<'NODE'
const fs=require('fs'),dir=process.argv[2],before=JSON.parse(fs.readFileSync(dir+'/before.json')),after=JSON.parse(fs.readFileSync(dir+'/after.json'));
for(const name of ['nst-initial-feed-keeper','nst-margin-keeper'])if(JSON.stringify(before.find(x=>x.name===name))!==JSON.stringify(after.find(x=>x.name===name)))throw Error('Keeper state changed');
if(after.find(x=>x.name==='feedengine-backend')?.status!=='online')throw Error('Backend not online');
console.log('KEEPERS_UNCHANGED');
NODE
while IFS= read -r file; do sha256sum "$app/$file"; done < "$incoming/files.txt"
printf 'BACKEND_BACKUP=%s\n' "$backup"
trap - ERR
