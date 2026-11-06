#!/bin/bash
set -euo pipefail
base=/var/backups/nst-ip-https-20261025
if [ ! -e "$base/feedengine.original" ]; then
  test "$(sha256sum /etc/nginx/sites-enabled/feedengine | cut -d' ' -f1)" = 51b69ba47d7fd641fd15da2fd8991b2dc57e9172dcafec6a18f05690cc2ba946
  install -d -m 700 "$base"
  cp -a /etc/nginx/sites-enabled/feedengine "$base/feedengine.original"
  sha256sum /etc/nginx/sites-enabled/feedengine /etc/nginx/sites-available/ageofmagic.org /opt/nst/app/frontend/index.html > "$base/baseline.sha256"
  find /opt/nst/app/frontend -type f -exec sha256sum '{}' + | sort > "$base/frontend.sha256"
  systemctl is-active nginx > "$base/nginx.active"
fi
test ! -e /etc/systemd/system/nst-ip-cert-renew.service
test ! -e /etc/systemd/system/nst-ip-cert-renew.timer
if ! /opt/nst-ip-acme/venv/bin/python -m pip --version >/dev/null 2>&1; then
  if ! python3 -m venv /opt/nst-ip-acme/venv; then
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3-venv
    python3 -m venv /opt/nst-ip-acme/venv
  fi
fi
/opt/nst-ip-acme/venv/bin/python -m pip install --disable-pip-version-check 'certbot>=5.4'
/opt/nst-ip-acme/venv/bin/certbot --version
/opt/nst-ip-acme/venv/bin/python -m pip freeze > "$base/certbot-packages.txt"
install -d -m 755 /var/lib/nst-ip-acme/www/.well-known/acme-challenge
install -d -m 700 /etc/nst-ip-acme /var/lib/nst-ip-acme/work /var/log/nst-ip-acme
printf 'ISOLATED_CERTBOT_READY\n'
sha256sum /etc/nginx/sites-available/ageofmagic.org /opt/nst/app/frontend/index.html
printf 'EXISTING_CERTBOT_UNCHANGED='; /usr/bin/certbot --version
printf 'CORS_PREFLIGHT\n'
curl --noproxy '*' -sS -X OPTIONS -H 'Origin: https://165.154.40.91' -H 'Access-Control-Request-Method: POST' -D - -o /dev/null http://165.154.40.91/api/health | grep -Ei '^HTTP/|^access-control-'
