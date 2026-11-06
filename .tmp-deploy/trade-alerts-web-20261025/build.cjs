const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),https=path.join(root,'.tmp-deploy/https-ip-20261025');
const audit=JSON.parse(fs.readFileSync(path.join(https,'inspect-alerts-web.json'),'utf8')),policy=JSON.parse(audit.stdout.split('\n').find(x=>x.startsWith('{')));assert.equal(policy.required,false);assert.equal(policy.workerHealthy,true);
if(!fs.existsSync(path.join(__dirname,'shared')))fs.symlinkSync(path.join(root,'shared'),path.join(__dirname,'shared'),'junction');
if(!fs.existsSync(path.join(__dirname,'frontend')))fs.symlinkSync(path.join(root,'frontend'),path.join(__dirname,'frontend'),'junction');
if(fs.existsSync(path.join(__dirname,'build-verification.json')))fs.copyFileSync(path.join(__dirname,'build-verification.json'),path.join(__dirname,'build-verification-previous-'+Date.now()+'.json'));
const records=[];function run(label,cmd,cwd,inputs={}){const r=spawnSync('cmd.exe',['/d','/s','/c',cmd],{cwd,encoding:'utf8',env:{...process.env,...inputs},maxBuffer:20*1024*1024,timeout:240000});records.push({label,command:cmd,cwd,inputs,exitStatus:r.status,stdout:r.stdout||'',stderr:r.stderr||''});fs.writeFileSync(path.join(__dirname,'build-verification.json'),JSON.stringify({records},null,2));console.log(label+' exit='+r.status);assert.equal(r.status,0,r.stderr||r.stdout);return r;}
run('frontend alert and preserved business regressions','node --test test/trade-alerts-ui.test.cjs test/order-detail-currency.test.cjs test/cancellation-result.test.cjs test/order-cancellation.test.mjs test/quote-template.test.cjs test/quote-condition-design.test.cjs test/quote-collapse.test.cjs',root);
run('baseline frontend build','npm.cmd run build',path.join(__dirname,'baseline/frontend'),{VITE_ALERTS_ENABLED:'false'});
run('candidate frontend build','npm.cmd run build',path.join(__dirname,'candidate/frontend'),{VITE_ALERTS_ENABLED:'true',VITE_NOTIFICATION_API_URL:'/nst-api',VITE_ALERTS_PUBLIC_JWK:JSON.stringify(policy.publicJwk)});
const live=path.join(__dirname,'live-before');fs.mkdirSync(live,{recursive:true});run('reopen current server frontend',`tar.exe -xzf ${path.join(https,'frontend-before-alerts.tgz')} -C ${live}`,root);
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const base=path.join(__dirname,'baseline/frontend/dist'),candidate=path.join(__dirname,'candidate/frontend/dist');
const index=fs.readFileSync(path.join(live,'index.html'),'utf8'),baselineIndex=fs.readFileSync(path.join(base,'index.html'),'utf8');
const extract=s=>[...s.matchAll(/(?:src|href)="(\/nst\/assets\/[^\"]+)"/g)].map(m=>m[1].slice('/nst/'.length));
const baselineProof={liveIndexHash:sha(path.join(live,'index.html')),baselineIndexHash:sha(path.join(base,'index.html')),liveAssets:extract(index),baselineAssets:extract(baselineIndex),matched:sha(path.join(live,'index.html'))===sha(path.join(base,'index.html'))};
for(const file of baselineProof.liveAssets){assert.ok(fs.existsSync(path.join(base,file)),'live source baseline mismatch '+file);assert.equal(sha(path.join(live,file)),sha(path.join(base,file)));}
assert.ok(baselineProof.matched,'baseline bundle does not match server; do not publish');
const assets=extract(fs.readFileSync(path.join(candidate,'index.html'),'utf8'));const main=assets.find(f=>f.endsWith('.js'));const js=fs.readFileSync(path.join(candidate,main),'utf8');assert.ok(js.includes('NSTTEST1bot')===false);assert.ok(js.includes('交易提醒 · 邮箱 / TG'));assert.ok(js.includes('/nst-api'));assert.ok(js.includes(policy.publicJwk.x));
fs.writeFileSync(path.join(__dirname,'baseline-match.json'),JSON.stringify(baselineProof,null,2));
const files=[];function walk(dir,rel=''){for(const name of fs.readdirSync(dir)){const f=path.join(dir,name),r=rel?rel+'/'+name:name;if(fs.statSync(f).isDirectory())walk(f,r);else files.push({file:r,sha256:sha(f)});}}walk(candidate);
fs.writeFileSync(path.join(__dirname,'candidate-files.json'),JSON.stringify({files,assets,main,mandatoryBinding:false,sourceBaselineProven:true},null,2));
run('package frontend release',`tar.exe -czf ${path.join(__dirname,'frontend-alerts.tgz')} -C ${candidate} .`,root);
console.log('CANDIDATE_READY files='+files.length+' server baseline exact; no unrelated changes');
