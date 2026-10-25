#!/usr/bin/env bash
set -euo pipefail
web_backup="$1"
backend_backup="$2"
mode="${3:---verify}"
[[ "$web_backup" =~ ^/opt/nst/app/frontend\.backup-[0-9]{8}-[0-9]{6}$ ]]
[[ "$backend_backup" =~ ^/opt/feedengine/backups/nst-dynamic-20261013-[0-9]+$ ]]
[[ "$mode" = '--verify' || "$mode" = '--apply' ]]
app=/opt/feedengine/app/feed-engine-backend
web=/opt/nst/app/frontend
test "$(readlink -f "$app")" = "$app"
test "$(readlink -f "$web")" = "$web"
grep -q 'index-BSekCspd.js' "$web_backup/index.html"
test "$(sha256sum "$web_backup/assets/index-BSekCspd.js" | cut -d' ' -f1)" = 'e1afded4ed8a642aad2429d3479d4bea90df23698543a9edabfea5f3f8cfd4b4'
grep -q 'index-D-wd4pxZ.js' "$web/index.html"
node - "$app" "$backend_backup" <<'NODE'
const fs=require('fs'),path=require('path'),crypto=require('crypto'),app=process.argv[2],backup=process.argv[3];
const manifest=JSON.parse(fs.readFileSync('/tmp/nst-dynamic-rollback-backend.json'));
const allowed=new Set(['src/services/nst-sync.service.ts','src/services/event-listener.service.ts','src/services/nst-dynamic-tier.ts','dist/services/nst-sync.service.js','dist/services/event-listener.service.js','dist/services/nst-dynamic-tier.js']);
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
if(manifest.length!==6)throw Error('Unexpected manifest');
for(const item of manifest){if(!allowed.has(item.file))throw Error('Unexpected path');if(hash(path.join(app,item.file))!==item.after)throw Error('Current backend drift');if(item.before!==null&&hash(path.join(backup,item.file))!==item.before)throw Error('Backup drift');if(item.before===null&&fs.existsSync(path.join(backup,item.file)))throw Error('Unexpected original');}
console.log('BACKEND_ROLLBACK_HASHES_VERIFIED files=6');
NODE
for name in nst-sync.service event-listener.service; do node --check "$backend_backup/dist/services/$name.js"; done
if [[ "$mode" = '--verify' ]]; then echo 'REMOTE_WEB_BACKEND_ROLLBACK_PREFLIGHT_OK'; exit 0; fi
test "$(id -u)" = '0'
nginx -t
preserved="/opt/nst/app/frontend.dynamic-rollback-$(date +%Y%m%d-%H%M%S)"
test ! -e "$preserved"
while IFS= read -r file; do
 case "$file" in src/services/nst-sync.service.ts|src/services/event-listener.service.ts|src/services/nst-dynamic-tier.ts|dist/services/nst-sync.service.js|dist/services/event-listener.service.js|dist/services/nst-dynamic-tier.js) ;; *) exit 20;; esac
 if test -f "$backend_backup/$file"; then cp -p "$backend_backup/$file" "$app/$file"; else rm -f -- "$app/$file"; fi
done < "$backend_backup/files.txt"
sudo -u ubuntu env HOME=/home/ubuntu pm2 restart feedengine-backend
mv "$web" "$preserved"
cp -a "$web_backup" "$web"
chown -R www-data:www-data "$web"
systemctl reload nginx
echo "REMOTE_WEB_BACKEND_ROLLBACK_APPLIED preserved=$preserved"
