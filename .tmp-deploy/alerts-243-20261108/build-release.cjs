const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),service=path.join(root,'services/trade-alerts'),remote=path.join(root,'.tmp-deploy/https-ip-20261025'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const verification=fs.existsSync(path.join(__dirname,'verification.json'))?JSON.parse(fs.readFileSync(path.join(__dirname,'verification.json'))):{scope:'NST alerts #243 chain ingestion, initial-confirm/cancellation messages and reader address only',commands:[],files:[],chainEvidenceSha256:sha(path.join(__dirname,'chain-evidence.json'))},save=()=>fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify(verification,null,2));
function run(label,cmd,args,cwd,expected=0){const r=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});verification.commands.push({label,command:[cmd,...args],cwd,inputs:{},stdout:r.stdout||'',stderr:r.stderr||'',exitStatus:r.status});save();if(expected===0)assert.equal(r.status,0,r.stderr||r.stdout);else assert.equal(r.status,expected);console.log(label+': '+r.status);return r;}
const baseline=path.join(__dirname,'baseline'),modified=path.join(__dirname,'modified'),names=['chain','domain','jobs','worker'];
for(const target of[baseline,modified]){if(!fs.existsSync(target)){fs.cpSync(service,target,{recursive:true,filter:p=>!['node_modules','.tmp','.git'].includes(path.basename(p))&&path.basename(p)!=='.env'&&!/\.db(?:-|$)/.test(p)});fs.symlinkSync(path.join(service,'node_modules'),path.join(target,'node_modules'),'junction');}}
for(const name of names)fs.copyFileSync(path.join(service,'src',name+'.ts'),path.join(modified,'src',name+'.ts'));
fs.copyFileSync(path.join(service,'src/generated/abi.json'),path.join(modified,'src/generated/abi.json'));
for(const name of ['initial-alerts-243.test.cjs','margin-reminders.test.cjs'])fs.copyFileSync(path.join(service,'test',name),path.join(modified,'test',name));
for(const name of names)fs.copyFileSync(path.join(__dirname,'original/src',name+'.ts'),path.join(baseline,'src',name+'.ts'));
fs.copyFileSync(path.join(__dirname,'original/abi.json'),path.join(baseline,'src/generated/abi.json'));
run('baseline build','cmd.exe',['/d','/s','/c','node_modules\\.bin\\tsc.cmd -p tsconfig.json'],baseline);
run('baseline reproduces missing confirmation context, cancellation reason and risk coupling',process.execPath,['--test','test/initial-alerts-243.test.cjs'],baseline,1);
run('modified build','cmd.exe',['/d','/s','/c','node_modules\\.bin\\tsc.cmd -p tsconfig.json'],modified);
run('modified full alert regressions',process.execPath,['--test',...fs.readdirSync(path.join(modified,'test')).filter(n=>n.endsWith('.test.cjs')).map(n=>'test/'+n)],modified);
let patch='';for(const f of [...names.map(n=>'src/'+n+'.ts'),'test/margin-reminders.test.cjs']){const r=spawnSync('git',['diff','--no-index','--',path.join(baseline,f),path.join(modified,f)],{encoding:'utf8'});assert.equal(r.status,1);const normalized=r.stdout.split('\n').map(line=>line.startsWith('diff --git ')?`diff --git a/${f} b/${f}`:line.startsWith('--- ')?`--- a/${f}`:line.startsWith('+++ ')?`+++ b/${f}`:line).join('\n');patch+=normalized;}
fs.writeFileSync(path.join(__dirname,'change.patch'),patch);
const replay=path.join(__dirname,'replay');fs.cpSync(baseline,replay,{recursive:true,filter:p=>path.basename(p)!=='node_modules'});if(!fs.existsSync(path.join(replay,'node_modules')))fs.symlinkSync(path.join(service,'node_modules'),path.join(replay,'node_modules'),'junction');
run('patch replay isolated git','git',['init','-q','-b','codex/alerts243'],replay);
run('patch preserve LF','git',['config','core.autocrlf','false'],replay);
run('patch reopen check','git',['apply','--check',path.join(__dirname,'change.patch')],replay);
run('patch apply','git',['apply',path.join(__dirname,'change.patch')],replay);
for(const name of names)assert.equal(sha(path.join(replay,'src',name+'.ts')),sha(path.join(modified,'src',name+'.ts')));
run('rollback rehearsal','git',['apply','-R',path.join(__dirname,'change.patch')],replay);
for(const name of names)assert.equal(sha(path.join(replay,'src',name+'.ts')),sha(path.join(baseline,'src',name+'.ts')));
const release=path.join(__dirname,'release');fs.mkdirSync(release);
const files=names.flatMap(n=>['src/'+n+'.ts','dist/'+n+'.js']);
for(const f of ['src/generated/abi.json','dist/generated/abi.json'])if(sha(path.join(baseline,f))!==sha(path.join(modified,f)))files.push(f);
files.push('test/initial-alerts-243.test.cjs','test/margin-reminders.test.cjs');verification.files=[];
for(const f of files){const dest=path.join(release,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(modified,f),dest);verification.files.push({path:f,before:fs.existsSync(path.join(baseline,f))?sha(path.join(baseline,f)):null,after:sha(dest)});}
const manifest={files:verification.files.filter(f=>!f.path.startsWith('test/')).map(f=>({...f})),reader:{before:'0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36',after:'0x983C506D7b09959D32748d8b15bbF6Aeded5Da6f'},oldRelease:'/opt/nst-alerts/releases/20261104-initial-margin-target-v1',release:'/opt/nst-alerts/releases/20261108-alerts243-v1'};
fs.writeFileSync(path.join(__dirname,'release.json'),JSON.stringify(manifest,null,2));
run('package modified artifact','tar.exe',['-czf',path.join(__dirname,'alerts243.tgz'),'-C',release,'.'],root);
const reopen=path.join(__dirname,'reopened');fs.mkdirSync(reopen);run('reopen modified artifact','tar.exe',['-xzf',path.join(__dirname,'alerts243.tgz'),'-C',reopen],root);
for(const f of verification.files)assert.equal(sha(path.join(reopen,f.path)),f.after);
fs.copyFileSync(path.join(__dirname,'alerts243.tgz'),path.join(remote,'alerts243-20261108.tgz'));fs.copyFileSync(path.join(__dirname,'release.json'),path.join(remote,'alerts243-20261108-release.json'));
verification.artifact={path:path.join(__dirname,'alerts243.tgz'),sha256:sha(path.join(__dirname,'alerts243.tgz'))};verification.localVerified=true;save();console.log('ALERTS243_RELEASE_VERIFIED '+verification.files.length+' files');
