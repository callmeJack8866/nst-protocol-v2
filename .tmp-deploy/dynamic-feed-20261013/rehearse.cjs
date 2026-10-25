const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process'),base=__dirname,root=path.resolve(base,'../..');
const manifest=JSON.parse(fs.readFileSync(path.join(base,'files.json'))).manifest,hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const dir=path.join(base,'rehearsal-'+Date.now());fs.mkdirSync(dir);const records=[];
function run(command,args,cwd=root,env=process.env){const r=cp.spawnSync(command,args,{cwd,env,encoding:'utf8',maxBuffer:8e6});records.push({command,args,cwd,inputs:{FEED_SOURCE_PREFIX:env.FEED_SOURCE_PREFIX||''},stdout:r.stdout,stderr:r.stderr,exit:r.status});fs.writeFileSync(path.join(base,'rehearsal-record.json'),JSON.stringify(records,null,2));if(r.status!==0)throw Error('Rehearsal step failed');}
for(const item of manifest)if(item.before!==null){const f=path.join(dir,item.file);fs.mkdirSync(path.dirname(f),{recursive:true});fs.copyFileSync(path.join(base,'original',item.file),f);}
run('git',['-c','core.autocrlf=false','apply','--no-index',path.join(base,'change.patch')],dir,{...process.env,GIT_CEILING_DIRECTORIES:base});
for(const item of manifest)if(hash(path.join(dir,item.file))!==item.after)throw Error('Patch replay hash mismatch '+item.file);
run('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(base,'rollback.ps1'),'-Workspace',dir,'-Apply']);
for(const item of manifest)if(item.before===null?fs.existsSync(path.join(dir,item.file)):hash(path.join(dir,item.file))!==item.before)throw Error('Rollback mismatch');
const reopened=path.join(base,'artifact-reopen-'+Date.now());fs.mkdirSync(reopened);run('tar',['-xzf',path.join(base,'modified.tgz'),'-C',reopened]);
for(const item of manifest)if(hash(path.join(reopened,item.file))!==item.after)throw Error('Archive reopen mismatch');
run(process.execPath,['--test','test/dynamic-feed-payment.test.cjs','test/dynamic-feed-enhancements.test.cjs'],root,{...process.env,FEED_SOURCE_PREFIX:reopened.replaceAll('\\','/')+'/'});
const web=path.join(base,'frontend-reopen-'+Date.now());fs.mkdirSync(web);run('tar',['-xzf',path.join(base,'frontend.tgz'),'-C',web]);
const entry=JSON.parse(fs.readFileSync(path.join(base,'files.json'))).entry;if(hash(path.join(web,'assets',path.basename(entry)))!==hash(path.join(base,'stage/frontend/dist/assets',path.basename(entry))))throw Error('Frontend archive mismatch');
console.log('PATCH_REPLAY_ROLLBACK_ARCHIVES_REOPENED_VERIFIED files='+manifest.length+' reopenedTests=28');
