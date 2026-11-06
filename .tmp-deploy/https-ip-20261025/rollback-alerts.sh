#!/bin/bash
set -euo pipefail
backup=/var/backups/nst-alerts-e2e-20261025
target=/etc/nginx/sites-enabled/feedengine
sha256sum -c "$backup/nginx.after.sha256"
test "$(sha256sum "$backup/feedengine.original" | cut -d' ' -f1)" = 5a8afecd3b59e943687eb37f5fe4eb0306e4e43cc21ad9c1d2dc80b751d61aac
if [ "${1:---check}" != --apply ]; then printf 'ALERT_ROLLBACK_PREFLIGHT_OK no mutation\n'; exit 0; fi
cp -a /etc/nst-alerts/alerts.env "$backup/alerts.env.before-rollback"
cp -a "$target" "$backup/feedengine.before-rollback"
python3 -c 'import pathlib,re;p=pathlib.Path("/etc/nst-alerts/alerts.env");s=p.read_text();s=re.sub(r"(?m)^ALERTS_BINDING_REQUIRED=.*$","ALERTS_BINDING_REQUIRED=\"false\"",s);s=re.sub(r"(?m)^ALERTS_ENABLED=.*$","ALERTS_ENABLED=\"false\"",s);p.write_text(s)'
systemctl disable --now nst-alerts-worker.service nst-alerts-api.service
cp -a "$backup/feedengine.original" "$target"
nginx -t
systemctl reload nginx
curl --noproxy '*' -fsS -o /dev/null -w 'HTTP_RESTORED=%{http_code}\n' http://165.154.40.91/nst/orders
curl --noproxy '*' -fsS -o /dev/null -w 'HTTPS_RETAINED=%{http_code}\n' https://165.154.40.91/nst/orders
sha256sum -c "$backup/frontend.sha256" | tail -2
test -s /var/lib/nst-alerts/alerts.db
printf 'ALERT_ROLLBACK_APPLIED database and audit retained; other keepers untouched\n'
