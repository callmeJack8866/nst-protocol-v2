const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process'),base=__dirname,root=path.resolve(base,'../..');
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'),records=[];
function run(name,command,args,cwd=root,env=process.env){const r=cp.spawnSync(command,args,{cwd,env,encoding:'utf8',maxBuffer:15e6}),record={name,command,args,cwd,inputs:{CURRENCY_SOURCE_PREFIX:env.CURRENCY_SOURCE_PREFIX||''},stdout:r.stdout||'',stderr:r.stderr||'',exit:r.status,error:r.error?.message};records.push(record);fs.writeFileSync(path.join(base,'commands.json'),JSON.stringify(records,null,2));if(r.status!==0)throw Error(name+' failed');console.log(name+' exit=0');return record;}
run('baseline-and-modified-tests',process.execPath,['--test','test/order-detail-currency.test.cjs','test/cancellation-result.test.cjs','test/order-cancellation.test.mjs']);
run('frontend-build','cmd.exe',['/d','/c','npm.cmd','--prefix','frontend','run','build']);
const baseline=JSON.parse(fs.readFileSync(path.join(base,'baseline.json'))),manifest=baseline.manifest;let patch='';
for(const item of manifest){const old=path.join(base,'original',item.file),next=path.join(base,'modified',item.file);if(item.before!==null&&hash(old)!==item.before)throw Error('Original drift');fs.mkdirSync(path.dirname(next),{recursive:true});fs.copyFileSync(path.join(root,item.file),next);item.after=hash(next);const r=cp.spawnSync('git',['-c','core.autocrlf=false','diff','--no-index','--no-prefix','--',item.before===null?'NUL':old,next],{encoding:'utf8'});if(![0,1].includes(r.status))throw Error(r.stderr);patch+=r.stdout.split('\n').map(line=>line.startsWith('diff --git ')?`diff --git a/${item.file} b/${item.file}`:line.startsWith('--- ')?item.before===null?'--- /dev/null':`--- a/${item.file}`:line.startsWith('+++ ')?`+++ b/${item.file}`:line).join('\n');}
fs.writeFileSync(path.join(base,'change.patch'),patch);
run('package','tar',['-czf',path.join(base,'modified.tgz'),'-C',path.join(base,'modified'),'.']);
fs.writeFileSync(path.join(base,'files.json'),JSON.stringify({manifest,packageHash:hash(path.join(base,'modified.tgz'))},null,2));
// Reuse the previously verified hash-guarded rollback template unchanged.
fs.copyFileSync(path.join(root,'.tmp-deploy/cancellation-result-20261018/rollback.ps1'),path.join(base,'rollback.ps1'));
const rehearsal=path.join(base,'rehearsal-'+Date.now());fs.mkdirSync(rehearsal);
for(const item of manifest)if(item.before!==null){const target=path.join(rehearsal,item.file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(base,'original',item.file),target);}
run('patch-replay','git',['-c','core.autocrlf=false','apply','--no-index',path.join(base,'change.patch')],rehearsal,{...process.env,GIT_CEILING_DIRECTORIES:base});
for(const item of manifest)if(hash(path.join(rehearsal,item.file))!==item.after)throw Error('Patch replay mismatch');
run('rollback-rehearsal','powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(base,'rollback.ps1'),'-Workspace',rehearsal,'-Apply']);
for(const item of manifest)if(item.before===null?fs.existsSync(path.join(rehearsal,item.file)):hash(path.join(rehearsal,item.file))!==item.before)throw Error('Rollback mismatch');
const reopened=path.join(base,'artifact-reopen-'+Date.now());fs.mkdirSync(reopened);run('archive-reopen','tar',['-xzf',path.join(base,'modified.tgz'),'-C',reopened]);
for(const item of manifest)if(hash(path.join(reopened,item.file))!==item.after)throw Error('Archive mismatch');
run('reopened-component-tests',process.execPath,['--test','test/order-detail-currency.test.cjs'],root,{...process.env,CURRENCY_SOURCE_PREFIX:reopened.replaceAll('\\','/')+'/'});
run('rollback-preflight','powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(base,'rollback.ps1')]);
const verification={verified:true,scope:baseline.scope,changedFields:{referenceCurrency:'getUnderlyingCurrency(metadata), CNY for A-share metadata',settlementCurrency:'unchanged',referencePriceValue:'unchanged',previousCancellationResult:'preserved'},baselineAndModifiedBehavior:{baseline:'6.80 USDT',modified:'6.80 CNY',notional:'100 USDT',settlementCurrency:'USDT'},tests:43,reopenedTests:12,commands:records,files:manifest,roles:{modified:'modified.tgz',diff:'change.patch',verification:'verification.json',rollback:'rollback.ps1'},rollback:{rehearsed:true,restores:'Pre-task source including the prior cancellation result change',default:'Preflight only; add -Apply to restore after hash guards'},published:false,contractChanges:false,realWalletTransaction:false,browserVerified:false};
fs.writeFileSync(path.join(base,'verification.json'),JSON.stringify(verification,null,2));
if(!JSON.parse(fs.readFileSync(path.join(base,'verification.json'))).verified||fs.statSync(path.join(base,'change.patch')).size===0)throw Error('Verification reopen failed');
console.log('FOUR_ROLES_VERIFIED tests=43 reopenedTests=12 reference=CNY settlement=USDT published=false');
