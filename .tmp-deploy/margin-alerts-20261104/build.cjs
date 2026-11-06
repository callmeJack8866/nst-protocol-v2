const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),service=path.join(root,'services/trade-alerts'),remote=path.resolve(__dirname,'../https-ip-20261025'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const v={scope:'margin notification text and chain-backed deadline context only',commands:[]};
function run(label,cmd,args,cwd=service,expected=0){const t=Date.now(),r=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});v.commands.push({label,command:[cmd,...args],cwd,inputs:{},stdout:r.stdout||'',stderr:r.stderr||'',exitStatus:r.status,elapsedMs:Date.now()-t});fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify(v,null,2));expected===0?assert.equal(r.status,0,r.stderr||r.stdout):assert.notEqual(r.status,0);console.log(label+': '+r.status);}
const baseline=path.join(__dirname,'baseline'),modified=path.join(__dirname,'modified');
for(const target of[baseline,modified]){assert.ok(!fs.existsSync(target));fs.cpSync(service,target,{recursive:true,filter:p=>!['node_modules','.tmp','.git'].includes(path.basename(p))&&path.basename(p)!=='.env'&&!/\.db(?:-|$)/.test(p)});fs.symlinkSync(path.join(service,'node_modules'),path.join(target,'node_modules'),'junction');}
for(const f of ['domain.ts','chain.ts','jobs.ts'])fs.copyFileSync(path.join(__dirname,'original/src',f),path.join(baseline,'src',f));
run('baseline build','cmd.exe',['/d','/s','/c','node_modules\\.bin\\tsc.cmd -p tsconfig.json'],baseline);
run('baseline reproduces missing margin warning',process.execPath,['--test','test/margin-reminders.test.cjs'],baseline,1);
run('modified build','cmd.exe',['/d','/s','/c','node_modules\\.bin\\tsc.cmd -p tsconfig.json'],modified);
run('modified focused queue and notification tests',process.execPath,['--test','test/margin-reminders.test.cjs'],modified);
run('all alert service regressions',process.execPath,['--test',...fs.readdirSync(path.join(modified,'test')).filter(n=>n.endsWith('.test.cjs')).map(n=>'test/'+n)],modified);
const release=path.join(__dirname,'release');fs.mkdirSync(release);const files=[];
for(const prefix of['src','dist'])for(const base of['domain','chain','jobs']){const f=prefix+'/'+base+(prefix==='src'?'.ts':'.js'),dest=path.join(release,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(modified,f),dest);files.push({file:f,before:sha(path.join(baseline,f)),after:sha(dest)});}
fs.mkdirSync(path.join(release,'test'));fs.copyFileSync(path.join(service,'test/margin-reminders.test.cjs'),path.join(release,'test/margin-reminders.test.cjs'));
files.push({file:'test/margin-reminders.test.cjs',before:null,after:sha(path.join(release,'test/margin-reminders.test.cjs'))});
fs.writeFileSync(path.join(__dirname,'release.json'),JSON.stringify({files},null,2));
run('package modified artifact','tar.exe',['-czf',path.join(__dirname,'margin-alerts.tgz'),'-C',release,'.']);
fs.copyFileSync(path.join(__dirname,'margin-alerts.tgz'),path.join(remote,'margin-alerts-20261104.tgz'));
fs.writeFileSync(path.join(remote,'margin-alerts-20261104.sha256'),files.map(f=>f.after+'  '+f.file).join('\n')+'\n');
fs.writeFileSync(path.join(remote,'margin-alerts-before.sha256'),files.filter(f=>f.before).map(f=>f.before+'  '+f.file).join('\n')+'\n');
console.log('MARGIN_ALERTS_SCOPED_RELEASE_READY');
