#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
runuser -u nstalerts -- node <<'JS'
const fs=require('fs'),{PrismaClient}=require('@prisma/client');
(async()=>{const dir='/var/lib/nst-alerts/backups',name=fs.readdirSync(dir).filter(x=>/^reliability-preflight-\d+\.db$/.test(x)).sort().at(-1);for(const[label,url]of[['preflight','file:'+dir+'/'+name],['live','file:/var/lib/nst-alerts/alerts.db']]){const d=new PrismaClient({datasources:{db:{url}}});console.log(JSON.stringify({label,cursors:await d.chainCursor.findMany({where:{id:{startsWith:'nst:'}}})}));await d.$disconnect();}})();
JS
