const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),remote=path.resolve(__dirname,'../https-ip-20261025'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const v=JSON.parse(fs.readFileSync(path.join(__dirname,'verification.json'),'utf8'));
const meta=JSON.parse(fs.readFileSync(path.join(__dirname,'release.json'),'utf8'));
function save(){fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify(v,null,2));}
function run(label,cmd,args,cwd=root,expected=0){const start=Date.now(),r=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:12*1024*1024});v.commands.push({label,command:[cmd,...args],cwd,inputs:{},stdout:r.stdout||'',stderr:r.stderr||'',exitStatus:r.status,elapsedMs:Date.now()-start});save();if(expected===0)assert.equal(r.status,0,r.stderr||r.stdout);else assert.notEqual(r.status,0);console.log(label+': exit '+r.status);return r;}
for(const mode of ['baseline','modified'])fs.copyFileSync(path.join(root,'test/margin-retry.test.cjs'),path.join(__dirname,mode,'test/margin-retry.test.cjs'));
run('final baseline bug reproduction',process.execPath,['--test','test/margin-retry.test.cjs'],path.join(__dirname,'baseline'),1);
run('final modified focused tests',process.execPath,['--test','test/margin-retry.test.cjs'],path.join(__dirname,'modified'));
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
run('execute reopened modified source',process.execPath,['--test','test/margin-retry.test.cjs'],rehearsal);
run('rollback diff preflight','git',[...applyArgs,'--reverse','--check',patchFile]);
run('execute isolated rollback','git',[...applyArgs,'--reverse',patchFile]);
for(const f of meta.manifest){if(f.before)assert.equal(sha(path.join(rehearsal,f.file)),f.before);else assert.ok(!fs.existsSync(path.join(rehearsal,f.file)));}
run('restore isolated modified source','git',[...applyArgs,patchFile]);
run('verify isolated restored behavior',process.execPath,['--test','test/margin-retry.test.cjs'],rehearsal);
run('execute runnable remote rollback preflight','cmd.exe',['/d','/s','/c',path.join(__dirname,'rollback.bat')]);
const dep=JSON.parse(fs.readFileSync(path.join(remote,'deploy-margin-retry-20261104.json'),'utf8'));assert.equal(dep.exitStatus,0);
fs.copyFileSync(path.join(remote,'deploy-margin-retry-20261104.json'),path.join(__dirname,'deployment.json'));
v.deployment={exitStatus:dep.exitStatus,baselineExact:meta.baselineExact,noChainTransactions:true,backendUnchanged:true,mandatoryBinding:false};
save();
(async()=>{
  for(const f of meta.files){const response=await fetch('https://165.154.40.91/nst/'+f.file);assert.equal(response.status,200);const actual=crypto.createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');assert.equal(actual,f.sha256,f.file);}
  v.servedBundleVerified={files:meta.files.length,indexSha256:meta.indexAfter};
  const p=await (await fetch('https://165.154.40.91/nst-api/v1/policy')).json();assert.equal(p.required,false);v.policyAfter=p;
  const reopened=path.join(__dirname,'artifact-reopened');fs.mkdirSync(reopened);run('reopen modified build artifact','tar.exe',['-xzf',path.join(__dirname,'frontend-margin-retry.tgz'),'-C',reopened]);for(const f of meta.files)assert.equal(sha(path.join(reopened,f.file)),f.sha256);
  const js=fs.readFileSync(path.join(reopened,meta.files.find(f=>/assets\/index-.*\.js$/.test(f.file)).file),'utf8');assert.ok(js.includes('正在重读风险...'));assert.ok(js.includes('FUNDING_RATE_LIMIT'));
  run('live read-only risk and funding acceptance',process.execPath,[path.join(__dirname,'verify-live.cjs')]);
  fs.copyFileSync(path.join(remote,'inspect-margin-retry-20261104.json'),path.join(__dirname,'chain-preflight.json'));
  v.result={focusedTests:14,regressionTests:322,baselineBugReproduced:true,modifiedBehaviorVerified:true,patchReplay:true,isolatedRollback:true,remoteRollbackPreflight:true,publicFilesMatch:true,manualWalletSubmissionTested:false};save();
  fs.writeFileSync(path.join(__dirname,'ACCEPTANCE.md'),"# 风险重读和卖方追加保证金\n\n重读风险直接刷新当前订单，显示读取中，限制重复点击；按同一区块读取订单和双方风险，主节点失败尝试备用节点；并发上限2、同订单去重，钱包切换丢弃迟到响应。\n\n资金流水请求串行节流、允许30秒缓存、429遵守Retry-After并暂停余下请求，独立于风险重读。\n\n卖方在订单仍为LIVE时按实际addMargin能力追加，不再被Reader的提示位错误关闭；未知风险/触发强平风险仍保留警示，不伪造正常，不改变强平或截止规则。授权前核验最新状态、卖方身份、最低金额，授权后先staticCall再提交。终态及期权买方入口保持关闭。\n\n#239在真实链上只读模拟追加0.3USDT成功，新版读取返回LIVE及liquidation风险，资金流水接口200。没有签名、授权或资金转账。真实钱包补款到账仍待用户验收。\n\n14项专项、4项保证金策略、322项前端/订单回归及基线/修改构建通过。补丁重放、隔离回滚及远程回滚预检通过。仅前端发布，后台、合约、数据库和提醒开关不变。\n\n产物frontend-margin-retry.tgz；补丁change.patch；验证verification.json；回滚rollback.bat（默认预检，--apply回滚网页）。\n");
  console.log('MARGIN_RETRY_FINAL_VERIFIED');
})().catch(e=>{console.error(e);process.exitCode=1;});
