#!/bin/bash
set -euo pipefail
sha256sum /opt/nst/app/frontend/index.html
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\n'
tar -czf /tmp/nst-https-ip-20261025-export-frontend-before-reminder-placement-20261104.tgz -C /opt/nst/app/frontend .
