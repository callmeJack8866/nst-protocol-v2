#!/bin/bash
set -euo pipefail
release=/opt/nst-alerts/releases/20261031-reliability-v1
test ! -e "$release"
cd /opt/nst-alerts/current
sha256sum -c /tmp/nst-https-ip-20261025-alerts-reliability-service-before.sha256
modules=$(readlink -f node_modules)
case "$modules" in /opt/nst-alerts/releases/*/node_modules) ;; *) exit 1;; esac
install -d -m 755 "$release"
tar -xzf /tmp/nst-https-ip-20261025-alerts-reliability-service.tgz -C "$release"
cd "$release"
sha256sum -c /tmp/nst-https-ip-20261025-alerts-reliability-service.sha256
ln -s "$modules" node_modules
ln -s /etc/nst-alerts/alerts.env .env
runuser -u nstalerts -- node <<'JS'
const{loadConfig}=require('./dist/config'),{PrismaClient}=require('@prisma/client'),{ChainReader,Indexer}=require('./dist/chain'),{Jobs}=require('./dist/jobs'),{workerError}=require('./dist/worker');
(async()=>{
 const live=new PrismaClient(),copy='/var/lib/nst-alerts/backups/reliability-preflight-'+Date.now()+'.db';await live.$executeRawUnsafe(`VACUUM INTO '${copy}'`);await live.$disconnect();
 const db=new PrismaClient({datasources:{db:{url:'file:'+copy}}}),base=loadConfig(),c={...base,chain:{...base.chain,rpc:'https://bsc-testnet-rpc.publicnode.com',stateRpc:'https://bsc-testnet-rpc.publicnode.com',batch:50000}},r=new ChainReader(db,c),j=new Jobs(db,c,{send:async()=>{throw Error('PREFLIGHT_NO_SEND')}},id=>r.read(id)),ix=new Indexer(db,r,j);const before=await db.chainCursor.findFirst({where:{id:{startsWith:'nst:'}}});const start=Date.now();
 try{let progress;for(let i=0;i<35;i++){progress=await ix.tick();console.log(JSON.stringify({preflight:i,...progress}));if(!progress.behind)break;if(Date.now()-start>190000)throw Error('PREFLIGHT_TIME_BUDGET');}if(progress.behind)throw Error('PREFLIGHT_NOT_CAUGHT_UP');console.log(JSON.stringify({result:'PREFLIGHT_CAUGHT_UP',before:before.blockNumber,after:progress.scannedTo,elapsedMs:Date.now()-start,database:copy,externalSends:0}));}
 catch(e){console.log(JSON.stringify(workerError('preflight',e)));throw Error('CANDIDATE_PREFLIGHT_FAILED');}
 finally{r.destroy();await db.$disconnect();}
})().catch(()=>{console.error('RELIABILITY_PREFLIGHT_FAILED');process.exitCode=1;});
JS
