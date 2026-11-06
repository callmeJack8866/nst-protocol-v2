#!/bin/bash
set -euo pipefail
certbot=/opt/nst-ip-acme/venv/bin/certbot
"$certbot" renew --dry-run --run-deploy-hooks --no-random-sleep-on-renew --cert-name nst-public-ip --config-dir /etc/nst-ip-acme/production --work-dir /var/lib/nst-ip-acme/work --logs-dir /var/log/nst-ip-acme/production --deploy-hook /opt/nst-ip-acme/reload-nginx.sh --non-interactive
systemctl start nst-ip-cert-renew.service
systemctl show nst-ip-cert-renew.service -p Result -p ExecMainStatus
systemctl is-enabled nst-ip-cert-renew.timer
systemctl is-active nst-ip-cert-renew.timer
systemctl is-enabled certbot.timer
printf 'ORIGINAL_CERTBOT='; /usr/bin/certbot --version
printf 'TLS_CSP_HEADERS\n'; curl --noproxy '*' -fsS -D - -o /dev/null https://165.154.40.91/nst/orders | grep -Ei '^HTTP/|^content-security-policy:|^cache-control:'
printf 'OTHER_DOMAIN_TLS\n'; curl --noproxy '*' --resolve ageofmagic.org:443:127.0.0.1 -fsS -o /dev/null -w 'OTHER_DOMAIN_HTTPS=%{http_code} TLS_VERIFY=%{ssl_verify_result}\n' https://ageofmagic.org/
printf 'FRONTEND_IMMUTABLE\n'; sha256sum -c /var/backups/nst-ip-https-20261025/frontend.sha256 | tail -3
printf 'RENEWAL_CONFIGURATION\n'; grep -E '^(authenticator|server|webroot_path|preferred_profile|ip_addresses|deploy_hook)' /etc/nst-ip-acme/production/renewal/nst-public-ip.conf || true
printf 'NO_DEDICATED_ALERT_WORKER\n'; test ! -e /opt/nst/alerts && echo 'alerts remain undeployed; binding not enabled'
