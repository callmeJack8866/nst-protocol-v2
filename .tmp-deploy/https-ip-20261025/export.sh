#!/bin/bash
set -euo pipefail
prefix=/tmp/nst-https-ip-20261025-export-
install -m 600 -o ubuntu /var/backups/nst-ip-https-20261025/feedengine.original "${prefix}feedengine.original"
install -m 600 -o ubuntu /etc/nginx/sites-enabled/feedengine "${prefix}feedengine.live"
install -m 600 -o ubuntu /etc/nst-ip-acme/production/live/nst-public-ip/fullchain.pem "${prefix}public-fullchain.pem"
install -m 600 -o ubuntu /var/backups/nst-ip-https-20261025/frontend.sha256 "${prefix}frontend-baseline.sha256"
cmp /etc/nginx/sites-enabled/feedengine /tmp/nst-https-ip-20261025-feedengine-https.conf
cmp /etc/systemd/system/nst-ip-cert-renew.service /tmp/nst-https-ip-20261025-nst-ip-cert-renew.service
sha256sum /etc/nginx/sites-enabled/feedengine /etc/systemd/system/nst-ip-cert-renew.service /etc/systemd/system/nst-ip-cert-renew.timer /opt/nst-ip-acme/reload-nginx.sh
openssl x509 -in /etc/nst-ip-acme/production/live/nst-public-ip/fullchain.pem -noout -dates -ext subjectAltName
printf 'PUBLIC_ARTIFACTS_EXPORTED no private keys\n'
