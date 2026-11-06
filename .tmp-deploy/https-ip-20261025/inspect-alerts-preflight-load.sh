#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
runuser -u nstalerts -- node <<'JS'
const fs=require('fs'),{PrismaClient}=require('@prisma/client');
(async()=>{const dir='/var/lib/nst-alerts/backups',name=fs.readdirSync(dir).filter(x=>/^reliability-preflight-\d+\.db$/.test(x)).sort().at(-1),db=new PrismaClient({datasources:{db:{url:'file:'+dir+'/'+name}}});console.log(JSON.stringify({channels:await db.channel.count({where:{state:'active'}}),wallets:(await db.channel.findMany({where:{state:'active'},distinct:['wallet'],select:{wallet:true}})).length,snapshots:await db.orderSnapshot.count(),cursor:await db.chainCursor.findFirst({where:{id:{startsWith:'nst:'}}}),orders:(await db.orderSnapshot.findMany({take:20,orderBy:{id:'asc'}})).map(x=>{const s=JSON.parse(x.data);return{orderId:x.orderId,status:s.status,feedCycle:s.feedCycle,price:s.price};})}));await db.$disconnect();})();
JS
