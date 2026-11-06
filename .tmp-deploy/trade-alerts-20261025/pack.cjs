const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),sha=b=>crypto.createHash('sha256').update(b).digest('hex'),baseline=JSON.parse(fs.readFileSync(path.join(__dirname,'baseline.json'))),vfile=path.join(__dirname,'verification.json'),v=JSON.parse(fs.readFileSync(vfile));
const current=new Map();for(const r of v.records)current.set(r.label,r);if([...current.values()].some(r=>r.exitStatus!==0))throw Error('LATEST_VERIFICATION_NOT_GREEN');
function walk(dir){return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(e=>{if(['node_modules','dist','data','backups','.tmp'].includes(e.name)||e.name==='.env'||/\.(db|log)(-|$)/.test(e.name))return[];const file=dir+'/'+e.name;return e.isDirectory()?walk(file):[file];});}
const paths=[...baseline.manifest.map(x=>x.file),...walk('services/trade-alerts'),'frontend/.env.alerts.example','frontend/src/services/tradeAlerts.ts','frontend/src/hooks/useAlertDraft.ts','frontend/src/components/TradeAlerts.tsx','test/trade-alerts-ui.test.cjs'];
const manifest=[...new Set(paths)].sort().map(file=>({file,before:baseline.manifest.find(x=>x.file===file)?.before||null,after:sha(fs.readFileSync(path.join(root,file)))}));
fs.writeFileSync(path.join(__dirname,'files.json'),JSON.stringify({scope:baseline.scope,manifest},null,2));
const empty=path.join(__dirname,'empty-file');fs.writeFileSync(empty,'');let patch='';
for(const entry of manifest){const target=path.join(__dirname,'modified',entry.file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,entry.file),target);const original=entry.before?path.join(__dirname,'original',entry.file):empty;
  const diff=spawnSync('git',['-c','core.autocrlf=false','diff','--no-index','--no-prefix','--',original,target],{encoding:'utf8',windowsHide:true,maxBuffer:20*1024*1024});if(![0,1].includes(diff.status))throw Error(diff.stderr);
  if(diff.status===1){let body=diff.stdout.replace(/^diff --git .*\n/m,`diff --git a/${entry.file} b/${entry.file}\n${entry.before?'':'new file mode 100644\n'}`).replace(/^index .*\n/m,'').replace(/^--- .*\n/m,`--- ${entry.before?'a/'+entry.file:'/dev/null'}\n`).replace(/^\+\+\+ .*\n/m,`+++ b/${entry.file}\n`);patch+=body;}
}
fs.writeFileSync(path.join(__dirname,'change.patch'),patch);
function command(label,exe,args,cwd=root,env={}){const r=spawnSync(exe,args,{cwd,env:{...process.env,...env},encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:20*1024*1024});const record={label,command:[exe,...args],cwd,inputs:env,exitStatus:r.status,stdout:r.stdout||'',stderr:r.stderr||'',error:r.error?.message||null};v.records.push(record);fs.writeFileSync(vfile,JSON.stringify(v,null,2));console.log(label+': '+r.status);if(r.status!==0)throw Error(record.stderr||record.stdout||record.error);return r;}
const replay=path.join(__dirname,'replay');if(fs.existsSync(replay))throw Error('Replay exists; preserve prior evidence');fs.mkdirSync(replay);
for(const entry of baseline.manifest){const dest=path.join(replay,entry.file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(__dirname,'original',entry.file),dest);}
const env={GIT_CEILING_DIRECTORIES:__dirname},patchFile=path.join(__dirname,'change.patch');
command('scoped patch check','git',['-c','core.autocrlf=false','apply','--check',patchFile],replay,env);
command('scoped patch replay','git',['-c','core.autocrlf=false','apply',patchFile],replay,env);
for(const entry of manifest)if(sha(fs.readFileSync(path.join(replay,entry.file)))!==entry.after)throw Error('PATCH_REPLAY_HASH_MISMATCH '+entry.file);
command('source rollback preflight','powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'rollback.ps1'),'-Workspace',root]);
command('isolated runnable rollback','powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'rollback.ps1'),'-Workspace',replay,'-Apply']);
for(const entry of manifest){const file=path.join(replay,entry.file);if(entry.before?sha(fs.readFileSync(file))!==entry.before:fs.existsSync(file))throw Error('ROLLBACK_REPLAY_HASH_MISMATCH '+entry.file);}
fs.cpSync(path.join(root,'services/trade-alerts/dist'),path.join(__dirname,'build/service'),{recursive:true});
command('source and service build archive','tar.exe',['-a','-c','-f',path.join(__dirname,'nst-trade-alerts-v1.zip'),'-C',__dirname,'modified','build']);
const unpack=path.join(__dirname,'archive-check');fs.mkdirSync(unpack);command('reopen release archive','tar.exe',['-x','-f',path.join(__dirname,'nst-trade-alerts-v1.zip'),'-C',unpack]);
for(const entry of manifest)if(sha(fs.readFileSync(path.join(unpack,'modified',entry.file)))!==entry.after)throw Error('ARCHIVE_HASH_MISMATCH '+entry.file);
const serviceSummary=current.get('service tests including real loopback HTTP').stdout.match(/(?:# )?tests (\d+)/),uiSummary=current.get('frontend and preserved business regressions').stdout.match(/(?:# )?tests (\d+)/);
v.result={status:'local_verified',serviceTests:Number(serviceSummary?.[1]),frontendAndRegressionTests:Number(uiSummary?.[1]),sourceFiles:manifest.length,patchReplay:'hash_exact',rollback:'isolated_rehearsal_passed',archiveSha256:sha(fs.readFileSync(path.join(__dirname,'nst-trade-alerts-v1.zip'))),remaining:['SMTP and TG production credentials','HTTPS configuration','Real recipient acceptance including closed website','Live BSC confirmed-event acceptance','Mandatory-binding enablement after acceptance'],published:false};
fs.writeFileSync(vfile,JSON.stringify(v,null,2));console.log(JSON.stringify(v.result));
