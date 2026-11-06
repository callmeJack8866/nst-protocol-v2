#!/bin/bash
set -eu
printf 'IP_SITE_SOURCE\n'
sed -E '/[Pp]assword|[Ss]ecret|[Tt]oken|[Aa]pi[-_][Kk]ey/d' /etc/nginx/sites-enabled/feedengine
printf 'SHARED_BASELINE_HASHES\n'
sha256sum /etc/nginx/sites-enabled/feedengine /etc/nginx/sites-available/ageofmagic.org /opt/nst/app/frontend/index.html
printf 'VENV_CAPABILITY\n'; dpkg-query -W python3-venv python3.12-venv 2>/dev/null || true
printf 'NST_PUBLIC_ASSET_REFERENCES\n'
grep -oE '(src|href)="[^"]+"' /opt/nst/app/frontend/index.html | head -15
printf 'NST_EMBEDDED_SERVICE_URLS\n'
find /opt/nst/app/frontend/assets -maxdepth 1 -type f -name '*.js' -print0 | xargs -0 grep -ohE 'https?://[a-zA-Z0-9.:-]+[^"<>`[:space:]]{0,60}' | grep -E '165\.154\.40\.91|feedengine|nst-api' | sed -E 's/[?].*$//' | sort -u | head -20 || true
printf 'SERVER_PUBLIC_HTTP\n'; curl --noproxy '*' -fsS -o /dev/null -w 'NST_HTTP_STATUS=%{http_code}\n' http://165.154.40.91/nst/orders
printf 'CERT_TOOL_PACKAGES\n'; python3 --version; openssl version
