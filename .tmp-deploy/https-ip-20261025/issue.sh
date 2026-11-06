#!/bin/bash
set -euo pipefail
certbot=/opt/nst-ip-acme/venv/bin/certbot
common=(--non-interactive --agree-tos --register-unsafely-without-email --preferred-profile shortlived --webroot --webroot-path /var/lib/nst-ip-acme/www --ip-address 165.154.40.91 --cert-name nst-public-ip)
"$certbot" certonly --staging "${common[@]}" --config-dir /etc/nst-ip-acme/staging --work-dir /var/lib/nst-ip-acme/work-staging --logs-dir /var/log/nst-ip-acme/staging
printf 'STAGING_IP_CHALLENGE_PASSED\n'
"$certbot" certonly "${common[@]}" --config-dir /etc/nst-ip-acme/production --work-dir /var/lib/nst-ip-acme/work --logs-dir /var/log/nst-ip-acme/production
openssl x509 -in /etc/nst-ip-acme/production/live/nst-public-ip/fullchain.pem -noout -issuer -subject -dates -ext subjectAltName -fingerprint -sha256
printf 'PUBLIC_IP_CERT_ISSUED\n'
