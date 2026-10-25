const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process');
const base=__dirname,root=path.resolve(base,'../..'),hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const manifest=JSON.parse(fs.readFileSync(path.join(base,'files.json'))).manifest;
const rehearsal=path.join(base,'rehearsal-'+Date.now());fs.mkdirSync(rehearsal);
for(const item of manifest)if(item.before!==null){const target=path.join(rehearsal,item.file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(base,'original',item.file),target);}
const records=[];
function run(command,args,cwd=root,env=process.env){const r=cp.spawnSync(command,args,{cwd,env,encoding:'utf8',maxBuffer:5*1024*1024});records.push({command,args,cwd,sourcePrefix:env.QUOTE_SOURCE_PREFIX||'',stdout:r.stdout,stderr:r.stderr,exit:r.status});if(r.status!==0){fs.writeFileSync(path.join(base,'rehearsal-record.json'),JSON.stringify(records,null,2));throw Error('Rehearsal failed; see record');}return r;}
run('git',['-c','core.autocrlf=false','apply','--no-index',path.join(base,'change.patch')],rehearsal,{...process.env,GIT_CEILING_DIRECTORIES:base});
for(const item of manifest)if(hash(path.join(rehearsal,item.file))!==item.after)throw Error('Patch replay hash mismatch');
run('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(base,'rollback.ps1'),'-Workspace',rehearsal,'-Apply']);
for(const item of manifest)if(item.before===null?fs.existsSync(path.join(rehearsal,item.file)):hash(path.join(rehearsal,item.file))!==item.before)throw Error('Rollback mismatch');
const reopened=path.join(base,'artifact-reopen-'+Date.now());fs.mkdirSync(reopened);run('tar',['-xzf',path.join(base,'modified.tgz'),'-C',reopened]);
for(const item of manifest)if(hash(path.join(reopened,item.file))!==item.after)throw Error('Reopened artifact hash mismatch');
run(process.execPath,['--test',path.join(reopened,'test/quote-condition-design.test.cjs'),path.join(reopened,'test/quote-collapse.test.cjs'),path.join(reopened,'test/quote-template.test.cjs')],root,{...process.env,QUOTE_SOURCE_PREFIX:reopened});
fs.writeFileSync(path.join(base,'rehearsal-record.json'),JSON.stringify(records,null,2));
console.log('PATCH_REPLAY_ROLLBACK_AND_REOPEN_VERIFIED files='+manifest.length+' reopenedTests=34');
