#!/bin/bash
set -euo pipefail
/usr/sbin/nginx -t
/usr/bin/systemctl reload nginx
