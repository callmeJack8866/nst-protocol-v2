#!/bin/bash
set -eu
ps -eo pid,etime,args | grep -E 'nst-ip-acme/venv/bin/certbot|nst-https-ip-20261025-verify-renew' | grep -v grep || true
tail -n 30 /var/log/nst-ip-acme/production/letsencrypt.log | grep -E 'random delay|[Ss]imulat|[Rr]enew|[Ss]uccess|[Ff]ail|[Ww]ait' | tail -6 || true
