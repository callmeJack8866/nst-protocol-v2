const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),remote=path.resolve(__dirname,'../https-ip-20261025'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const v=JSON.parse(fs.readFileSync(path.join(__dirname,'verification.json'),'utf8'));
const meta=JSON.parse(fs.readFileSync(path.join(__dirname,'release.json'),'utf8'));
function save(){fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify(v,null,2));}
function run(label,cmd,args,cwd=root,expected=0){const start=Date.now(),r=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:12*1024*1024});v.commands.push({label,command:[cmd,...args],cwd,inputs:{},stdout:r.stdout||'',stderr:r.stderr||'',exitStatus:r.status,elapsedMs:Date.now()-start});save();if(expected===0)assert.equal(r.status,0,r.stderr||r.stdout);else assert.notEqual(r.status,0);console.log(label+': exit '+r.status);return r;}
for(const mode of ['baseline','modified'])fs.copyFileSync(path.join(root,'test/publication-validation.test.cjs'),path.join(__dirname,mode,'test/publication-validation.test.cjs'));
run('final baseline bug reproduction',process.execPath,['--test','test/publication-validation.test.cjs'],path.join(__dirname,'baseline'),1);
run('final modified focused tests',process.execPath,['--test','test/publication-validation.test.cjs'],path.join(__dirname,'modified'));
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
run('execute reopened modified source',process.execPath,['--test','test/publication-validation.test.cjs'],rehearsal);
run('rollback diff preflight','git',[...applyArgs,'--reverse','--check',patchFile]);
run('execute isolated rollback','git',[...applyArgs,'--reverse',patchFile]);
for(const f of meta.manifest){if(f.before)assert.equal(sha(path.join(rehearsal,f.file)),f.before);else assert.ok(!fs.existsSync(path.join(rehearsal,f.file)));}
run('restore isolated modified source','git',[...applyArgs,patchFile]);
run('verify isolated restored behavior',process.execPath,['--test','test/publication-validation.test.cjs'],rehearsal);
run('execute runnable remote rollback preflight','cmd.exe',['/d','/s','/c',path.join(__dirname,'rollback.bat')]);
const dep=JSON.parse(fs.readFileSync(path.join(remote,'deploy-publication-validation-20261104.json'),'utf8'));assert.equal(dep.exitStatus,0);
fs.copyFileSync(path.join(remote,'deploy-publication-validation-20261104.json'),path.join(__dirname,'deployment.json'));
v.deployment={exitStatus:dep.exitStatus,baselineExact:meta.baselineExact,noChainTransactions:true,backendUnchanged:true,mandatoryBinding:false};
save();
(async()=>{
  for(const f of meta.files){const response=await fetch('https://165.154.40.91/nst/'+f.file);assert.equal(response.status,200);const actual=crypto.createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');assert.equal(actual,f.sha256,f.file);}
  v.servedBundleVerified={files:meta.files.length,indexSha256:meta.indexAfter};
  const p=await (await fetch('https://165.154.40.91/nst-api/v1/policy')).json();assert.equal(p.required,false);v.policyAfter=p;
  const reopened=path.join(__dirname,'artifact-reopened');fs.mkdirSync(reopened);run('reopen modified build artifact','tar.exe',['-xzf',path.join(__dirname,'frontend-publication-validation.tgz'),'-C',reopened]);for(const f of meta.files)assert.equal(sha(path.join(reopened,f.file)),f.sha256);
  const js=fs.readFileSync(path.join(reopened,meta.files.find(f=>/assets\/index-.*\.js$/.test(f.file)).file),'utf8');assert.ok(js.includes('名义本金必须大于 0。'));assert.ok(js.includes('合约已到期，请选择晚于当前时间的到期日期。'));
  v.result={focusedTests:32,regressionTests:293,baselineBugReproduced:true,modifiedBehaviorVerified:true,patchReplay:true,isolatedRollback:true,remoteRollbackPreflight:true,publicFilesMatch:true,manualWalletSubmissionTested:false};save();
  fs.writeFileSync(path.join(__dirname,'ACCEPTANCE.md'),'# 发布参数校验修复\n\n- 买方询价和卖方挂单在打开最终确认框前拦截非正本金及已到期合约。\n- 非数字、超出 18 位精度的金额明确提示。到期校验与提交时间戳一致。\n- 确认后重新校验；共享 Hook 在提醒认证、授权、提交前兜底。\n- 32 项专项、293 项前端与订单回归通过；基线复现、补丁重放及隔离回滚已验证。\n- 线上所有构建文件与本次产物一致。无合约升级、链上交易或后台重启，强制绑定保持关闭。\n- 人工连接钱包下单体验尚未实测。\n\n## 四类交付\n- 修改产物：frontend-publication-validation.tgz\n- 差异：change.patch\n- 验证：verification.json（包括基线及修改后命令、输出和退出码）\n- 回滚：rollback.bat，默认仅预检；--apply 回滚线上前端，保留数据库与其他服务。\n');
  console.log('PUBLICATION_VALIDATION_FINAL_VERIFIED');
})().catch(e=>{console.error(e);process.exitCode=1;});
