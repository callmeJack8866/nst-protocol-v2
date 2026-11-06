#!/bin/bash
set -euo pipefail
release=/opt/nst-alerts/releases/20261025-e2e-v1
backup=/var/backups/nst-alerts-e2e-20261025
package=/tmp/nst-alerts-e2e-service.tgz
if ! id nstalerts >/dev/null 2>&1; then useradd --system --home-dir /var/lib/nst-alerts --shell /usr/sbin/nologin nstalerts; fi
install -d -m 755 /opt/nst-alerts/releases
install -d -m 750 -o root -g nstalerts /etc/nst-alerts
install -d -m 700 -o nstalerts -g nstalerts /var/lib/nst-alerts
install -d -m 700 "$backup"
if [ ! -e "$backup/feedengine.original" ]; then
 test "$(sha256sum /etc/nginx/sites-enabled/feedengine | cut -d' ' -f1)" = 5a8afecd3b59e943687eb37f5fe4eb0306e4e43cc21ad9c1d2dc80b751d61aac
 cp -a /etc/nginx/sites-enabled/feedengine "$backup/feedengine.original"
 find /opt/nst/app/frontend -type f -exec sha256sum '{}' + | sort > "$backup/frontend.sha256"
fi
if [ ! -d "$release" ]; then
 install -d -m 755 "$release"
 tar -xzf "$package" -C "$release"
 sha256sum "$package" > "$backup/package.sha256"
else
 sha256sum -c "$backup/package.sha256"
fi
if [ -e /etc/nst-alerts/alerts.env ]; then cmp /etc/nst-alerts/alerts.env /tmp/nst-alerts-e2e.env; else install -m 640 -o root -g nstalerts /tmp/nst-alerts-e2e.env /etc/nst-alerts/alerts.env; fi
ln -sfn /etc/nst-alerts/alerts.env "$release/.env"
cd "$release"
npm ci --ignore-scripts --no-audit --no-fund
npm run generate
npm run build
chmod -R u=rwX,go=rX "$release"
runuser -u nstalerts -- ./node_modules/.bin/prisma migrate deploy
ln -sfn "$release" /opt/nst-alerts/current
install -m 644 /tmp/nst-alerts-e2e-nst-alerts-api.service /etc/systemd/system/nst-alerts-api.service
install -m 644 /tmp/nst-alerts-e2e-nst-alerts-worker.service /etc/systemd/system/nst-alerts-worker.service
systemd-analyze verify /etc/systemd/system/nst-alerts-api.service /etc/systemd/system/nst-alerts-worker.service
systemctl daemon-reload
systemctl enable --now nst-alerts-api.service nst-alerts-worker.service
for attempt in 1 2 3 4 5 6; do
 if curl --noproxy '*' -fsS http://127.0.0.1:3012/health; then break; fi
 sleep 1
done
node -e "const c=require('./dist/config').loadConfig();if(c.required||!c.ready)process.exit(1);console.log(JSON.stringify({enabled:c.enabled,required:c.required,ready:c.ready,startBlock:c.chain.startBlock}));"
cmp /etc/nginx/sites-enabled/feedengine "$backup/feedengine.original"
install -m 644 /tmp/nst-alerts-e2e-nginx-alerts.conf /etc/nginx/sites-enabled/feedengine
if ! nginx -t; then cp -a "$backup/feedengine.original" /etc/nginx/sites-enabled/feedengine; exit 1; fi
systemctl reload nginx
sha256sum /etc/nginx/sites-enabled/feedengine > "$backup/nginx.after.sha256"
sha256sum -c "$backup/frontend.sha256" | tail -2
printf 'ALERTS_API_WORKER_DEPLOYED bindingRequired=false\n'
