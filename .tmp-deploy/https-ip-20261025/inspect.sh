#!/bin/bash
set -eu
date -u '+UTC=%Y-%m-%dT%H:%M:%SZ'
cat /etc/os-release | head -6
printf 'NGINX_VERSION\n'; nginx -v 2>&1
printf 'LISTENERS\n'; ss -ltnp | awk 'NR==1 || $4 ~ /:(80|443)$/'
printf 'NGINX_PUBLIC_ROUTING\n'
nginx -T 2>&1 | awk '/^# configuration file / || /^[[:space:]]*(listen|server_name|root|ssl_certificate|ssl_certificate_key|location)[[:space:]]/ || /^[[:space:]]*include[[:space:]].*(sites-enabled|conf.d)/'
printf 'CERTBOT\n'; command -v certbot || true; certbot --version 2>/dev/null || true
printf 'ACME_LOCATIONS\n'; ls -ld /etc/letsencrypt /opt/certbot /root/.acme.sh /var/www/html /opt/nst/app/frontend 2>/dev/null || true
printf 'FIREWALL\n'; ufw status 2>/dev/null || true
printf 'SYSTEMD_CERT_TIMERS\n'; systemctl list-timers --all --no-pager | awk 'NR==1 || /certbot|acme/'
printf 'SITE_LINKS\n'; find /etc/nginx/sites-enabled -maxdepth 1 -type l -printf '%f -> %l\n' 2>/dev/null || true
printf 'ALERT_SERVICE_PRESENCE\n'; test ! -e /opt/nst/alerts && echo 'dedicated alerts not deployed' || stat -c '%U %a %n' /opt/nst/alerts
