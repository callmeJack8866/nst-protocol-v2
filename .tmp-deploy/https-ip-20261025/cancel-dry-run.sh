#!/bin/bash
set -euo pipefail
for pid in $(pgrep -f '^/opt/nst-ip-acme/venv/bin/python /opt/nst-ip-acme/venv/bin/certbot renew --dry-run --run-deploy-hooks --cert-name nst-public-ip ' || true); do
  command=$(tr '\0' ' ' < "/proc/$pid/cmdline")
  case "$command" in
    '/opt/nst-ip-acme/venv/bin/python /opt/nst-ip-acme/venv/bin/certbot renew --dry-run --run-deploy-hooks --cert-name nst-public-ip '*) kill -TERM "$pid"; printf 'STOPPED_OWN_SLEEPING_DRY_RUN=%s\n' "$pid";;
    *) exit 1;;
  esac
done
/opt/nst-ip-acme/venv/bin/certbot --help all | grep -A 3 'random-sleep'
