const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process');
const base=__dirname,root=path.resolve(base,'../..');
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files=JSON.parse(fs.readFileSync(path.join(base,'files.json'))).manifest;
const rehearsal=path.join(base,'rehearsal-'+Date.now());fs.mkdirSync(rehearsal);
for(const item of files) {
  const target=path.join(rehearsal,item.file);fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(path.join(base,item.original||'original/'+item.file),target);
}
const patch=cp.spawnSync('git',['-c','core.autocrlf=false','apply','--no-index',path.join(base,'change.patch')],{cwd:rehearsal,env:{...process.env,GIT_CEILING_DIRECTORIES:base},encoding:'utf8'});
if(patch.status!==0)throw Error(patch.stderr);
for(const item of files)if(hash(path.join(rehearsal,item.file))!==item.after)throw Error('Patch replay mismatch');
const rollback=cp.spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(base,'rollback.ps1'),'-Workspace',rehearsal,'-Apply'],{encoding:'utf8'});
if(rollback.status!==0)throw Error(rollback.stderr);
for(const item of files)if(hash(path.join(rehearsal,item.file))!==item.before)throw Error('Rollback hash mismatch');
const reopened=path.join(base,'artifact-reopen-'+Date.now());fs.mkdirSync(reopened);
const extract=cp.spawnSync('tar',['-xzf',path.join(base,'modified.tgz'),'-C',reopened],{encoding:'utf8'});
if(extract.status!==0)throw Error(extract.stderr);
for(const item of files)if(hash(path.join(reopened,item.file))!==item.after)throw Error('Reopened package hash mismatch');
const test=cp.spawnSync(process.execPath,[path.join(base,'test-run.cjs'),path.join(reopened,'frontend/src/utils/sellerOrderTransaction.test.ts'),'reopened-tests.cjs'],{cwd:root,encoding:'utf8'});
fs.writeFileSync(path.join(base,'reopened-test-record.json'),JSON.stringify({stdout:test.stdout,stderr:test.stderr,exit:test.status},null,2));
if(test.status!==0)throw Error(test.stderr);
console.log('PATCH_REPLAY_AND_ROLLBACK_VERIFIED files='+files.length+' reopenedArtifactTests=12');
process.stdout.write(rollback.stdout);
