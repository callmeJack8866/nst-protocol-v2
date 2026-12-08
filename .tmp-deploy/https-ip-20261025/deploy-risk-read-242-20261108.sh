#!/bin/bash
set -euo pipefail
tag=risk-read-242-20261108
audit="/var/backups/nst-$tag"
target=/opt/nst/app/frontend
stage="/opt/nst/app/frontend.stage-$tag"
backup="/opt/nst/app/frontend.before-$tag"
incoming=/tmp/nst-https-ip-20261025
keeper=/home/ubuntu/nst-margin-keeper/.env
old=0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36
new=0x983C506D7b09959D32748d8b15bbF6Aeded5Da6f
test ! -e "$audit"; test ! -e "$stage"; test ! -e "$backup"
test "$(readlink -f "$target")" = "$target"
cd "$target"; sha256sum -c "$incoming-$tag-before.sha256"
install -d -m 700 "$audit"
cp -a "$keeper" "$audit/keeper.env.before"
cp "$incoming-$tag-before.sha256" "$audit/before.sha256"
cp "$incoming-$tag.sha256" "$audit/after.sha256"
sha256sum /etc/nst-alerts/alerts.env /etc/nginx/sites-enabled/feedengine /etc/nginx/sites-available/ageofmagic.org > "$audit/protected.sha256"
systemctl show nst-alerts-api.service nst-alerts-worker.service -p MainPID -p ActiveState > "$audit/services.before"
sudo -u ubuntu pm2 jlist > "$audit/pm2.before.json"
cp -a "$target" "$stage"
tar -xzf "$incoming-frontend-$tag.tgz" -C "$stage"
cd "$stage"; sha256sum -c "$audit/after.sha256"
chown -R www-data:www-data "$stage"
nginx -t
restore_on_error() {
    cp -a "$audit/keeper.env.before" "$keeper"
    sudo -u ubuntu env MARGIN_RISK_READER_ADDRESS="$old" pm2 restart nst-margin-keeper --update-env >/dev/null
    sudo -u ubuntu pm2 save >/dev/null
    if [[ -e "$backup" ]]; then
        if [[ -e "$target" ]]; then mv "$target" "$stage"; fi
        mv "$backup" "$target"
    fi
}
trap restore_on_error ERR
python3 - <<'PY'
from pathlib import Path
import re
p=Path('/home/ubuntu/nst-margin-keeper/.env')
s=p.read_bytes().decode()
old='0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36'
new='0x983C506D7b09959D32748d8b15bbF6Aeded5Da6f'
pattern=r'(?m)^(MARGIN_RISK_READER_ADDRESS=)'+re.escape(old)+r'([ \t]*\r?)$'
updated,count=re.subn(pattern,lambda m:m.group(1)+new+m.group(2),s)
assert count==1, 'Keeper reader baseline mismatch'
p.write_bytes(updated.encode())
PY
sudo -u ubuntu env MARGIN_RISK_READER_ADDRESS="$new" pm2 restart nst-margin-keeper --update-env >/dev/null
sudo -u ubuntu pm2 save >/dev/null
mv "$target" "$backup"; mv "$stage" "$target"
curl --noproxy '*' -fsS --max-time 15 -o "$audit/live-index.html" https://165.154.40.91/nst/orders
cmp "$target/index.html" "$audit/live-index.html"
sha256sum -c "$audit/protected.sha256"
systemctl show nst-alerts-api.service nst-alerts-worker.service -p MainPID -p ActiveState > "$audit/services.after"
cmp "$audit/services.before" "$audit/services.after"
sudo -u ubuntu pm2 jlist > "$audit/pm2.after.json"
python3 - <<'PY'
import json
from pathlib import Path
d=Path('/var/backups/nst-risk-read-242-20261108')
def entries(name):
    return {x['name']:{'pid':x['pid'],'status':x['pm2_env']['status'],'cwd':x['pm2_env'].get('pm_cwd'),'script':x['pm2_env'].get('pm_exec_path'),'reader':x['pm2_env'].get('MARGIN_RISK_READER_ADDRESS')} for x in json.loads((d/name).read_text())}
a,b=entries('pm2.before.json'),entries('pm2.after.json')
name='nst-margin-keeper'
for k in a:
    if k!=name: assert a[k]==b[k], 'Unrelated PM2 process changed'
assert b[name]['status']=='online'
assert b[name]['reader']=='0x983C506D7b09959D32748d8b15bbF6Aeded5Da6f'
assert a[name]['cwd']==b[name]['cwd'] and a[name]['script']==b[name]['script']
print(json.dumps({'keeperBefore':a[name],'keeperAfter':b[name],'otherProcessesUnchanged':True}))
PY
bash "$incoming-rollback-risk-read-242-20261108.sh" --check
trap - ERR
printf 'RISK_READ_242_DEPLOYED only frontend and margin-keeper reader address; existing orders/settlement/deadlines unchanged by deployment\n'
