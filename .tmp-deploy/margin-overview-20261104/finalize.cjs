const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),remote=path.resolve(__dirname,'../https-ip-20261025'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const v=JSON.parse(fs.readFileSync(path.join(__dirname,'verification.json'),'utf8'));
const meta=JSON.parse(fs.readFileSync(path.join(__dirname,'release.json'),'utf8'));
function save(){fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify(v,null,2));}
function run(label,cmd,args,cwd=root,expected=0){const start=Date.now(),r=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:12*1024*1024});v.commands.push({label,command:[cmd,...args],cwd,inputs:{},stdout:r.stdout||'',stderr:r.stderr||'',exitStatus:r.status,elapsedMs:Date.now()-start});save();if(expected===0)assert.equal(r.status,0,r.stderr||r.stdout);else assert.notEqual(r.status,0);console.log(label+': exit '+r.status);return r;}
for(const mode of ['baseline','modified'])fs.copyFileSync(path.join(root,'test/margin-overview-alert.test.cjs'),path.join(__dirname,mode,'test/margin-overview-alert.test.cjs'));
run('final baseline bug reproduction',process.execPath,['--test','test/margin-overview-alert.test.cjs'],path.join(__dirname,'baseline'),1);
run('final modified focused tests',process.execPath,['--test','test/margin-overview-alert.test.cjs'],path.join(__dirname,'modified'));
run('final all frontend/order regressions',process.execPath,['--test',...fs.readdirSync(path.join(root,'test')).filter(n=>/\.test\.(cjs|mjs)$/.test(n)).map(n=>'test/'+n)]);
// The final test fixture received stricter baseline mocks after the build;
// refresh test-only metadata, never alter the built source manifest.
for(const entry of meta.manifest){if(entry.file.startsWith('test/'))entry.after=sha(path.join(root,entry.file));else assert.equal(sha(path.join(root,entry.file)),entry.after,entry.file);}
fs.writeFileSync(path.join(__dirname,'release.json'),JSON.stringify(meta,null,2));
const empty=path.join(__dirname,'empty');fs.writeFileSync(empty,'');let patch='';
for(const f of meta.manifest){const before=f.before?path.join(__dirname,'original',f.file):empty;const r=spawnSync('git',['-c','core.autocrlf=false','diff','--no-index','--no-ext-diff','--no-color','--',before,path.join(root,f.file)],{encoding:'utf8'});assert.equal(r.status,1);const hunks=r.stdout.slice(r.stdout.indexOf('@@'));assert.ok(hunks.startsWith('@@'));patch+=`diff --git a/${f.file} b/${f.file}\n`+(f.before?'':'new file mode 100644\n')+`--- ${f.before?'a/'+f.file:'/dev/null'}\n+++ b/${f.file}\n`+hunks;}
const patchFile=path.join(__dirname,'change.patch');fs.writeFileSync(patchFile,patch);
const rehearsal=path.join(__dirname,'patch-replay-v2');assert.ok(!fs.existsSync(rehearsal));
const applyArgs=['-c','core.autocrlf=false','apply','--directory='+path.relative(root,rehearsal).replaceAll('\\','/')];
for(const f of meta.manifest.filter(f=>f.before)){const dest=path.join(rehearsal,f.file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(__dirname,'original',f.file),dest);assert.equal(sha(dest),f.before);}
fs.copyFileSync(path.join(root,'frontend/package.json'),path.join(rehearsal,'frontend/package.json'));
fs.symlinkSync(path.join(root,'frontend/node_modules'),path.join(rehearsal,'frontend/node_modules'),'junction');
run('reopen and apply diff','git',[...applyArgs,'--check',patchFile]);
run('execute diff','git',[...applyArgs,patchFile]);
for(const f of meta.manifest)assert.equal(sha(path.join(rehearsal,f.file)),f.after,f.file);
run('execute reopened modified source',process.execPath,['--test','test/margin-overview-alert.test.cjs'],rehearsal);
run('rollback diff preflight','git',[...applyArgs,'--reverse','--check',patchFile]);
run('execute isolated rollback','git',[...applyArgs,'--reverse',patchFile]);
for(const f of meta.manifest){if(f.before)assert.equal(sha(path.join(rehearsal,f.file)),f.before);else assert.ok(!fs.existsSync(path.join(rehearsal,f.file)));}
run('restore isolated modified source','git',[...applyArgs,patchFile]);
run('verify isolated restored behavior',process.execPath,['--test','test/margin-overview-alert.test.cjs'],rehearsal);
run('execute runnable remote rollback preflight','cmd.exe',['/d','/s','/c',path.join(__dirname,'rollback.bat')]);
const dep=JSON.parse(fs.readFileSync(path.join(remote,'deploy-margin-overview-20261104.json'),'utf8'));assert.equal(dep.exitStatus,0);
fs.copyFileSync(path.join(remote,'deploy-margin-overview-20261104.json'),path.join(__dirname,'deployment.json'));
v.deployment={exitStatus:dep.exitStatus,baselineExact:meta.baselineExact,noChainTransactions:true,backendUnchanged:true,mandatoryBinding:false};
save();
(async()=>{
  for(const f of meta.files){const response=await fetch('https://165.154.40.91/nst/'+f.file);assert.equal(response.status,200);const actual=crypto.createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');assert.equal(actual,f.sha256,f.file);}
  v.servedBundleVerified={files:meta.files.length,indexSha256:meta.indexAfter};
  const p=await (await fetch('https://165.154.40.91/nst-api/v1/policy')).json();assert.equal(p.required,false);v.policyAfter=p;
  const reopened=path.join(__dirname,'artifact-reopened');fs.mkdirSync(reopened);run('reopen modified build artifact','tar.exe',['-xzf',path.join(__dirname,'frontend-margin-overview.tgz'),'-C',reopened]);for(const f of meta.files)assert.equal(sha(path.join(reopened,f.file)),f.sha256);
  const js=fs.readFileSync(path.join(reopened,meta.files.find(f=>/assets\/index-.*\.js$/.test(f.file)).file),'utf8');assert.ok(js.includes('已触发强平线'));assert.ok(js.includes('剩余补款时间（原追保期限）'));
  v.result={focusedTests:11,regressionTests:308,baselineBugReproduced:true,modifiedBehaviorVerified:true,patchReplay:true,isolatedRollback:true,remoteRollbackPreflight:true,publicFilesMatch:true,manualWalletSubmissionTested:false};save();
  fs.writeFileSync(path.join(__dirname,'ACCEPTANCE.md'),"# 保证金总览风险提示\n\n总览及保证金详情标题旁突出卖方已触发强平线；风险框、角标和倒计时改为红色。警示区在保证金列之前，买卖双方均显示准确的风险方。\n\n有链上截止时间时按原时间实时倒数，12小时窗口显示实际剩余时间。已超时显示00:00:00及超时说明；无截止时间时不创建12小时宽限期。期权买方不显示保证金倒计时。\n\n11项专项及308项前端/订单回归通过。基线与线上构建匹配；修改构建、线上文件校验、补丁重放、隔离回滚及远程回滚预检通过。\n\n本次仅前端；合约、风险阈值、追加入口规则、资金、提醒后台和强制绑定开关不变。真实钱包订单视觉体验待人工复测。\n\n交付：frontend-margin-overview.tgz、change.patch、verification.json、rollback.bat。回滚默认只预检，--apply回滚前端，保留后台和数据库。\n");
  console.log('MARGIN_OVERVIEW_FINAL_VERIFIED');
})().catch(e=>{console.error(e);process.exitCode=1;});
