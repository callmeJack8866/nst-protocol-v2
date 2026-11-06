const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const remote=path.resolve(__dirname,'../https-ip-20261025'),previous=path.resolve(__dirname,'../margin-overview-20261104');
const adapt=s=>s.replaceAll('test/margin-overview-alert.test.cjs','test/margin-retry.test.cjs').replaceAll('margin-overview','margin-retry').replaceAll('MARGIN_OVERVIEW','MARGIN_RETRY');
for(const name of['deploy','rollback']){const target=path.join(remote,name+'-margin-retry-web.sh');assert.ok(!fs.existsSync(target));fs.writeFileSync(target,adapt(fs.readFileSync(path.join(remote,name+'-margin-overview.sh'),'utf8')));}
let rollback=adapt(fs.readFileSync(path.join(previous,'rollback.bat'),'utf8')).replace('rollback-margin-retry.sh','rollback-margin-retry-web.sh');fs.writeFileSync(path.join(__dirname,'rollback.bat'),rollback);
let final=adapt(fs.readFileSync(path.join(previous,'finalize.cjs'),'utf8')).replaceAll('focusedTests:11','focusedTests:14').replaceAll('regressionTests:308','regressionTests:322').replace("js.includes('已触发强平线')","js.includes('正在重读风险...')").replace("js.includes('剩余补款时间（原追保期限）')","js.includes('FUNDING_RATE_LIMIT')");
const from=final.indexOf("  fs.writeFileSync(path.join(__dirname,'ACCEPTANCE.md'),"),to=final.indexOf("\n  console.log(",from);assert.ok(from>0&&to>from);
const text='# 风险重读和卖方追加保证金\n\n重读风险直接刷新当前订单，显示读取中，限制重复点击；按同一区块读取订单和双方风险，主节点失败尝试备用节点；并发上限2、同订单去重，钱包切换丢弃迟到响应。\n\n资金流水请求串行节流、允许30秒缓存、429遵守Retry-After并暂停余下请求，独立于风险重读。\n\n卖方在订单仍为LIVE时按实际addMargin能力追加，不再被Reader的提示位错误关闭；未知风险/触发强平风险仍保留警示，不伪造正常，不改变强平或截止规则。授权前核验最新状态、卖方身份、最低金额，授权后先staticCall再提交。终态及期权买方入口保持关闭。\n\n#239在真实链上只读模拟追加0.3USDT成功，新版读取返回LIVE及liquidation风险，资金流水接口200。没有签名、授权或资金转账。真实钱包补款到账仍待用户验收。\n\n14项专项、4项保证金策略、322项前端/订单回归及基线/修改构建通过。补丁重放、隔离回滚及远程回滚预检通过。仅前端发布，后台、合约、数据库和提醒开关不变。\n\n产物frontend-margin-retry.tgz；补丁change.patch；验证verification.json；回滚rollback.bat（默认预检，--apply回滚网页）。\n';
final=final.slice(0,from)+"  fs.writeFileSync(path.join(__dirname,'ACCEPTANCE.md'),"+JSON.stringify(text)+");"+final.slice(to);
const insert="const rehearsal=path.join(__dirname,'patch-replay-v2');assert.ok(!fs.existsSync(rehearsal));";
assert.ok(final.includes(insert));
final=final.replace(insert,insert+"\nconst newFiles=new Set(meta.manifest.filter(f=>!f.before).map(f=>f.file));fs.cpSync(path.join(__dirname,'baseline/frontend'),path.join(rehearsal,'frontend'),{recursive:true,filter:p=>!['node_modules','dist'].includes(path.basename(p))&&!newFiles.has(path.relative(path.join(__dirname,'baseline'),p).replaceAll('\\\\','/'))});");
const policy="  v.policyAfter=p;";
// The original finalizer writes policy on a combined line; append live evidence
// before result generation without changing deployment identity checks.
final=final.replace("  v.result={", "  run('live read-only risk and funding acceptance',process.execPath,[path.join(__dirname,'verify-live.cjs')]);\n  fs.copyFileSync(path.join(remote,'inspect-margin-retry-20261104.json'),path.join(__dirname,'chain-preflight.json'));\n  v.result={");
fs.writeFileSync(path.join(__dirname,'finalize.cjs'),final);
console.log('MARGIN_RETRY_OPS_READY');
