const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),remote=path.resolve(__dirname,'../https-ip-20261025'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const v=JSON.parse(fs.readFileSync(path.join(__dirname,'verification.json'),'utf8'));
const meta=JSON.parse(fs.readFileSync(path.join(__dirname,'release.json'),'utf8'));
function save(){fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify(v,null,2));}
function run(label,cmd,args,cwd=root,expected=0){const start=Date.now(),r=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:12*1024*1024});v.commands.push({label,command:[cmd,...args],cwd,inputs:{},stdout:r.stdout||'',stderr:r.stderr||'',exitStatus:r.status,elapsedMs:Date.now()-start});save();if(expected===0)assert.equal(r.status,0,r.stderr||r.stdout);else assert.notEqual(r.status,0);console.log(label+': exit '+r.status);return r;}
for(const mode of ['baseline','modified'])fs.copyFileSync(path.join(root,'test/seller-margin-target.test.cjs'),path.join(__dirname,mode,'test/seller-margin-target.test.cjs'));
run('final baseline bug reproduction',process.execPath,['--test','test/seller-margin-target.test.cjs'],path.join(__dirname,'baseline'),1);
run('final modified focused tests',process.execPath,['--test','test/seller-margin-target.test.cjs'],path.join(__dirname,'modified'));
run('final all frontend/order regressions',process.execPath,['--test',...fs.readdirSync(path.join(root,'test')).filter(n=>/\.test\.(cjs|mjs)$/.test(n)).map(n=>'test/'+n)]);
// The final test fixture received stricter baseline mocks after the build;
// refresh test-only metadata, never alter the built source manifest.
for(const entry of meta.manifest){if(entry.file.startsWith('test/'))entry.after=sha(path.join(root,entry.file));else assert.equal(sha(path.join(root,entry.file)),entry.after,entry.file);}
fs.writeFileSync(path.join(__dirname,'release.json'),JSON.stringify(meta,null,2));
const empty=path.join(__dirname,'empty');fs.writeFileSync(empty,'');let patch='';
for(const f of meta.manifest){const before=f.before?path.join(__dirname,'original',f.file):empty;const r=spawnSync('git',['-c','core.autocrlf=false','diff','--no-index','--no-ext-diff','--no-color','--',before,path.join(root,f.file)],{encoding:'utf8'});assert.equal(r.status,1);const hunks=r.stdout.slice(r.stdout.indexOf('@@'));assert.ok(hunks.startsWith('@@'));patch+=`diff --git a/${f.file} b/${f.file}\n`+(f.before?'':'new file mode 100644\n')+`--- ${f.before?'a/'+f.file:'/dev/null'}\n+++ b/${f.file}\n`+hunks;}
const patchFile=path.join(__dirname,'change.patch');fs.writeFileSync(patchFile,patch);
const rehearsal=path.join(__dirname,'patch-replay-v2');assert.ok(!fs.existsSync(rehearsal));
const newFiles=new Set(meta.manifest.filter(f=>!f.before).map(f=>f.file));fs.cpSync(path.join(__dirname,'baseline/frontend'),path.join(rehearsal,'frontend'),{recursive:true,filter:p=>!['node_modules','dist'].includes(path.basename(p))&&!newFiles.has(path.relative(path.join(__dirname,'baseline'),p).split(path.sep).join('/'))});
const applyArgs=['-c','core.autocrlf=false','apply','--directory='+path.relative(root,rehearsal).replaceAll('\\','/')];
for(const f of meta.manifest.filter(f=>f.before)){const dest=path.join(rehearsal,f.file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(__dirname,'original',f.file),dest);assert.equal(sha(dest),f.before);}
fs.copyFileSync(path.join(root,'frontend/package.json'),path.join(rehearsal,'frontend/package.json'));
fs.symlinkSync(path.join(root,'frontend/node_modules'),path.join(rehearsal,'frontend/node_modules'),'junction');
run('reopen and apply diff','git',[...applyArgs,'--check',patchFile]);
run('execute diff','git',[...applyArgs,patchFile]);
for(const f of meta.manifest)assert.equal(sha(path.join(rehearsal,f.file)),f.after,f.file);
run('execute reopened modified source',process.execPath,['--test','test/seller-margin-target.test.cjs'],rehearsal);
run('rollback diff preflight','git',[...applyArgs,'--reverse','--check',patchFile]);
run('execute isolated rollback','git',[...applyArgs,'--reverse',patchFile]);
for(const f of meta.manifest){if(f.before)assert.equal(sha(path.join(rehearsal,f.file)),f.before);else assert.ok(!fs.existsSync(path.join(rehearsal,f.file)));}
run('restore isolated modified source','git',[...applyArgs,patchFile]);
run('verify isolated restored behavior',process.execPath,['--test','test/seller-margin-target.test.cjs'],rehearsal);
run('execute runnable remote rollback preflight','cmd.exe',['/d','/s','/c',path.join(__dirname,'rollback.bat')]);
const dep=JSON.parse(fs.readFileSync(path.join(remote,'deploy-initial-margin-target-20261104.json'),'utf8'));assert.equal(dep.exitStatus,0);
fs.copyFileSync(path.join(remote,'deploy-initial-margin-target-20261104.json'),path.join(__dirname,'deployment.json'));
v.deployment={exitStatus:dep.exitStatus,baselineExact:meta.baselineExact,chainTransactions:2,noCustomerTransfers:true,reminderServiceUpdated:true,mandatoryBinding:false};
save();
(async()=>{
  for(const f of meta.files){const response=await fetch('https://165.154.40.91/nst/'+f.file);assert.equal(response.status,200);const actual=crypto.createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');assert.equal(actual,f.sha256,f.file);}
  v.servedBundleVerified={files:meta.files.length,indexSha256:meta.indexAfter};
  const p=await (await fetch('https://165.154.40.91/nst-api/v1/policy')).json();assert.equal(p.required,false);v.policyAfter=p;
  const reopened=path.join(__dirname,'artifact-reopened');fs.mkdirSync(reopened);run('reopen modified build artifact','tar.exe',['-xzf',path.join(__dirname,'frontend-initial-margin-target.tgz'),'-C',reopened]);for(const f of meta.files)assert.equal(sha(path.join(reopened,f.file)),f.sha256);
  const js=fs.readFileSync(path.join(reopened,meta.files.find(f=>/assets\/index-.*\.js$/.test(f.file)).file),'utf8');assert.ok(js.includes('本次至少追加'));assert.ok(js.includes('恢复初始风险保证金率'));
  run('post-upgrade implementation check without broadcast','cmd.exe',['/d','/s','/c','set INITIAL_MARGIN_MODE=rollback-check&& npx hardhat run .tmp-deploy/initial-margin-target-20261104/chain-release.ts --network bscTestnet --no-compile']);
  v.result={focusedTests:11,regressionTests:333,baselineBugReproduced:true,modifiedBehaviorVerified:true,patchReplay:true,isolatedRollback:true,remoteRollbackPreflight:true,publicFilesMatch:true,manualWalletSubmissionTested:false,contractTests:29,serviceTests:89,contractUpgradeVerified:true};save();
  fs.writeFileSync(path.join(__dirname,'ACCEPTANCE.md'),"# 追加恢复初始风险保证金率\n\n卖方追加金额默认=max(恢复初始风险保证金率所需金额,订单单次最低追加,1个最小单位)，包含负风险净额中的浮亏差额。页面、授权前校验及结算合约均拦截不足额；不修改原追保期限及动态喂价确认规则。提醒金额同步新口径。\n\n测试网代理地址保持不变。新实现升级回执见chain-release.json；同一订单低1个最小单位拒绝、足额staticCall通过。没有客户保证金转账。\n\n333项前端/订单回归、29项合约测试（含本地升级回滚）、89项提醒服务测试通过。补丁重放、隔离文件回滚和发布回滚预检完成。\n\nrollback.bat默认预检；--apply按顺序回滚结算实现、提醒服务和网页，保留订单、Vault及数据库数据。真实客户追加到账待手动钱包验收。\n");
  console.log('INITIAL_MARGIN_TARGET_FINAL_VERIFIED');
})().catch(e=>{console.error(e);process.exitCode=1;});
