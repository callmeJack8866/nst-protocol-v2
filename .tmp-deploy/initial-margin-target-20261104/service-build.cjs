const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict'),{spawnSync}=require('child_process');
const root=path.resolve(__dirname,'../..'),remote=path.resolve(__dirname,'../https-ip-20261025'),service=path.join(root,'services/trade-alerts'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const v=JSON.parse(fs.readFileSync(path.join(__dirname,'verification.json'),'utf8'));
function run(label,cmd,args,cwd=root){const r=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});v.commands.push({label,command:[cmd,...args],cwd,inputs:{},exitStatus:r.status,stdout:r.stdout||'',stderr:r.stderr||''});fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify(v,null,2));assert.equal(r.status,0,r.stderr||r.stdout);console.log(label+' OK');}
run('final frontend and order regressions',process.execPath,['--test',...fs.readdirSync(path.join(root,'test')).filter(n=>/\.test\.(cjs|mjs)$/.test(n)).map(n=>'test/'+n)]);
run('compile reminder target requirement','cmd.exe',['/d','/s','/c','node_modules\\.bin\\tsc.cmd -p tsconfig.json'],service);
run('reminder service regressions','cmd.exe',['/d','/s','/c','npm.cmd test'],service);
const overlay=path.join(__dirname,'service-overlay');fs.mkdirSync(overlay,{recursive:true});const files=[];
for(const f of ['src/domain.ts','src/chain.ts','dist/domain.js','dist/chain.js','test/indexer.test.cjs','test/initial-margin-target.test.cjs']){const dest=path.join(overlay,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(service,f),dest);files.push({file:f,after:sha(dest)});}
const old=path.resolve(__dirname,'../margin-alerts-20261104/modified');for(const f of files){if(f.file.startsWith('src/'))f.before=sha(path.join(__dirname,'original/services/trade-alerts',f.file));else if(f.file.startsWith('dist/'))f.before=sha(path.join(old,f.file));else if(f.file==='test/indexer.test.cjs')f.before=sha(path.join(__dirname,'original/services/trade-alerts',f.file));}
run('package reminder overlay','tar.exe',['-czf',path.join(__dirname,'initial-margin-target-service.tgz'),'-C',overlay,'.']);fs.copyFileSync(path.join(__dirname,'initial-margin-target-service.tgz'),path.join(remote,'initial-margin-target-service-20261104.tgz'));
fs.writeFileSync(path.join(remote,'initial-margin-target-service.sha256'),files.map(f=>f.after+'  '+f.file).join('\n')+'\n');fs.writeFileSync(path.join(remote,'initial-margin-target-service-before.sha256'),files.filter(f=>f.before).map(f=>f.before+'  '+f.file).join('\n')+'\n');
const meta=JSON.parse(fs.readFileSync(path.join(__dirname,'release.json'),'utf8'));meta.serviceFiles=files;
for(const f of files.filter(f=>!f.file.startsWith('dist/'))){const file='services/trade-alerts/'+f.file;if(!meta.manifest.some(x=>x.file===file))meta.manifest.push({file,before:f.before||null,after:f.after});}
meta.manifest.find(f=>f.file==='test/seller-margin-target.test.cjs').after=sha(path.join(root,'test/seller-margin-target.test.cjs'));
fs.writeFileSync(path.join(__dirname,'release.json'),JSON.stringify(meta,null,2));console.log('INITIAL_MARGIN_SERVICE_READY');
