const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),service=path.join(root,'services/trade-alerts'),https=path.join(root,'.tmp-deploy/https-ip-20261025');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const record={createdAt:new Date().toISOString(),scope:'NST independent alert service; real cancellation order 232',mandatoryBinding:false,commands:[],evidence:{},files:[]};
function run(command,args,cwd=root,env=process.env){const r=spawnSync(command,args,{cwd,env,encoding:'utf8',input:'',maxBuffer:12*1024*1024});const row={command:[command,...args],cwd,stdin:'',stdout:r.stdout||'',stderr:r.stderr||'',exitStatus:r.status,error:r.error?.message};record.commands.push(row);return row;}
function success(r){if(r.exitStatus!==0)fs.writeFileSync(path.join(__dirname,'verification-failed-'+Date.now()+'.json'),JSON.stringify(record,null,2));assert.equal(r.exitStatus,0,JSON.stringify(r));return r;}
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'baseline.json'),'utf8')).manifest;
for(const m of manifest){assert.equal(hash(fs.readFileSync(path.join(__dirname,'original',m.file))),m.before);record.files.push({...m,after:hash(fs.readFileSync(path.join(root,m.file)))});}
success(run('cmd.exe',['/d','/s','/c','npm.cmd run build && npm.cmd test'],service));
assert.match(record.commands.at(-1).stdout,/pass 53/);
success(run(process.execPath,[path.join(__dirname,'probe-price.cjs'),'baseline']));
success(run(process.execPath,[path.join(__dirname,'probe-price.cjs'),'modified']));
success(run('cmd.exe',['/d','/s','/c',path.join(__dirname,'rollback.bat')]));
for(const name of ['inspect-alert-final.json','export-alert-final-audit.json','verify-alert-replay-restart.json','rollback-alerts-preflight.json','rollback-alerts-rehearsal.json','resume-alerts-rehearsal.json']){
 const r=JSON.parse(fs.readFileSync(path.join(https,name),'utf8'));assert.equal(r.exitStatus,0,name);record.evidence[name]=r;
}
for(const name of ['chain-to-delivery-proof.json','recipient-confirmation.json','order-notification-status.json'])record.evidence[name]=JSON.parse(fs.readFileSync(path.join(__dirname,name),'utf8'));
assert.equal(record.evidence['chain-to-delivery-proof.json'].exitStatus,0);assert.equal(record.evidence['chain-to-delivery-proof.json'].userConfirmedBoth,true);
const audit=record.evidence['export-alert-final-audit.json'].stdout;
for(const file of ['config','chain','domain','api','worker'])for(const kind of ['src','dist']){const name=`${kind}/${file}.${kind==='src'?'ts':'js'}`;assert.ok(audit.includes(hash(fs.readFileSync(path.join(service,name)))+'  '+name),'live hash mismatch '+name);}
assert.match(audit,/"required":false/);assert.match(audit,/"hasFundingKey":false/);
let patch='';
for(const m of manifest){const r=run('git',['-c','core.autocrlf=false','diff','--no-index','--',path.join(__dirname,'original',m.file),path.join(root,m.file)]);assert.equal(r.exitStatus,1);patch+=r.stdout.replace(/^diff --git .*$/m,`diff --git a/${m.file} b/${m.file}`).replace(/^--- .*$/m,`--- a/${m.file}`).replace(/^\+\+\+ .*$/m,`+++ b/${m.file}`);}
fs.writeFileSync(path.join(__dirname,'change.patch'),patch);
const replay=path.join(__dirname,'patch-replay-final');assert.ok(!fs.existsSync(replay),'do not overwrite prior replay');fs.mkdirSync(replay);
for(const m of manifest){const target=path.join(replay,m.file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(__dirname,'original',m.file),target);}
const isolated={...process.env,GIT_CEILING_DIRECTORIES:__dirname};
success(run('git',['-c','core.autocrlf=false','apply','--check',path.join(__dirname,'change.patch')],replay,isolated));
success(run('git',['-c','core.autocrlf=false','apply',path.join(__dirname,'change.patch')],replay,isolated));
for(const m of record.files)assert.equal(hash(fs.readFileSync(path.join(replay,m.file))),m.after);
const bundle=path.join(__dirname,'verified-release');assert.ok(!fs.existsSync(bundle));fs.mkdirSync(bundle);
const included=[];function copy(source,relative){const st=fs.statSync(source);if(st.isDirectory()){for(const name of fs.readdirSync(source))if(!['node_modules','.tmp'].includes(name))copy(path.join(source,name),relative+'/'+name);return;}assert.ok(!/(^|\/)(\.env|.*\.enc|.*\.db|.*\.db-wal|.*\.db-shm)$/.test(relative),relative);const dest=path.join(bundle,relative);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(source,dest);included.push({file:relative,sha256:hash(fs.readFileSync(source))});}
for(const name of ['src','dist','scripts','prisma','test','package.json','package-lock.json','tsconfig.json','README.md','.env.example'])copy(path.join(service,name),'services/trade-alerts/'+name);
for(const name of ['nginx-alerts.conf','nst-alerts-api.service','nst-alerts-worker.service','ACCEPTANCE.md','change.patch','chain-to-delivery-proof.json','recipient-confirmation.json','order-notification-status.json'])copy(path.join(__dirname,name),'delivery/'+name);
for(const name of ['rollback-alerts.sh','resume-alerts-after-rehearsal.sh','verify-alert-replay-restart.json','rollback-alerts-rehearsal.json','resume-alerts-rehearsal.json','export-alert-final-audit.json'])copy(path.join(https,name),'delivery/'+name);
record.limitations=['Only order cancellation was live end-to-end accepted; other business flows not individually live accepted','Long-downtime historical recovery requires historical-state RPC capability','No unrelated frontend release','Cancellation notification funds remain pending verification; receipt independently proves refund'];
record.archiveFiles=included;record.patchReplayVerified=true;record.result='PASS';
fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify(record,null,2));copy(path.join(__dirname,'verification.json'),'delivery/verification.json');
const archive=path.join(__dirname,'nst-alerts-e2e-release.zip');success(run('tar.exe',['-a','-cf',archive,'-C',bundle,'.']));
const unpack=path.join(__dirname,'archive-reopen-final');assert.ok(!fs.existsSync(unpack));fs.mkdirSync(unpack);success(run('tar.exe',['-xf',archive,'-C',unpack]));
for(const item of included)assert.equal(hash(fs.readFileSync(path.join(unpack,item.file))),item.sha256);
const reopen=run(process.execPath,['-e',`const m=require(${JSON.stringify(path.join(unpack,'services/trade-alerts/dist/domain.js'))});if(m.reminderTime(0,600)!==300)process.exit(1);console.log('ARCHIVE_EXECUTED_DOMAIN_OK')`],root,{...process.env,NODE_PATH:path.join(service,'node_modules')});success(reopen);
const delivery={archive:path.basename(archive),sha256:hash(fs.readFileSync(archive)),files:included.length,archiveReopened:true,archiveModuleExecuted:true,commands:record.commands.slice(-3),roles:{modified:path.basename(archive),patch:'change.patch',verification:'verification.json',rollback:'rollback.bat'}};
fs.writeFileSync(path.join(__dirname,'delivery.json'),JSON.stringify(delivery,null,2));
console.log(JSON.stringify({result:'PASS',tests:53,files:included.length,archiveSha256:delivery.sha256,patchReplay:true,rollbackLauncherPreflight:true,liveCancellationAndBothRecipientAcknowledgments:true,mandatoryBinding:false}));
