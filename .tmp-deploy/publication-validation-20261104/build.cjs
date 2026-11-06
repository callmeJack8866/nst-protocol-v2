const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),remote=path.resolve(__dirname,'../https-ip-20261025'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const inspect=JSON.parse(fs.readFileSync(path.join(remote,'inspect-publication-validation-20261104.json'),'utf8'));assert.equal(inspect.exitStatus,0);
const policy=JSON.parse(inspect.stdout.split('\n').find(s=>s.startsWith('{')));
const verificationFile=path.join(__dirname,'verification.json');
const v=fs.existsSync(verificationFile)?JSON.parse(fs.readFileSync(verificationFile,'utf8')):{scope:'Publication principal and expiry validation only',commands:[]};
function run(label,cmd,args,cwd=root,env={},expected=0){const start=Date.now(),r=spawnSync(cmd,args,{cwd,env:{...process.env,...env},encoding:'utf8',timeout:240000,maxBuffer:16*1024*1024});v.commands.push({label,command:[cmd,...args],cwd,inputs:env,stdout:r.stdout||'',stderr:r.stderr||'',exitStatus:r.status,elapsedMs:Date.now()-start});fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify(v,null,2));if(expected===0)assert.equal(r.status,0,r.stderr||r.stdout);else assert.notEqual(r.status,0);console.log(label+': exit '+r.status);return r;}
const changed=['frontend/src/pages/CreateBuyerRFQ.tsx','frontend/src/pages/CreateSellerOrder.tsx','frontend/src/hooks/useContracts.ts'];
for(const mode of ['baseline','modified']){const d=path.join(__dirname,mode,'frontend');if(fs.existsSync(d))continue;fs.cpSync(path.join(root,'frontend'),d,{recursive:true,filter:p=>!['node_modules','dist','.git'].includes(path.basename(p))&&!p.endsWith('.tsbuildinfo')});fs.cpSync(path.join(root,'shared'),path.join(__dirname,mode,'shared'),{recursive:true});fs.mkdirSync(path.join(__dirname,mode,'test'),{recursive:true});fs.copyFileSync(path.join(root,'test/publication-validation.test.cjs'),path.join(__dirname,mode,'test/publication-validation.test.cjs'));fs.symlinkSync(path.join(root,'frontend/node_modules'),path.join(d,'node_modules'),'junction');}
for(const f of changed)fs.copyFileSync(path.join(__dirname,'original',f),path.join(__dirname,'baseline',f));
run('baseline regression reproduces bug',process.execPath,['--test','test/publication-validation.test.cjs'],path.join(__dirname,'baseline'),{},1);
run('modified focused tests',process.execPath,['--test','test/publication-validation.test.cjs'],path.join(__dirname,'modified'));
const tests=fs.readdirSync(path.join(root,'test')).filter(n=>/\.test\.(cjs|mjs)$/.test(n)).map(n=>'test/'+n);
run('frontend and order regressions',process.execPath,['--test',...tests]);
const env={VITE_ALERTS_ENABLED:String(policy.enabled),VITE_NOTIFICATION_API_URL:'/nst-api',VITE_ALERTS_PUBLIC_JWK:JSON.stringify(policy.publicJwk)};
for(const mode of ['baseline','modified'])run(mode+' build','cmd.exe',['/d','/s','/c','npm.cmd run build'],path.join(__dirname,mode,'frontend'),env);
const live=path.join(__dirname,'live-before');fs.mkdirSync(live);run('reopen live baseline','tar.exe',['-xzf',path.join(remote,'frontend-before-publication-validation-20261104.tgz'),'-C',live]);
const baseline=path.join(__dirname,'baseline/frontend/dist'),modified=path.join(__dirname,'modified/frontend/dist');assert.equal(sha(path.join(live,'index.html')),sha(path.join(baseline,'index.html')),'STOP: unrelated local changes differ from live');
const refs=[...fs.readFileSync(path.join(live,'index.html'),'utf8').matchAll(/(?:src|href)="\/nst\/(assets\/[^\"]+)"/g)].map(m=>m[1]);for(const f of refs)assert.equal(sha(path.join(live,f)),sha(path.join(baseline,f)),f);
const files=[];function walk(d,r=''){for(const n of fs.readdirSync(d)){const p=path.join(d,n),f=r?r+'/'+n:n;if(fs.statSync(p).isDirectory())walk(p,f);else files.push({file:f,sha256:sha(p)});}}walk(modified);
const manifest=changed.map(f=>({file:f,before:sha(path.join(__dirname,'original',f)),after:sha(path.join(root,f))}));
for(const f of ['test/trade-alerts-ui.test.cjs','test/buyer-hall-quotes.test.cjs'])manifest.push({file:f,before:sha(path.join(__dirname,'original',f)),after:sha(path.join(root,f))});
for(const f of ['frontend/src/utils/publicationValidation.ts','test/publication-validation.test.cjs'])manifest.push({file:f,before:null,after:sha(path.join(root,f))});
fs.writeFileSync(path.join(__dirname,'release.json'),JSON.stringify({baselineExact:true,indexBefore:sha(path.join(live,'index.html')),indexAfter:sha(path.join(modified,'index.html')),files,manifest},null,2));
run('package modified artifact','tar.exe',['-czf',path.join(__dirname,'frontend-publication-validation.tgz'),'-C',modified,'.']);
fs.copyFileSync(path.join(__dirname,'frontend-publication-validation.tgz'),path.join(remote,'frontend-publication-validation-20261104.tgz'));
fs.writeFileSync(path.join(remote,'publication-validation-20261104.sha256'),files.map(f=>f.sha256+'  '+f.file).join('\n')+'\n');
fs.writeFileSync(path.join(remote,'publication-validation-before.sha256'),sha(path.join(live,'index.html'))+'  index.html\n');
console.log('PUBLICATION_VALIDATION_SCOPED_RELEASE_READY');
