const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),service=path.join(root,'services/trade-alerts'),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const baseline=JSON.parse(fs.readFileSync(path.join(__dirname,'baseline.json'),'utf8')),records=[];
function run(label,command,cwd=root,extra={}){
  const startedAt=new Date().toISOString(),r=spawnSync('cmd.exe',['/d','/s','/c',command],{cwd,encoding:'utf8',env:{...process.env,...extra},timeout:240000,maxBuffer:32*1024*1024,windowsHide:true});
  const record={label,command,cwd,inputs:extra,startedAt,exitStatus:r.status,signal:r.signal,stdout:r.stdout||'',stderr:r.stderr||'',error:r.error?.message||null};records.push(record);console.log(label+': exit='+r.status);save();return r;
}
function save(){fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify({scope:baseline.scope,published:false,realDeliveryAccepted:false,mandatoryBindingEnabled:false,records},null,2));}
for(const item of baseline.manifest)if(sha(fs.readFileSync(path.join(__dirname,'original',item.file)))!==item.before)throw Error('BASELINE_HASH_DRIFT '+item.file);
const oldHook=fs.readFileSync(path.join(__dirname,'original/frontend/src/hooks/useContracts.ts'),'utf8');
records.push({label:'preserved baseline',command:'SHA256 original files; inspect original shared hook',inputs:{files:baseline.manifest},exitStatus:0,stdout:`BASELINE_HASHES_VERIFIED files=${baseline.manifest.length}\nORIGINAL_SHARED_NOTIFICATION_GATE=${oldHook.includes('requireTradingChannel')}\n`,stderr:''});save();
run('service build','npm.cmd run build',service);
run('service tests including real loopback HTTP','npm.cmd test',service);
run('frontend and preserved business regressions','node --test test/trade-alerts-ui.test.cjs test/order-detail-currency.test.cjs test/cancellation-result.test.cjs test/order-cancellation.test.mjs test/quote-template.test.cjs test/quote-condition-design.test.cjs test/quote-collapse.test.cjs');
run('frontend production build','npm.cmd run build',path.join(root,'frontend'));
const db=path.join(__dirname,`runtime-smoke-${Date.now()}.db`).replaceAll('\\','/');
const env={DATABASE_URL:'file:'+db,ALERTS_ENABLED:'false',ALERTS_BINDING_REQUIRED:'false',ALERTS_LIVE_ACCEPTANCE_CONFIRMED:'false',CONTACT_ENCRYPTION_KEY:'',ATTESTATION_PRIVATE_KEY:'',SMTP_HOST:'',SMTP_USER:'',SMTP_PASSWORD:'',SMTP_FROM:'',TG_BOT_TOKEN:'',TG_BOT_USERNAME:'',ALERTS_RPC_URL:'',ALERTS_CORE_ADDRESS:'',ALERTS_SETTLEMENT_ADDRESS:'',ALERTS_FEED_ADDRESS:'',ALERTS_START_BLOCK:'',PUBLIC_WEB_URL:'http://127.0.0.1:5173'};
run('real Prisma migration','npm.cmd run migrate',service,env);
run('disabled API and worker process smoke','node ../../.tmp-deploy/trade-alerts-20261025/smoke.cjs',service,env);
run('consistent SQLite backup','node scripts/backup.cjs',service,env);
run('Prisma migration status','npx.cmd --no-install prisma migrate status',service,env);
const isolated=path.join(__dirname,'isolated-service');fs.mkdirSync(path.join(isolated,'scripts'),{recursive:true});fs.mkdirSync(path.join(isolated,'src/generated'),{recursive:true});for(const file of['scripts/sync-abi.cjs','src/generated/abi.json'])fs.copyFileSync(path.join(service,file),path.join(isolated,file));
run('standalone package ABI validation','node scripts/sync-abi.cjs',isolated);
const failed=records.filter(r=>r.exitStatus!==0);console.log('VERIFICATION_FINISHED records='+records.length+' failed='+failed.length);process.exitCode=failed.length?1:0;
