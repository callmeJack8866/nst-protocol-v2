#!/bin/bash
set -eu
grep -R -n -E 'random_sleep|random-sleep' /opt/nst-ip-acme/venv/lib/python3.12/site-packages/certbot/_internal --include='*.py' | head -15
/opt/nst-ip-acme/venv/bin/certbot renew --no-random-sleep-on-renew --quiet --cert-name nst-public-ip --config-dir /etc/nst-ip-acme/production --work-dir /var/lib/nst-ip-acme/work --logs-dir /var/log/nst-ip-acme/production --non-interactive
printf 'NONINTERACTIVE_NO_RANDOM_SLEEP_FLAG_ACCEPTED\n'
