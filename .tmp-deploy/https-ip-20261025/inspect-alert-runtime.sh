#!/bin/bash
set -eu
printf 'NODE\n'; command -v node; node --version; npm --version
printf 'SCOPED_SERVICE_STATE\n'; systemctl list-unit-files 'nst-alerts*' --no-pager || true
printf 'PORT_3012\n'; ss -ltn | awk 'NR==1 || $4 ~ /:3012$/'
printf 'RELEASE_DIRECTORIES\n'; for p in /opt/nst-alerts /etc/nst-alerts /var/lib/nst-alerts; do if [ -e "$p" ]; then stat -c '%a %U %n' "$p"; else printf 'absent %s\n' "$p"; fi; done
printf 'NGINX_BASELINE\n'; sha256sum /etc/nginx/sites-enabled/feedengine /etc/nginx/sites-available/ageofmagic.org
printf 'DISK\n'; df -h /opt
