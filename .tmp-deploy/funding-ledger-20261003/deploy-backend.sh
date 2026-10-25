#!/usr/bin/env bash
set -euo pipefail
app=/opt/feedengine/app/feed-engine-backend
incoming=/tmp/nst-funding-ledger-20261003
backup="$app/.funding-backup-$(date +%Y%m%d-%H%M%S)"
cd "$app"
test "$(sha256sum dist/controllers/nst.controller.js | cut -d' ' -f1)" = f034569c9c421d7f88a58d57ca733df3829fe7c7dcca4b09c4d55c04b3f4d6f7
test "$(sha256sum src/controllers/nst.controller.ts | cut -d' ' -f1)" = aa28c419a4712a06ea1814157a29dce5916cfb8104553ecb0d29dab9497547c5
test -f "$incoming/files.txt"
pm2 jlist | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>console.log(JSON.stringify(JSON.parse(s).map(p=>({id:p.pm_id,name:p.name,pid:p.pid,status:p.pm2_env.status,restarts:p.pm2_env.restart_time})))));' > "$incoming/pm2-before.json"
mkdir -p "$backup"
cp "$incoming/files.txt" "$backup/files.txt"
while IFS= read -r file; do
    case "$file" in src/controllers/nst.controller.ts|src/services/nst-funding*|dist/controllers/nst.controller.js|dist/services/nst-funding*) ;; *) exit 30;; esac
    mkdir -p "$backup/$(dirname "$file")"
    if test -f "$app/$file"; then cp -p "$app/$file" "$backup/$file"; sha256sum "$app/$file" >> "$backup/original-sha256.txt"; else printf '%s\n' "$file" >> "$backup/new-files.txt"; fi
done < "$incoming/files.txt"
restore() {
    while IFS= read -r file; do
        if test -f "$backup/$file"; then cp -p "$backup/$file" "$app/$file"; else rm -f -- "$app/$file"; fi
    done < "$backup/files.txt"
    pm2 restart feedengine-backend
}
trap restore ERR
while IFS= read -r file; do
    mkdir -p "$app/$(dirname "$file")"
    cp "$incoming/$file" "$app/$file"
done < "$incoming/files.txt"
node --check dist/controllers/nst.controller.js
node --check dist/services/nst-funding.service.js
node --check dist/services/nst-funding-parser.js
pm2 restart feedengine-backend
pm2 jlist | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>console.log(JSON.stringify(JSON.parse(s).map(p=>({id:p.pm_id,name:p.name,pid:p.pid,status:p.pm2_env.status,restarts:p.pm2_env.restart_time})))));' > "$incoming/pm2-after.json"
node - "$incoming" <<'NODE'
const fs=require('fs'),p=process.argv[2];
const a=JSON.parse(fs.readFileSync(p+'/pm2-before.json')),b=JSON.parse(fs.readFileSync(p+'/pm2-after.json'));
for(const id of [1,2]) { const before=a.find(x=>x.id===id),after=b.find(x=>x.id===id);if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Unrelated keeper changed'); }
console.log('KEEPERS_UNCHANGED: initial-feed keeper and margin keeper retain pid/status/restart count');
NODE
while IFS= read -r file; do sha256sum "$app/$file"; done < "$incoming/files.txt"
printf 'BACKEND_BACKUP=%s\n' "$backup"
trap - ERR
